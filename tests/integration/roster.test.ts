import {it,expect} from 'vitest';
import request from 'supertest';
import ExcelJS from 'exceljs';
import {createApp} from '../../apps/server/src/app.js';
import {testDatabase} from '../helpers/database.js';
import {createTeacherSession} from '../helpers/teacher.js';
const origin='http://localhost:5173';
it('分組 Excel 預覽不寫入，確認合併去重並讓學生沿用名單身分',async()=>{
 const db=await testDatabase();
 try{
  const app=createApp(db.pool),host=request.agent(app),h=(await createTeacherSession(host,'Excel 分組')).body,base='/api/sessions/'+h.sessionId;
  const post=(path:string,body:any)=>host.post(base+path).set('Origin',origin).set('X-CSRF-Token',h.csrf).send(body);
  await post('/teams',{name:'A'}).expect(201);
  const book=new ExcelJS.Workbook();book.addWorksheet('分組名單').addRows([['組別名稱','學生姓名'],['A','小明'],['A','小明'],['B','小華'],['C','']]);const buffer=Buffer.from(await book.xlsx.writeBuffer());
  const upload=(mode:string,previewHash='')=>host.post(base+'/teams/imports').set('Origin',origin).set('X-CSRF-Token',h.csrf).field('mode',mode).field('previewHash',previewHash).attach('file',buffer,'分組.xlsx');
  await host.get(base+'/teams/template').expect(200).expect('Content-Type',/spreadsheetml/);
  await request(app).get(base+'/teams/template').expect(401);
  const preview=(await upload('preview').expect(200)).body;expect(preview).toMatchObject({newTeams:2,newStudents:2,skippedStudents:1});
  expect((await db.pool.query('SELECT * FROM teams')).rowCount).toBe(1);expect((await db.pool.query('SELECT * FROM members')).rowCount).toBe(0);
  await upload('commit','invalid').expect(409);await upload('commit',preview.previewHash).expect(200);
  const groups=(await host.get(base+'/groups')).body;expect(groups).toHaveLength(3);for(const group of groups)expect(group.code).toMatch(/^\d{6}$/);
  const a=groups.find((g:any)=>g.name==='A');expect(a.members.map((m:any)=>m.name)).toEqual(['小明']);
  for(let i=0;i<2;i++){
   const student=request.agent(app);await student.post('/api/join').set('Origin',origin).set('X-Quiz-View','student').send({code:a.code,name:'小明'}).expect(200);
   expect((await student.get('/api/me').set('X-Quiz-View','student')).body.member_id).toBe(a.members[0].id);
   await student.get(base+'/teams/template').set('X-Quiz-View','student').expect(403);
  }
  expect((await db.pool.query('SELECT * FROM members')).rowCount).toBe(2);
  const repeated=(await upload('preview')).body;expect(repeated).toMatchObject({newTeams:0,newStudents:0,skippedStudents:3});
  await upload('commit',repeated.previewHash).expect(200);expect((await db.pool.query('SELECT * FROM members')).rowCount).toBe(2);
  await host.delete(base+'/teams/'+a.id).set('Origin',origin).set('X-CSRF-Token',h.csrf).send({}).expect(200);
  const stale=await upload('commit',repeated.previewHash).expect(409);
  expect(stale.body.code).toBe('ROSTER_CHANGED');
  const replacement=(await upload('preview').expect(200)).body;
  expect(replacement).toMatchObject({newTeams:1,newStudents:1,skippedStudents:2});
  await upload('commit',replacement.previewHash).expect(200);
  const current=(await host.get(base+'/groups').expect(200)).body.filter((g:any)=>g.name==='A');
  expect(current).toHaveLength(1);
  const [newTeam]=current;
  expect(newTeam.id).not.toBe(a.id);
  expect(newTeam.code).not.toBe(a.code);
  expect(newTeam.members).toHaveLength(1);
  expect(newTeam.members[0].id).not.toBe(a.members[0].id);
  const join=(code:string)=>request(app).post('/api/join').set('Origin',origin).set('X-Quiz-View','student').send({code,name:'小明'});
  await join(a.code).expect(401);
  expect((await join(newTeam.code).expect(200)).body.teamId).toBe(newTeam.id);
  const next=(await upload('preview').expect(200)).body;
  expect(next).toMatchObject({newTeams:0,newStudents:0,skippedStudents:3});
  expect(next.groups.find((g:any)=>g.name==='A').teamId).toBe(newTeam.id);
 }finally{await db.close();}
});
it('預覽後名單改變須重新確認，格式錯誤不留下半套分組',async()=>{
 const db=await testDatabase();
 try{
  const app=createApp(db.pool),host=request.agent(app),h=(await createTeacherSession(host,'衝突分組')).body,base='/api/sessions/'+h.sessionId;
  const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('分組名單');sheet.addRows([['組別名稱','學生姓名'],['A','小明'],['','缺組名']]);
  const upload=async(mode:string,hash='')=>host.post(base+'/teams/imports').set('Origin',origin).set('X-CSRF-Token',h.csrf).field('mode',mode).field('previewHash',hash).attach('file',Buffer.from(await book.xlsx.writeBuffer()),'分組.xlsx');
  expect((await upload('preview')).status).toBe(400);expect((await db.pool.query('SELECT * FROM teams')).rowCount).toBe(0);
  sheet.getCell('A3').value='B';const preview=(await upload('preview')).body;
  await host.post(base+'/teams').set('Origin',origin).set('X-CSRF-Token',h.csrf).send({name:'A'}).expect(201);
  const conflict=await upload('commit',preview.previewHash);expect(conflict.body.code).toBe('ROSTER_CHANGED');expect((await db.pool.query('SELECT * FROM members')).rowCount).toBe(0);
  await db.pool.query("UPDATE sessions SET status='COMPLETED' WHERE id=$1",[h.sessionId]);expect((await upload('preview')).body.code).toBe('SESSION_FROZEN');
 }finally{await db.close();}
});
