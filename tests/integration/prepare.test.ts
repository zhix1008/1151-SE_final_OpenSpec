import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createTeacherSession } from '../helpers/teacher.js';
import { it,expect } from 'vitest';
import { testDatabase } from '../helpers/database.js';
import { createApp } from '../../apps/server/src/app.js';
import ExcelJS from 'exceljs';
it('映射衝突、重複與不連續題組拒收；確認、合併拆分、答案設定及啟用後凍結',async()=>{
 const db=await testDatabase();
 try{
  const agent=request.agent(createApp(db.pool)),origin='http://localhost:5173';
  const host=(await createTeacherSession(agent,'準備')).body;
  const path='/api/sessions/'+host.sessionId;
  const post=(url:string,b={})=>agent.post(path+url).set('Origin',origin).set('X-CSRF-Token',host.csrf).send(b);
  const put=(url:string,b:any)=>agent.put(path+url).set('Origin',origin).set('X-CSRF-Token',host.csrf).send(b);
  const uploaded=await agent.post(path+'/imports').set('Origin',origin).set('X-CSRF-Token',host.csrf).attach('file',Buffer.from('___ ___ ___'),'a.txt');
  const {documentId,questions}=uploaded.body;
  expect((await post('/activate')).body.code).toBe('PREVIEW_REQUIRED');
  expect((await put('/mapping',{documentId,questions:[questions[0],questions[0]]})).status).toBe(400);
  expect((await put('/mapping',{documentId,questions:[questions[0],{...questions[0],id:randomUUID()}]})).status).toBe(400);
  expect((await put('/mapping',{documentId,questions:questions.map((q:any,i:number)=>({...q,groupKey:i===1?'B':'A'}))})).status).toBe(400);
  const merged=questions.map((q:any)=>({...q,groupKey:'A'}));
  expect((await put('/mapping',{documentId,questions:merged})).status).toBe(200);
  expect((await db.pool.query('SELECT * FROM question_groups')).rowCount).toBe(1);
  expect((await put('/mapping',{documentId,questions})).status).toBe(200);
  expect((await db.pool.query('SELECT * FROM question_groups')).rowCount).toBe(3);
  expect((await put('/answer-keys',{keys:[{questionId:questions[0].id,primaryAnswer:'   '}]})).status).toBe(400);
  expect((await put('/answer-keys',{keys:[{questionId:questions[0].id,primaryAnswer:null,accepted:['CPU']}]})).status).toBe(400);
  expect((await put('/answer-keys',{keys:[{questionId:questions[0].id,primaryAnswer:' CPU ',accepted:['處理器'],caseSensitive:true}],cooldownSeconds:10})).status).toBe(200);
  expect((await db.pool.query('SELECT * FROM answer_keys')).rows[0]).toMatchObject({primary_answer:'CPU',accepted:['處理器'],case_sensitive:true});
  expect((await post('/confirm',{documentId})).status).toBe(200);
  expect((await post('/activate')).status).toBe(200);
  expect((await db.pool.query('SELECT * FROM rounds')).rowCount).toBe(3);
  expect((await put('/mapping',{documentId,questions})).body.code).toBe('SESSION_FROZEN');
  expect((await put('/answer-keys',{keys:[]})).body.code).toBe('SESSION_FROZEN');
 }finally{await db.close();}
});
it('表格匯入、確認及啟用保留格內底線位置',async()=>{
 const db=await testDatabase();
 try{
  const workbook=new ExcelJS.Workbook();workbook.addWorksheet('表格').getCell('B2').value='第一格 ___ 第二格 ___';
  const agent=request.agent(createApp(db.pool)),origin='http://localhost:5173';
  const host=(await createTeacherSession(agent,'表格')).body,path='/api/sessions/'+host.sessionId;
  const doc=(await agent.post(path+'/imports').set('Origin',origin).set('X-CSRF-Token',host.csrf).attach('file',Buffer.from(await workbook.xlsx.writeBuffer()),'table.xlsx')).body;
  expect(doc.questions).toHaveLength(2);
  expect((await agent.post(path+'/confirm').set('Origin',origin).set('X-CSRF-Token',host.csrf).send({documentId:doc.documentId})).status).toBe(200);
  expect((await agent.post(path+'/activate').set('Origin',origin).set('X-CSRF-Token',host.csrf).send({})).status).toBe(200);
 }finally{await db.close();}
});
it('無自動定位原稿可手動設定，重新匯入使確認失效',async()=>{
 const db=await testDatabase();
 try{
  const agent=request.agent(createApp(db.pool)),origin='http://localhost:5173';
  const host=(await createTeacherSession(agent,'手動')).body,path='/api/sessions/'+host.sessionId;
  const upload=()=>agent.post(path+'/imports').set('Origin',origin).set('X-CSRF-Token',host.csrf).attach('file',Buffer.from('答案：空白'),'manual.txt');
  const doc=(await upload()).body;
  expect(doc.questions).toHaveLength(0);
  expect((await agent.put(path+'/mapping').set('Origin',origin).set('X-CSRF-Token',host.csrf).send({documentId:doc.documentId,questions:[{id:randomUUID(),label:'1',groupKey:'1',locator:{kind:'text',start:3,end:5}}]})).status).toBe(200);
  expect((await agent.post(path+'/confirm').set('Origin',origin).set('X-CSRF-Token',host.csrf).send({documentId:doc.documentId})).status).toBe(200);
  await upload();
  expect((await db.pool.query('SELECT * FROM documents WHERE confirmed=true')).rowCount).toBe(0);
 }finally{await db.close();}
});
