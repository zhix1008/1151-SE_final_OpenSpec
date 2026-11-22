import {randomUUID} from 'node:crypto';
import request from 'supertest';
import {it,expect,vi,afterEach} from 'vitest';
import {testDatabase} from '../helpers/database.js';
import {createTeacherSession} from '../helpers/teacher.js';
import {createApp} from '../../apps/server/src/app.js';
const origin='http://localhost:5173';
afterEach(()=>{vi.unstubAllEnvs();vi.restoreAllMocks();});
it('AI 建議僅老師準備階段可產生，使用畫面草稿且不改寫已儲存答案',async()=>{
 const db=await testDatabase();
 try{
  vi.stubEnv('OPENAI_API_KEY','fake-secret');vi.stubEnv('OPENAI_MODEL','test-model');
  const app=createApp(db.pool),host=request.agent(app),h=(await createTeacherSession(host,'AI 教室')).body,base='/api/sessions/'+h.sessionId;
  const post=(path:string,body:any)=>host.post(base+path).set('Origin',origin).set('X-CSRF-Token',h.csrf).send(body);
  const imported=(await host.post(base+'/imports').set('Origin',origin).set('X-CSRF-Token',h.csrf).attach('file',Buffer.from('水的化學式 ___'),'notes.txt')).body;
  const q={...imported.questions[0],prompt:'畫面修改後的題目'},body={documentId:imported.documentId,questions:[q]};
  const fetcher=vi.spyOn(globalThis,'fetch').mockImplementation(async(_url,options)=>{
   const input=JSON.parse(JSON.parse(options!.body as string).input);expect(input.questions[0].prompt).toBe(q.prompt);
   return new Response(JSON.stringify({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({suggestions:[{questionId:q.id,primaryAnswer:'H2O',accepted:['H₂O'],note:'核對'}]})}]}]}));
  });
  const settings=await host.get(base+'/ai-settings');expect(settings.body).toMatchObject({configured:true,model:'test-model'});expect(JSON.stringify(settings.body)).not.toContain('fake-secret');
  await post('/ai-answers',body).expect(200);expect(fetcher).toHaveBeenCalledTimes(1);
  fetcher.mockImplementationOnce(async()=>new Response(JSON.stringify({error:{code:'credit_balance_exhausted',type:'insufficient_quota'}}),{status:429}));
  const quota=await post('/ai-answers',body).expect(503);expect(quota.body.code).toBe('AI_QUOTA_EXHAUSTED');
  expect((await db.pool.query('SELECT * FROM answer_keys')).rowCount).toBe(0);
  expect((await host.get(base+'/imports')).body.documents[0].confirmed).toBe(false);
  const team=(await post('/teams',{name:'學生組'})).body,student=request.agent(app);
  const joined=(await student.post('/api/join').set('Origin',origin).send({code:team.code,name:'同學'})).body;
  await student.get(base+'/ai-settings').expect(403);
  await student.post(base+'/ai-answers').set('Origin',origin).set('X-CSRF-Token',joined.csrf).send(body).expect(403);
  await host.post(base+'/ai-answers').set('Origin',origin).send(body).expect(403);
  await post('/ai-answers',{...body,documentId:randomUUID()}).expect(409);
  await post('/ai-answers',{...body,questions:[q,q]}).expect(400);
  await post('/confirm',{documentId:imported.documentId}).expect(200);await post('/activate',{}).expect(200);
  expect((await post('/ai-answers',body)).body.code).toBe('SESSION_FROZEN');expect(fetcher).toHaveBeenCalledTimes(2);
 }finally{await db.close();}
});
it('模型產生中啟用活動時，回傳舊建議會被拒絕',async()=>{
 const db=await testDatabase();
 try{
  vi.stubEnv('OPENAI_API_KEY','fake-secret');
  const app=createApp(db.pool),host=request.agent(app),h=(await createTeacherSession(host,'AI 競態')).body,base='/api/sessions/'+h.sessionId;
  const imported=(await host.post(base+'/imports').set('Origin',origin).set('X-CSRF-Token',h.csrf).attach('file',Buffer.from('___'),'notes.txt')).body;
  const q=imported.questions[0];
  vi.spyOn(globalThis,'fetch').mockImplementation(async()=>{
   await db.pool.query("UPDATE sessions SET status='ACTIVE' WHERE id=$1",[h.sessionId]);
   return new Response(JSON.stringify({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({suggestions:[{questionId:q.id,primaryAnswer:'答案',accepted:[],note:''}]})}]}]}));
  });
  const result=await host.post(base+'/ai-answers').set('Origin',origin).set('X-CSRF-Token',h.csrf).send({documentId:imported.documentId,questions:[q]});
  expect(result.body.code).toBe('SESSION_FROZEN');expect((await db.pool.query('SELECT * FROM answer_keys')).rowCount).toBe(0);
 }finally{await db.close();}
});
