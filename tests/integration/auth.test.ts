import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createTeacherSession, loginTeacher } from '../helpers/teacher.js';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { io as connect, type Socket } from 'socket.io-client';
import { createApp } from '../../apps/server/src/app.js';
import { hash,installSocketAuth } from '../../apps/server/src/auth.js';
import { testDatabase } from '../helpers/database.js';
import { migrate } from '../../apps/server/src/migrate.js';
let db:Awaited<ReturnType<typeof testDatabase>>;
beforeEach(async()=>{db=await testDatabase();});
afterEach(async()=>{await db.close();});
const origin='http://localhost:5173';
function agent(){return request.agent(createApp(db.pool));}
async function teacher(){
 const a=agent();const r=await createTeacherSession(a,'資料結構');
 expect(r.status).toBe(201);
 return {a,...r.body,cookie:(r.headers['set-cookie'] as unknown as string[]).map(x=>x.split(';')[0]).join('; '),headers:r.headers};
}
async function team(t:Awaited<ReturnType<typeof teacher>>,name='A'){
 return (await t.a.post('/api/sessions/'+t.sessionId+'/teams').set('Origin',origin).set('X-CSRF-Token',t.csrf).send({name})).body;
}
it('老師帳號可新增、更名及換密碼，權限與教室身分分開',async()=>{
 const host=await teacher(),admin=host.a;
 const accounts='/api/teacher/accounts';
 const post=(a:ReturnType<typeof agent>,route:string,body:object)=>a.post(route).set('Origin',origin).send(body);
 const login=(a:ReturnType<typeof agent>,username:string,password:string)=>post(a,'/api/teacher/login',{username,password});
 const edit=(a:ReturnType<typeof agent>,id:string,body:object)=>a.patch(accounts+'/'+id).set('Origin',origin).send(body);
 const adminId=(await admin.get('/api/teacher/access')).body.account.id;
 const staff=(await post(admin,accounts,{username:'Lin',password:'staff-initial'}).expect(201)).body;
 await post(admin,accounts,{username:'lin',password:'other-password'}).expect(409);
 const a=agent(),b=agent();
 await login(a,'Lin','staff-initial').expect(200);
 await login(b,'LIN','staff-initial').expect(200);
 await a.get(accounts).expect(403);await post(a,accounts,{username:'Lee',password:'staff-initial'}).expect(403);
 await edit(a,adminId,{username:'other-admin'}).expect(403);
 await edit(a,staff.id,{username:'Lin2',currentPassword:'incorrect'}).expect(403);
 await edit(a,staff.id,{username:'Lin2',password:'updated-password',currentPassword:'staff-initial'}).expect(200);
 expect((await b.get('/api/teacher/access')).body.authenticated).toBe(false);
 await login(b,'Lin','staff-initial').expect(401);await login(b,'Lin2','staff-initial').expect(401);
 await login(b,'Lin2','updated-password').expect(200);
 await edit(admin,staff.id,{username:'Lin3',password:'reset-password'}).expect(200);
 expect((await a.get('/api/teacher/access')).body.authenticated).toBe(false);
 await login(admin,'Lin3','reset-password').expect(200);
 await admin.get('/api/me').set('X-Quiz-View','teacher').expect(401);
 await loginTeacher(admin);
 expect((await admin.get('/api/me')).body.session_id).toBe(host.sessionId);
 await login(b,'Lin3','reset-password').expect(200);
 expect((await b.get('/api/teacher/rooms')).body).toEqual([]);
 await post(b,'/api/teacher/rooms/'+host.sessionId+'/resume',{}).expect(404);
 await b.delete('/api/teacher/rooms/'+host.sessionId).set('Origin',origin).send({}).expect(404);
 await edit(admin,adminId,{username:'new-admin',password:'new-admin-password',currentPassword:process.env.TEACHER_PASSWORD}).expect(200);
 await migrate(db.pool);
 await login(b,'teacher',process.env.TEACHER_PASSWORD!).expect(401);
 await login(b,'new-admin','new-admin-password').expect(200);
 expect((await b.get(accounts)).body).toHaveLength(2);
});
it('管理員更名後調整環境密碼仍可登入，舊登入失效且其他老師可照常使用',async()=>{
 const admin=agent(),staff=agent(),fresh=agent();
 const previous=process.env.TEACHER_PASSWORD!;
 await loginTeacher(admin);
 const id=(await admin.get('/api/teacher/access')).body.account.id;
 await admin.patch('/api/teacher/accounts/'+id).set('Origin',origin).send({username:'主任',currentPassword:previous}).expect(200);
 await admin.post('/api/teacher/accounts').set('Origin',origin).send({username:'teacher',password:'staff-password'}).expect(201);
 await staff.post('/api/teacher/login').set('Origin',origin).send({username:'teacher',password:'staff-password'}).expect(200);
 vi.stubEnv('TEACHER_PASSWORD','changed-env-password');
 try{
  await migrate(db.pool);
  expect((await admin.get('/api/teacher/access')).body.authenticated).toBe(false);
  expect((await staff.get('/api/teacher/access')).body.authenticated).toBe(true);
  const login=(password:string)=>fresh.post('/api/teacher/login').set('Origin',origin).send({username:'主任',password});
  await login(previous).expect(401);
  await login('changed-env-password').expect(200);
  await migrate(db.pool);
  expect((await fresh.get('/api/teacher/access')).body.account.id).toBe(id);
 }finally{vi.unstubAllEnvs();}
});
it('舊版升級保留網頁密碼，明確重設後可用環境密碼登入',async()=>{
 const admin=agent();
 await loginTeacher(admin);
 const id=(await admin.get('/api/teacher/access')).body.account.id;
 await admin.patch('/api/teacher/accounts/'+id).set('Origin',origin).send({
  username:'teacher',currentPassword:process.env.TEACHER_PASSWORD,password:'set-on-website'
 }).expect(200);
 await db.pool.query('UPDATE teacher_accounts SET env_password_hash=NULL WHERE id=$1',[id]);
 const login=(password:string)=>agent().post('/api/teacher/login').set('Origin',origin).send({username:'teacher',password});
 await migrate(db.pool);
 await login('set-on-website').expect(200);
 await login(process.env.TEACHER_PASSWORD!).expect(401);
 await migrate(db.pool,true);
 await login(process.env.TEACHER_PASSWORD!).expect(200);
 await login('set-on-website').expect(401);
});
it('主持需要老師密碼，新學生碼為六位數，既有長碼仍可加入',async()=>{
 const guest=agent();
 expect((await guest.post('/api/sessions').set('Origin',origin).send({title:'測試'})).body.code).toBe('TEACHER_LOGIN_REQUIRED');
 const t=await teacher(),g=await team(t);
 expect(g.code).toMatch(/^\d{6}$/);expect(t.recoveryCode).toBeUndefined();
 expect((await guest.post('/api/teacher/rooms/'+t.sessionId+'/resume').set('Origin',origin).send({})).body.code).toBe('TEACHER_LOGIN_REQUIRED');
 const reissued=await t.a.post('/api/sessions/'+t.sessionId+'/teams/'+g.teamId+'/code').set('Origin',origin).set('X-CSRF-Token',t.csrf).send({});
 expect(reissued.body.code).toMatch(/^\d{6}$/);expect(reissued.body.code).not.toBe(g.code);
 const old='OriginalLongCodeThatStillWorks_1234567890';
 await db.pool.query("UPDATE access_codes SET code_hash=$1 WHERE team_id=$2 AND code_hash=$3",[hash(old),g.teamId,hash(g.code)]);
 for(const code of [old,reissued.body.code]){
  expect((await guest.post('/api/join').set('Origin',origin).set('X-Quiz-View','student').send({code,name:'學生'})).body.teamId).toBe(g.teamId);
 }
 await t.a.post('/api/teacher/logout').set('Origin',origin).send({}).expect(200);
 expect((await t.a.get('/api/sessions/'+t.sessionId+'/members')).body.code).toBe('TEACHER_LOGIN_REQUIRED');
 await loginTeacher(t.a);expect((await t.a.get('/api/me')).body.session_id).toBe(t.sessionId);
});
it('主持憑證只存雜湊，可復原；學生與投影有獨立身分',async()=>{
 const t=await teacher();const group=await team(t);
 expect(t.headers['set-cookie'].join(';')).toContain('HttpOnly');
 expect((await db.pool.query("SELECT id FROM access_codes WHERE role='teacher'")).rowCount).toBe(0);
 const student=agent(),projector=agent();
 const joined=await student.post('/api/join').set('Origin',origin).send({code:group.code,name:'同學'});
 expect(joined.body.role).toBe('student');
 expect((await student.get('/api/me')).body.team_id).toBe(group.teamId);
 const p=await t.a.post('/api/sessions/'+t.sessionId+'/projector').set('Origin',origin).set('X-CSRF-Token',t.csrf).send({});
 expect((await projector.post('/api/join').set('Origin',origin).send({code:p.body.code})).body.role).toBe('projector');
 const recoveredHost=agent();await loginTeacher(recoveredHost);
 expect((await recoveredHost.get('/api/teacher/rooms')).body.map((r:any)=>r.id)).toContain(t.sessionId);
 const recovery=await recoveredHost.post('/api/teacher/rooms/'+t.sessionId+'/resume').set('Origin',origin).send({});
 expect(recovery.body.sessionId).toBe(t.sessionId);expect(recovery.body.role).toBe('teacher');
});
it('同一瀏覽器保留主持與學生身分，學生入口只接受組碼',async()=>{
 const t=await teacher(), g=await team(t);
 const studentMe=()=>t.a.get('/api/me').set('X-Quiz-View','student');
 const join=(code:string)=>t.a.post('/api/join').set('Origin',origin).set('X-Quiz-View','student').send({name:'同學',code});
 expect((await studentMe()).status).toBe(401);
 const projector=(await t.a.post('/api/sessions/'+t.sessionId+'/projector').set('Origin',origin).set('X-CSRF-Token',t.csrf).send({})).body;
 expect((await join(projector.code)).body.code).toBe('STUDENT_CODE_REQUIRED');
 const joined=await join(g.code);expect(joined.status).toBe(200);
 expect((await studentMe()).body).toMatchObject({role:'student',team_id:g.teamId});
 expect((await t.a.get('/api/me')).body.role).toBe('teacher');
 expect((await t.a.get('/api/sessions/'+t.sessionId+'/members').set('X-Quiz-View','student')).status).toBe(403);
 expect((await t.a.get('/api/sessions/'+t.sessionId+'/members')).status).toBe(200);
 const other=await team(t,'B');await db.pool.query("UPDATE sessions SET status='ACTIVE' WHERE id=$1",[t.sessionId]);
 expect((await join(other.code)).body.code).toBe('TEAM_LOCKED');
});
it('學生分頁憑證獨立，不因共享 Cookie、撤銷或錯誤分頁而切換身分',async()=>{
 const t=await teacher(),a=await team(t,'A'),b=await team(t,'B');
 const tabA=randomUUID(),tabB=randomUUID();
 const join=(tab:string,code:string)=>t.a.post('/api/join').set('Origin',origin).set('X-Quiz-View','student').set('X-Quiz-Student-Tab',tab).send({code,name:tab});
 const me=(tab:string)=>t.a.get('/api/me').set('X-Quiz-View','student').set('X-Quiz-Student-Tab',tab);
 const joinedA=await join(tabA,a.code).expect(200);
 expect(joinedA.headers['set-cookie'].join(';')).toContain('HttpOnly');
 await db.pool.query("UPDATE sessions SET status='ACTIVE' WHERE id=$1",[t.sessionId]);
 const joinedB=await join(tabB,b.code).expect(200);
 expect((await me(tabA)).body.team_id).toBe(a.teamId);
 expect((await me(tabB)).body.team_id).toBe(b.teamId);
 expect((await t.a.get('/api/me')).body.role).toBe('teacher');
 expect((await join(tabA,b.code)).body.code).toBe('TEAM_LOCKED');
 const attempt=(csrf:string)=>t.a.post('/api/sessions/'+t.sessionId+'/teams').set('Origin',origin).set('X-Quiz-View','student').set('X-Quiz-Student-Tab',tabA).set('X-CSRF-Token',csrf).send({name:'unauthorized'});
 expect((await attempt(joinedB.body.csrf)).body.code).toBe('CSRF_REJECTED');
 expect((await attempt(joinedA.body.csrf)).body.code).toBe('FORBIDDEN');
 await me(randomUUID()).expect(401);await me('invalid').expect(400);
 const who=(await me(tabA)).body;
 await db.pool.query('UPDATE credentials SET revoked_at=now() WHERE id=$1',[who.id]);
 await me(tabA).expect(401);
 expect((await me(tabB)).body.team_id).toBe(b.teamId);
});
it('錯誤碼、到期碼及已撤銷加入碼均不可加入',async()=>{
 const t=await teacher(),g=await team(t);
 expect((await agent().post('/api/join').set('Origin',origin).send({code:'invalid-code'})).status).toBe(401);
 await t.a.post('/api/sessions/'+t.sessionId+'/codes/revoke').set('Origin',origin).set('X-CSRF-Token',t.csrf).send({code:g.code});
 expect((await agent().post('/api/join').set('Origin',origin).send({code:g.code,name:'甲'})).status).toBe(401);
 const g2=await team(t,'B');await db.pool.query("UPDATE access_codes SET expires_at=now()-interval '1 second' WHERE team_id=$1",[g2.teamId]);
 expect((await agent().post('/api/join').set('Origin',origin).send({code:g2.code,name:'乙'})).status).toBe(401);
});
it('學生不能主持、跨教室讀取或在開始後改組',async()=>{
 const t=await teacher(),t2=await teacher(),g=await team(t),g2=await team(t,'B'),student=agent();
 const joined=await student.post('/api/join').set('Origin',origin).send({code:g.code,name:'同學'});
 expect((await student.get('/api/sessions/'+t.sessionId+'/members')).status).toBe(403);
 expect((await t.a.get('/api/sessions/'+t2.sessionId+'/members')).status).toBe(403);
 expect((await student.post('/api/sessions/'+t.sessionId+'/teams').set('Origin',origin).set('X-CSRF-Token',joined.body.csrf).send({name:'偷建'})).status).toBe(403);
 await db.pool.query("UPDATE sessions SET status='ACTIVE' WHERE id=$1",[t.sessionId]);
 expect((await student.post('/api/join').set('Origin',origin).send({code:g2.code,name:'換組'})).status).toBe(403);
 const nextTeam=await team(t2);
 await student.post('/api/join').set('Origin',origin).set('X-Quiz-View','student').send({code:nextTeam.code,name:'同學'}).expect(200);
 expect((await student.get('/api/me').set('X-Quiz-View','student')).body.session_id).toBe(t2.sessionId);
});
it('憑證撤銷與到期後失去存取，CSRF 與來源必須有效',async()=>{
 const t=await teacher(),g=await team(t),student=agent();
 const joined=await student.post('/api/join').set('Origin',origin).send({code:g.code,name:'同學'});
 const me=(await student.get('/api/me')).body;
 expect((await t.a.post('/api/sessions/'+t.sessionId+'/teams').set('Origin',origin).send({name:'B'})).status).toBe(403);
 expect((await t.a.post('/api/sessions/'+t.sessionId+'/teams').set('Origin','https://wrong.invalid').set('X-CSRF-Token',t.csrf).send({name:'B'})).status).toBe(403);
 expect((await t.a.post('/api/credentials/'+me.id+'/revoke').set('Origin',origin).set('X-CSRF-Token',t.csrf).send({})).status).toBe(200);
 expect((await student.get('/api/me')).status).toBe(401);
 const teacherMe=(await t.a.get('/api/me')).body;
 await db.pool.query("UPDATE credentials SET expires_at=now()-interval '1 second' WHERE id=$1",[teacherMe.id]);
 expect((await t.a.get('/api/me')).status).toBe(401);
});
it('Socket 無授權不得連接，學生不能訂閱任意教室',async()=>{
 const t=await teacher(),g=await team(t),student=agent();
 const joined=await student.post('/api/join').set('Origin',origin).send({code:g.code,name:'同學'});
 const cookie=(joined.headers['set-cookie'] as unknown as string[]).map(x=>x.split(';')[0]).join('; ');
 const http=createServer();const io=new Server(http);installSocketAuth(io,db.pool);
 await new Promise<void>(resolve=>http.listen(0,'127.0.0.1',resolve));
 const port=(http.address() as {port:number}).port;const sockets:Socket[]=[];
 try {
  const rejected=connect('http://127.0.0.1:'+port,{extraHeaders:{Origin:origin},reconnection:false});sockets.push(rejected);
  await new Promise<void>((resolve,reject)=>{rejected.once('connect_error',e=>{try{expect(e.message).toBe('UNAUTHORIZED');resolve();}catch(x){reject(x);}});});
  const s=connect('http://127.0.0.1:'+port,{extraHeaders:{Origin:origin,Cookie:cookie},reconnection:false});sockets.push(s);
  await new Promise<void>((resolve,reject)=>{s.once('connect',resolve);s.once('connect_error',reject);});
  const ack=await s.timeout(1000).emitWithAck('subscribe',{room:t.sessionId+':teacher'});
  expect(ack.error).toBe('FORBIDDEN');
  const serverSocket=io.sockets.sockets.get(s.id!);
  expect(serverSocket?.rooms.has(t.sessionId+':teacher')).toBe(false);
  expect(serverSocket?.rooms.has(t.sessionId+':team:'+g.teamId)).toBe(true);
  const studentPair=cookie.split('; ').filter(value=>value.startsWith('quiz_student_')).join('; ');
  const shared=connect('http://127.0.0.1:'+port,{auth:{view:'student'},extraHeaders:{Origin:origin,Cookie:t.cookie+'; '+studentPair},reconnection:false});
  sockets.push(shared);
  await new Promise<void>((resolve,reject)=>{shared.once('connect',resolve);shared.once('connect_error',reject);});
  const rooms=io.sockets.sockets.get(shared.id!)?.rooms;
  expect(rooms?.has(t.sessionId+':team:'+g.teamId)).toBe(true);
  expect(rooms?.has(t.sessionId+':teacher')).toBe(false);
 }finally{sockets.forEach(s=>s.disconnect());await new Promise<void>(resolve=>io.close(()=>resolve()));}
});
