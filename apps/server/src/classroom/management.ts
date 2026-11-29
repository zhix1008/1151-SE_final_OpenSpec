import {createHash,randomUUID} from 'node:crypto';
import { Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { teacher } from '../auth.js';
import { transaction } from '../db.js';
import { ensure } from '../errors.js';
import { teacherLoginToken } from '../teacher-window.js';
import { requireTeacherLogin } from '../teacher-login.js';
import { publishState,publishTeamList } from './realtime.js';

function shortCode(id:string){
 const value=createHash('sha256').update(id).digest().readUIntBE(0,6);
 return String(value%1_000_000).padStart(6,'0');
}
export async function issueCode(db:pg.PoolClient|pg.Pool,session:string,role:'student'|'projector',team:string|null=null){
 for(let attempt=0;attempt<20;attempt++){
  const id=randomUUID(),code=shortCode(id);
  const result=await db.query(`INSERT INTO access_codes(id,session_id,team_id,role,code_hash,expires_at,redisplayable)
   VALUES($1,$2,$3,$4,$5,now()+interval '1 day',true)
   ON CONFLICT(code_hash) DO UPDATE SET id=excluded.id,session_id=excluded.session_id,team_id=excluded.team_id,
   role=excluded.role,expires_at=excluded.expires_at,redisplayable=true,revoked_at=NULL WHERE access_codes.expires_at<=now()`,
   [id,session,team,role,createHash('sha256').update(code).digest('hex')]);
  if(result.rowCount)return code;
 }
 throw new Error('Unable to allocate a join code');
}

export async function lockHostedRoom(db:pg.PoolClient,session:string,account:string){
 const found=await db.query('SELECT s.id FROM sessions s JOIN session_hosts h ON h.session_id=s.id WHERE s.id=$1 AND h.account_id=$2 FOR UPDATE OF s',[session,account]);
 ensure(found.rowCount,'NOT_FOUND','找不到此教室',404);
}
export function hostedRooms(pool:pg.Pool){
 const router=Router();
 router.get('/teacher/rooms',async(req,res)=>{
  const account=await requireTeacherLogin(pool,teacherLoginToken(req));
  const result=await pool.query(`SELECT s.id,s.title,s.status,s.created_at,code.id AS code_id,code.expires_at AS projector_expires_at
   FROM sessions s JOIN session_hosts h ON h.session_id=s.id
   LEFT JOIN LATERAL (SELECT a.id,a.expires_at FROM access_codes a
    WHERE a.session_id=s.id AND a.role='projector' AND a.redisplayable AND a.revoked_at IS NULL AND a.expires_at>now()
    ORDER BY a.expires_at DESC,a.id LIMIT 1) code ON true
   WHERE h.account_id=$1 ORDER BY s.created_at DESC,s.id`,[account.id]);
  res.set('Cache-Control','no-store').json(result.rows.map(({code_id,...room})=>({...room,projector_code:code_id?shortCode(code_id):null})));
 });
 router.delete('/teacher/rooms/:id',async(req,res)=>{
  const account=await requireTeacherLogin(pool,teacherLoginToken(req));
  const session=z.uuid().parse(req.params.id);
  await transaction(pool,async db=>{
   await lockHostedRoom(db,session,account.id);
   await db.query('DELETE FROM submission_answers WHERE session_id=$1',[session]);
   await db.query('DELETE FROM answer_keys WHERE question_id IN (SELECT id FROM questions WHERE session_id=$1)',[session]);
   for(const table of ['final_answers','round_results','teacher_answers','adjudication_events','command_receipts','google_oauth_states',
    'google_connections','export_jobs','outbox','submissions','credentials','access_codes','members','rounds','questions','question_groups','documents','teams']){
    await db.query('DELETE FROM '+table+' WHERE session_id=$1',[session]);
   }
   await db.query('DELETE FROM sessions WHERE id=$1',[session]);
  });
  res.json({deleted:true});
 });
 return router;
}

async function lockTeam(db:pg.PoolClient,session:string,team:string){
 ensure((await db.query('SELECT id FROM sessions WHERE id=$1 FOR UPDATE',[session])).rowCount,'NOT_FOUND','找不到教室',404);
 ensure((await db.query('SELECT id FROM teams WHERE session_id=$1 AND id=$2 AND retired_at IS NULL',[session,team])).rowCount,'NOT_FOUND','找不到組別',404);
}
export function groupManagement(pool:pg.Pool){
 const router=Router();
 router.get('/sessions/:sessionId/groups',async(req,res)=>{
  const session=z.uuid().parse(req.params.sessionId);teacher(res,session);
  const {rows}=await pool.query(`SELECT t.id,t.name,code.id AS code_id,code.expires_at,
   COALESCE((SELECT json_agg(json_build_object('id',m.id,'name',m.name) ORDER BY m.name,m.id)
    FROM members m WHERE m.team_id=t.id AND m.removed_at IS NULL),'[]') AS members
   FROM teams t LEFT JOIN LATERAL (SELECT a.id,a.expires_at FROM access_codes a WHERE a.team_id=t.id AND a.redisplayable
    AND a.revoked_at IS NULL AND a.expires_at>now() ORDER BY a.expires_at DESC LIMIT 1) code ON true
   WHERE t.session_id=$1 AND t.retired_at IS NULL ORDER BY t.name,t.id`,[session]);
  res.set('Cache-Control','no-store').json(rows.map(({code_id,...team})=>({...team,code:code_id?shortCode(code_id):null})));
 });
 router.post('/sessions/:sessionId/teams',async(req,res)=>{
  const session=z.uuid().parse(req.params.sessionId);teacher(res,session);
  const name=z.string().trim().min(1).max(80).parse(req.body.name),teamId=randomUUID();
  const code=await transaction(pool,async db=>{
   await db.query('SELECT id FROM sessions WHERE id=$1 FOR UPDATE',[session]);
   await db.query('INSERT INTO teams(id,session_id,name) VALUES($1,$2,$3)',[teamId,session,name]);
   await publishTeamList(db,session);
   return issueCode(db,session,'student',teamId);
  });
  res.status(201).json({teamId,name,code});
 });
 router.post('/sessions/:sessionId/teams/:teamId/code',async(req,res)=>{
  const session=z.uuid().parse(req.params.sessionId),team=z.uuid().parse(req.params.teamId);teacher(res,session);
  const code=await transaction(pool,async db=>{
   await lockTeam(db,session,team);
   if(req.body.reuse===true){
    const existing=await db.query('SELECT id FROM access_codes WHERE team_id=$1 AND redisplayable AND revoked_at IS NULL AND expires_at>now() ORDER BY expires_at DESC LIMIT 1',[team]);
    if(existing.rowCount)return shortCode(existing.rows[0].id);
   }
   return issueCode(db,session,'student',team);
  });res.status(201).json({code});
 });
 router.patch('/sessions/:sessionId/members/:id',async(req,res)=>{
  const session=z.uuid().parse(req.params.sessionId),id=z.uuid().parse(req.params.id),team=z.uuid().parse(req.body.teamId);
  teacher(res,session);
  await transaction(pool,async db=>{
   await lockTeam(db,session,team);
   const updated=await db.query('UPDATE members m SET team_id=$3 FROM teams t WHERE m.id=$1 AND m.session_id=$2 AND m.removed_at IS NULL AND t.id=m.team_id AND t.retired_at IS NULL',[id,session,team]);
   ensure(updated.rowCount,'NOT_FOUND','找不到這名學生',404);
   await publishState(db,session,['teacher']);
  });
  res.json({teamId:team});
 });
 router.delete('/sessions/:sessionId/members/:id',async(req,res)=>{
  const session=z.uuid().parse(req.params.sessionId),id=z.uuid().parse(req.params.id);
  teacher(res,session);
  await transaction(pool,async db=>{
   ensure((await db.query('SELECT id FROM sessions WHERE id=$1 FOR UPDATE',[session])).rowCount,'NOT_FOUND','找不到教室',404);
   const removed=await db.query('UPDATE members SET removed_at=now() WHERE id=$1 AND session_id=$2 AND removed_at IS NULL',[id,session]);
   ensure(removed.rowCount,'NOT_FOUND','找不到這名學生',404);
   await db.query('UPDATE credentials SET revoked_at=now() WHERE member_id=$1 AND session_id=$2 AND revoked_at IS NULL',[id,session]);
   await publishState(db,session,['teacher']);
  });
  res.json({deleted:true});
 });
 router.delete('/sessions/:sessionId/teams/:teamId',async(req,res)=>{
  const session=z.uuid().parse(req.params.sessionId),team=z.uuid().parse(req.params.teamId);teacher(res,session);
  await transaction(pool,async db=>{
   await lockTeam(db,session,team);
   await db.query('UPDATE teams SET retired_at=now() WHERE id=$1',[team]);
   await db.query('UPDATE access_codes SET revoked_at=now() WHERE team_id=$1 AND revoked_at IS NULL',[team]);
   await db.query('UPDATE credentials SET revoked_at=now() WHERE team_id=$1 AND revoked_at IS NULL',[team]);
   await publishTeamList(db,session);
  });
  res.json({deleted:true});
 });
 return router;
}
