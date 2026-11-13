import request from 'supertest';
import { createTeacherSession } from '../helpers/teacher.js';
import { it,expect } from 'vitest';
import { testDatabase } from '../helpers/database.js';
import { createApp } from '../../apps/server/src/app.js';
import { migrate } from '../../apps/server/src/migrate.js';
it('上傳保存快照，拒絕無效檔不影響原題目，重匯入保留原稿版本',async()=>{
 const db=await testDatabase();
 try{
  const agent=request.agent(createApp(db.pool)),origin='http://localhost:5173';
  const host=(await createTeacherSession(agent,'匯入測試')).body;
  const post=(text:Buffer,name:string)=>agent.post('/api/sessions/'+host.sessionId+'/imports').set('Origin',origin).set('X-CSRF-Token',host.csrf).attach('file',text,name);
  expect((await post(Buffer.from('___ then ___'),'a.txt')).status).toBe(201);
  expect((await db.pool.query('SELECT * FROM questions')).rowCount).toBe(2);
  const bad=await post(Buffer.from('broken'),'a.xlsx');expect(bad.status).toBe(400);
  expect((await db.pool.query('SELECT * FROM documents')).rowCount).toBe(1);
  expect((await post(Buffer.from('___'),'b.txt')).status).toBe(201);
  expect((await db.pool.query('SELECT * FROM documents')).rowCount).toBe(2);
  expect((await db.pool.query('SELECT * FROM questions')).rowCount).toBe(1);
  expect((await db.pool.query("SELECT original FROM documents WHERE name='a.txt'")).rows[0].original.toString()).toBe('___ then ___');
  await db.pool.query("UPDATE sessions SET status='ACTIVE'");
  expect((await post(Buffer.from('___'),'c.txt')).status).toBe(409);
 }finally{await db.close();}
});
it('舊教室的文字預覽只更新自動擷取的題文，保留教師自訂題文和回填位置',async()=>{
 const db=await testDatabase();
 try{
  const host=request.agent(createApp(db.pool)),session=(await createTeacherSession(host,'舊學習單')).body;
  const source='這是一段較長的題目'.repeat(12)+' ___。\r\n另一題 ___。';
  const imported=await host.post('/api/sessions/'+session.sessionId+'/imports').set('Origin','http://localhost:5173').set('X-CSRF-Token',session.csrf).attach('file',Buffer.from(source),'問題.txt');
  const [first,second]=imported.body.questions,loc=first.locator;
  await db.pool.query('UPDATE questions SET prompt=$2 WHERE id=$1',[first.id,source.slice(loc.start-50,loc.end+50)]);
  await db.pool.query('UPDATE questions SET prompt=$2 WHERE id=$1',[second.id,'老師自訂']);
  await db.pool.query('DELETE FROM schema_migrations WHERE name=$1',['009_text_question_prompts.ts']);
  await migrate(db.pool);
  const read=await host.get('/api/sessions/'+session.sessionId+'/imports');
  expect(read.body.questions[0]).toMatchObject({id:first.id,locator:loc,prompt:source.split('\r\n')[0]});
  expect(read.body.questions[1].prompt).toBe('老師自訂');
 }finally{await db.close();}
});
