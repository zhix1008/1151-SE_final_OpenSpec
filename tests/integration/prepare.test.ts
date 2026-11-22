import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createTeacherSession } from '../helpers/teacher.js';
import { it,expect } from 'vitest';
import { testDatabase } from '../helpers/database.js';
import { createApp } from '../../apps/server/src/app.js';
import ExcelJS from 'exceljs';
it('題目位置不可覆蓋答案、公式或超出範圍；共用合併題目須一致',async()=>{
 const db=await testDatabase();
 try{
  const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('學習單');
  sheet.addRow(['題號','題目','作答','公式']);sheet.addRow([1,'共用題目','___']);sheet.addRow([2,'','___']);sheet.mergeCells('B2:B3');sheet.getCell('D2').value={formula:'1+1',result:2};
  const agent=request.agent(createApp(db.pool)),origin='http://localhost:5173';
  const host=(await createTeacherSession(agent,'題目定位')).body,path='/api/sessions/'+host.sessionId;
  const doc=(await agent.post(path+'/imports').set('Origin',origin).set('X-CSRF-Token',host.csrf).field('ranges',JSON.stringify({'學習單':'A1:D3'})).attach('file',Buffer.from(await book.xlsx.writeBuffer()),'prompts.xlsx')).body;
  const save=(questions:any[])=>agent.put(path+'/mapping').set('Origin',origin).set('X-CSRF-Token',host.csrf).send({documentId:doc.documentId,questions,confirm:true});
  await save(doc.questions).expect(200);
  const conflict=await save(doc.questions.map((q:any,i:number)=>({...q,prompt:i?'不同題目':'共用題目'})));
  expect(conflict.body.code).toBe('PROMPT_CONFLICT');
  for(const promptAddress of ['C2','D2','B3','B4'])await save(doc.questions.map((q:any,i:number)=>i?q:{...q,locator:{...q.locator,promptAddress}})).expect(400);
  await save(doc.questions.map((q:any)=>({...q,prompt:'共同修改',locator:{...q.locator,promptAddress:'B2'}}))).expect(200);
  const saved=(await agent.get(path+'/imports')).body;
  expect(saved.documents[0].confirmed).toBe(true);expect(saved.questions.map((q:any)=>q.locator.promptAddress)).toEqual(['B2','B2']);
 }finally{await db.close();}
});
it('新增與刪除映射和答案一併儲存；失敗不留下半套設定，舊亂碼檔名正常顯示',async()=>{
 const db=await testDatabase();
 try{
  const agent=request.agent(createApp(db.pool)),origin='http://localhost:5173';
  const host=(await createTeacherSession(agent,'新增刪除')).body,path='/api/sessions/'+host.sessionId;
  const put=(body:any)=>agent.put(path+'/mapping').set('Origin',origin).set('X-CSRF-Token',host.csrf).send(body);
  const name='guided notes_單題_範例.txt';
  const doc=(await agent.post(path+'/imports').set('Origin',origin).set('X-CSRF-Token',host.csrf).attach('file',Buffer.from('___ 答案 ___'),name)).body;
  expect((await db.pool.query('SELECT name FROM documents WHERE id=$1',[doc.documentId])).rows[0].name).toBe(name);
  await db.pool.query('UPDATE documents SET name=$2 WHERE id=$1',[doc.documentId,Buffer.from(name).toString('latin1')]);
  expect((await agent.get(path+'/imports')).body.documents[0].name).toBe(name);
  const manual={id:randomUUID(),label:'3',prompt:'手動補充',groupKey:'3',locator:{kind:'text',start:4,end:6}};
  const questions=[doc.questions[0],manual,doc.questions[1]],keys=[{questionId:manual.id,primaryAnswer:'答案',accepted:['其他寫法'],caseSensitive:true}];
  await put({documentId:doc.documentId,questions,keys,cooldownSeconds:7,confirm:true}).expect(200);
  const saved=(await agent.get(path+'/imports')).body;
  expect(saved.documents[0].confirmed).toBe(true);
  expect((await agent.get(path+'/state')).body).toMatchObject({cooldownSeconds:7,cooldownMaxSeconds:8});
  await put({documentId:doc.documentId,questions,keys,cooldownSeconds:7,cooldownMaxSeconds:6,confirm:true}).expect(400);
  expect((await agent.get(path+'/imports')).body).toEqual(saved);
  expect(saved.questions.map((q:any)=>q.id)).toEqual(questions.map(q=>q.id));
  expect(saved.questions[1]).toMatchObject({primary_answer:'答案',accepted:['其他寫法'],case_sensitive:true});
  await put({documentId:doc.documentId,questions:[manual],keys:[{...keys[0],primaryAnswer:null}],confirm:true}).expect(400);
  expect((await agent.get(path+'/imports')).body).toEqual(saved);
  await put({documentId:doc.documentId,questions:[],keys:[],confirm:true}).expect(400);
  await put({documentId:doc.documentId,questions:[],keys:[],confirm:false}).expect(200);
  const empty=(await agent.get(path+'/imports')).body;
  expect(empty.questions).toEqual([]);expect(empty.documents[0].confirmed).toBe(false);
  expect((await db.pool.query('SELECT * FROM answer_keys')).rowCount).toBe(0);
  await put({documentId:doc.documentId,questions:[manual],keys,confirm:true}).expect(200);
 }finally{await db.close();}
});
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
