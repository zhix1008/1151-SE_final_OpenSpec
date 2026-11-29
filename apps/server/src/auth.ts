import {aiRouter} from './ai/routes.js';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import type pg from 'pg';
import type { Server } from 'socket.io';
import { z } from 'zod';
import { HttpError, ensure } from './errors.js';
import { importRouter } from './imports/routes.js';
import { preparationRouter } from './imports/prepare.js';
import { classroomRouter } from './classroom/routes.js';
import type { ClassroomEngine } from './classroom/engine.js';
import { exportRouter } from './exports/routes.js';
import { teacherLoginToken, teacherWindow, teacherWindowCookies } from './teacher-window.js';
import { requireTeacherLogin, teacherLoginHash, teacherLoginRouter } from './teacher-login.js';
import { transaction } from './db.js';
import { hostedRooms,groupManagement,issueCode,lockHostedRoom } from './classroom/management.js';
import { publishState } from './classroom/realtime.js';
import { rosterImport } from './classroom/roster-import.js';
export { transaction } from './db.js';
export const hash = (value:string) => createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(32).toString('base64url');
const id = randomUUID;
export interface Identity { id:string; session_id:string; team_id:string|null; member_id:string|null; role:'teacher'|'student'|'projector'; csrf_hash:string; teacher_account_id?:string|null; }
export function cookieToken(header='',name='quiz_token') { return header.split(';').map(p=>p.trim().split('=')).find(p=>p[0]===name)?.[1] ?? ''; }
function studentPrefix(tab:unknown) {
 return tab===undefined?'quiz_student':'quiz_student_'+z.uuid().parse(tab);
}
function projectorPrefix(tab:unknown){
 return tab===undefined?'quiz_projector':'quiz_projector_'+z.uuid().parse(tab);
}
export async function identity(pool:pg.Pool|pg.PoolClient, token:string):Promise<Identity|undefined> {
 if(!token) return;
 return (await pool.query<Identity>('SELECT id,session_id,team_id,member_id,role,csrf_hash,teacher_account_id FROM credentials WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>now()',[hash(token)])).rows[0];
}
export function originAllowed(origin:string|undefined) {
 return origin === (process.env.APP_ORIGIN ?? 'http://localhost:5173');
}
async function viewIdentity(pool:pg.Pool,defaultToken:string,studentToken:string,projectorToken:string,view?:string,scoped=false){
 let token=defaultToken;
 if(view==='student')token=scoped?studentToken:studentToken||defaultToken;
 else if(view==='projector')token=scoped?projectorToken:projectorToken||defaultToken;
 else if(!view)token=defaultToken||studentToken||projectorToken;
 const who=await identity(pool,token);
 return view&&who?.role!==view?undefined:who;
}
export function requireIdentity(pool:pg.Pool) {
 return async (req:Request,res:Response,next:NextFunction) => {
  const tab=req.get('X-Quiz-Student-Tab');
  const teacherTab=teacherWindow(req);
  const view=req.get('X-Quiz-View')??(teacherTab?'teacher':undefined);
  const projection=req.get('X-Quiz-Projector-Tab');
  const who=await viewIdentity(pool,req.cookies?.[teacherWindowCookies(teacherTab).room+'_token'],
   req.cookies?.[studentPrefix(tab)+'_token'],req.cookies?.[projectorPrefix(projection)+'_token'],view,view==='projector'?projection!==undefined:tab!==undefined);
  if(!who) throw new HttpError(401,'UNAUTHORIZED','請先加入教室');
  if(who.role==='teacher')await requireTeacherLogin(pool,teacherLoginToken(req),who.teacher_account_id);
  res.locals.identity=who;
  if(!['GET','HEAD','OPTIONS'].includes(req.method)) {
   ensure(typeof req.headers['x-csrf-token']==='string' && hash(req.headers['x-csrf-token'])===who.csrf_hash,'CSRF_REJECTED','操作驗證已失效',403);
  }
  next();
 };
}
export function teacher(res:Response, sessionId:string) {
 const who=res.locals.identity as Identity;
 ensure(who.role==='teacher' && who.session_id===sessionId,'FORBIDDEN','沒有此教室的主持權限',403);
 return who;
}
async function issue(client:pg.PoolClient, session:string, role:Identity['role'], team:string|null=null, member:string|null=null, accountId:string|null=null) {
 const token=secret(),csrf=secret(),credentialId=id();
 await client.query("INSERT INTO credentials(id,session_id,team_id,member_id,role,token_hash,csrf_hash,expires_at,teacher_account_id) VALUES($1,$2,$3,$4,$5,$6,$7,now()+interval '12 hours',$8)",[credentialId,session,team,member,role,hash(token),hash(csrf),accountId]);
 return {token,csrf,credentialId};
}
function setCookies(res:Response, data:Awaited<ReturnType<typeof issue>>,prefix='quiz') {
 const options={sameSite:'strict' as const,secure:process.env.NODE_ENV==='production',path:'/',maxAge:12*60*60*1000};
 res.cookie(prefix+'_token',data.token,{...options,httpOnly:true});
 res.cookie(prefix+'_csrf',data.csrf,{...options,httpOnly:false});
}
const label=z.string().trim().min(1).max(80);
export function authRouter(pool:pg.Pool, onRevoke:(credentialId:string)=>void=()=>{},engine?:ClassroomEngine) {
 const router=Router();
 router.use(teacherLoginRouter(pool));
 router.use(hostedRooms(pool));
 router.post('/sessions',async(req,res)=>{
  const account=await requireTeacherLogin(pool,teacherLoginToken(req));
  const {title}=z.object({title:z.string().trim().min(1).max(120)}).parse(req.body);
  const sessionId=id();
  const data=await transaction(pool,async c=>{
   await c.query('INSERT INTO sessions(id,title) VALUES($1,$2)',[sessionId,title]);
   await c.query('INSERT INTO session_hosts VALUES($1,$2)',[sessionId,account.id]);
   return issue(c,sessionId,'teacher',null,null,account.id);
  });
  setCookies(res,data,teacherWindowCookies(teacherWindow(req)).room);res.status(201).json({sessionId,role:'teacher',csrf:data.csrf});
 });
 router.post('/teacher/rooms/:id/resume',async(req,res)=>{
  const account=await requireTeacherLogin(pool,teacherLoginToken(req)),session=z.uuid().parse(req.params.id);
  const grant=await transaction(pool,async db=>{
   await lockHostedRoom(db,session,account.id);
   return issue(db,session,'teacher',null,null,account.id);
  });
  setCookies(res,grant,teacherWindowCookies(teacherWindow(req)).room);res.json({sessionId:session,role:'teacher',csrf:grant.csrf});
 });
 router.post('/join',async(req,res)=>{
  const {code,name}=z.object({code:z.string().trim().min(6).max(128),name:label.optional()}).parse(req.body);
  const view=req.get('X-Quiz-View');
  const studentView=view==='student';
  const tab=studentView?req.get('X-Quiz-Student-Tab'):undefined;
  const prefix=studentPrefix(tab);
  const projection=projectorPrefix(req.get('X-Quiz-Projector-Tab'));
  const result=await transaction(pool,async c=>{
   const digest=hash(code);
   const room=(await c.query('SELECT s.id FROM sessions s JOIN access_codes a ON a.session_id=s.id WHERE a.code_hash=$1 FOR UPDATE OF s',[digest])).rows[0];
   const access=room&&(await c.query('SELECT * FROM access_codes WHERE session_id=$1 AND code_hash=$2 AND revoked_at IS NULL AND expires_at>now() FOR UPDATE',[room.id,digest])).rows[0];
   ensure(access,'INVALID_CODE','加入碼無效或已到期',401);
   ensure(!studentView||access.role==='student','STUDENT_CODE_REQUIRED','請使用老師提供的組別加入碼',400);
   ensure(view!=='projector'||access.role==='projector','PROJECTOR_CODE_REQUIRED','請輸入投影加入碼',400);
   ensure(view!=='teacher'||access.role==='teacher','RECOVERY_CODE_REQUIRED','請輸入主持復原碼',400);
   const account=access.role==='teacher'?await requireTeacherLogin(c,teacherLoginToken(req)):null;
   if(account)await lockHostedRoom(c,access.session_id,account.id);
   const previousToken=access.role==='student'?(tab!==undefined?req.cookies?.[prefix+'_token']:req.cookies?.quiz_student_token||req.cookies?.quiz_token):(req.cookies?.quiz_token||req.cookies?.quiz_student_token);
   const previous=await identity(c,previousToken);
   if(previous?.role==='student'&&previous.session_id===access.session_id&&(access.role==='student'||!view)){
    const old=(await c.query('SELECT status FROM sessions WHERE id=$1',[previous.session_id])).rows[0];
    ensure(old?.status!=='ACTIVE' || (previous.team_id===access.team_id&&access.role==='student'),'TEAM_LOCKED','活動進行中，請由老師調整組別',403);
   }
   let member:string|null=null;
   if(access.role==='student') {
    ensure(name,'INVALID_INPUT','請填寫顯示名稱',400);
    if(previous?.role==='student'&&previous.session_id===access.session_id&&previous.team_id===access.team_id&&
     (await c.query('SELECT 1 FROM members WHERE id=$1 AND name=$2 AND removed_at IS NULL',[previous.member_id,name])).rowCount){
     member=previous.member_id;
    }else{
     const listed=(await c.query('SELECT id FROM members WHERE session_id=$1 AND team_id=$2 AND name=$3 AND roster_imported AND removed_at IS NULL ORDER BY id LIMIT 1',[access.session_id,access.team_id,name])).rows[0];
     if(listed)member=listed.id;
     else {member=id();await c.query('INSERT INTO members(id,session_id,team_id,name) VALUES($1,$2,$3,$4)',[member,access.session_id,access.team_id,name]);}
    }
    await publishState(c,access.session_id,['teacher']);
   }
   return {sessionId:access.session_id,role:access.role,teamId:access.team_id,...await issue(c,access.session_id,access.role,access.team_id,member,account?.id)};
  });
  if(result.role==='student')setCookies(res,result,prefix);
  if(result.role==='projector')setCookies(res,result,projection);
  if(result.role==='teacher')setCookies(res,result,teacherWindowCookies(teacherWindow(req)).room);
  else if(!studentView&&view!=='projector')setCookies(res,result);
  res.json({sessionId:result.sessionId,role:result.role,teamId:result.teamId,csrf:result.csrf});
 });
 router.use(requireIdentity(pool));
 router.use(importRouter(pool));
 router.use(preparationRouter(pool));
 router.use(aiRouter(pool));
 router.use(exportRouter(pool));
 if(engine)router.use(classroomRouter(engine));
 router.get('/me',(req,res)=> {const {csrf_hash,...who}=res.locals.identity as Identity;res.json(who);});
 router.use(groupManagement(pool));
 router.use(rosterImport(pool));
 router.post('/sessions/:sessionId/projector',async(req,res)=>{
  const sessionId=z.uuid().parse(req.params.sessionId);teacher(res,sessionId);
  const code=await issueCode(pool,sessionId,'projector');
  res.status(201).json({code});
 });
 router.get('/sessions/:sessionId/members',async(req,res)=>{
  const sessionId=z.uuid().parse(req.params.sessionId);teacher(res,sessionId);
  const members=await pool.query('SELECT m.id,m.name,m.team_id,c.id AS credential_id,c.revoked_at FROM members m LEFT JOIN credentials c ON c.member_id=m.id JOIN teams t ON t.id=m.team_id WHERE m.session_id=$1 AND m.removed_at IS NULL AND t.retired_at IS NULL',[sessionId]);
  res.json(members.rows);
 });
 router.post('/credentials/:id/revoke',async(req,res)=>{
  const credentialId=z.uuid().parse(req.params.id);
  const target=(await pool.query('SELECT session_id FROM credentials WHERE id=$1',[credentialId])).rows[0];
  ensure(target,'NOT_FOUND','找不到憑證',404);teacher(res,target.session_id);
  await pool.query('UPDATE credentials SET revoked_at=now() WHERE id=$1',[credentialId]);onRevoke(credentialId);
  res.json({revoked:true});
 });
 router.post('/sessions/:sessionId/codes/revoke',async(req,res)=>{
  const sessionId=z.uuid().parse(req.params.sessionId);teacher(res,sessionId);
  const {code}=z.object({code:z.string()}).parse(req.body);
  await pool.query('UPDATE access_codes SET revoked_at=now() WHERE session_id=$1 AND code_hash=$2',[sessionId,hash(code)]);
  res.json({revoked:true});
 });
 return router;
}
export function installSocketAuth(io:Server,pool:pg.Pool) {
 io.use(async(socket,next)=>{
  try {
   if(!originAllowed(socket.handshake.headers.origin)) throw new Error('FORBIDDEN');
   const cookies=socket.handshake.headers.cookie;
   const tab=socket.handshake.auth?.studentTab;
   const teacherCookies=teacherWindowCookies(socket.handshake.auth?.teacherTab);
   const {projectorTab,view}=socket.handshake.auth??{};
   const who=await viewIdentity(pool,cookieToken(cookies,teacherCookies.room+'_token'),cookieToken(cookies,studentPrefix(tab)+'_token'),
    cookieToken(cookies,projectorPrefix(projectorTab)+'_token'),view,view==='projector'?projectorTab!==undefined:tab!==undefined);
   if(!who) throw new Error('UNAUTHORIZED');
   if(who.role==='teacher'){
    const token=cookieToken(cookies,teacherCookies.login);
    await requireTeacherLogin(pool,token,who.teacher_account_id);socket.data.teacherLogin=teacherLoginHash(token);
   }
   socket.data.identity=who; next();
  }catch(e){next(e as Error);}
 });
 io.on('connection',socket=>{
  const who=socket.data.identity as Identity;
  socket.join('credential:'+who.id);
  const room=who.session_id+':'+(who.role==='student'?'team:'+who.team_id:who.role);
  socket.join(room);
  socket.on('subscribe',(_payload,ack)=>{if(typeof ack==='function')ack({error:'FORBIDDEN'});});
  socket.use(async(_packet,next)=>{
   const active=await pool.query('SELECT 1 FROM credentials WHERE id=$1 AND revoked_at IS NULL AND expires_at>now()',[who.id]);
   if(!active.rowCount){socket.disconnect(true);next(new Error('UNAUTHORIZED'));}
   else next();
  });
 });
}
