import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createTeacherSession } from '../helpers/teacher.js';
import { afterEach,it,expect,vi } from 'vitest';
import { testDatabase } from '../helpers/database.js';
import { createApp } from '../../apps/server/src/app.js';
import type { GoogleProvider } from '../../apps/server/src/google/provider.js';
import { driveMetadataScope } from '../../apps/server/src/google/provider.js';
import { encrypt,decrypt } from '../../apps/server/src/google/crypto.js';
import { HttpError } from '../../apps/server/src/errors.js';
const origin='http://localhost:5173';
afterEach(()=>vi.unstubAllEnvs());
it('同一瀏覽器的兩位老師可同時授權 Google，回呼各自綁定原教室與帳號',async()=>{
 vi.stubEnv('GOOGLE_CLIENT_ID','test-client');vi.stubEnv('GOOGLE_CLIENT_SECRET','test-secret');
 vi.stubEnv('GOOGLE_REDIRECT_URI','http://localhost:3000/api/google/callback');vi.stubEnv('TOKEN_ENCRYPTION_KEY','ab'.repeat(32));
 const db=await testDatabase();
 try{
  const provider:GoogleProvider={exchange:async(code)=>({access_token:code}),listSpreadsheets:vi.fn(),sheet:vi.fn(),revoke:vi.fn()};
  const browser=request.agent(createApp(db.pool,undefined,provider));
  const first=randomUUID(),second=randomUUID();
  const post=(tab:string,path:string)=>browser.post('/api'+path).set('Origin',origin).set('X-Quiz-Teacher-Tab',tab).set('X-Quiz-View','teacher');
  await post(first,'/teacher/login').send({username:'teacher',password:process.env.TEACHER_PASSWORD}).expect(200);
  await post(first,'/teacher/accounts').send({username:'另一位老師',password:'staff-password'}).expect(201);
  await post(second,'/teacher/login').send({username:'另一位老師',password:'staff-password'}).expect(200);
  const rooms=[];
  for(const tab of [first,second]){
   const {body:room}=await post(tab,'/sessions').send({title:'測試教室'}).expect(201);
   const {body}=await post(tab,'/google/authorize').set('X-CSRF-Token',room.csrf).send({}).expect(200);
   rooms.push({id:room.sessionId,state:new URL(body.url).searchParams.get('state')});
  }
  for(const room of rooms.reverse()){
   await browser.get('/api/google/callback').query({state:room.state,code:room.id}).expect(302);
   const {rows}=await db.pool.query('SELECT encrypted_tokens FROM google_connections WHERE session_id=$1',[room.id]);
   expect(decrypt<{access_token:string}>(rows[0].encrypted_tokens,room.id).access_token).toBe(room.id);
  }
 }finally{await db.close();}
});
it('OAuth state 綁定瀏覽器、一次使用、拒絕授權不儲存 token；成功 token 加密並可撤銷',async()=>{
 vi.stubEnv('GOOGLE_CLIENT_ID','test-client');vi.stubEnv('GOOGLE_CLIENT_SECRET','test-secret');vi.stubEnv('GOOGLE_REDIRECT_URI','http://localhost:3000/api/google/callback');vi.stubEnv('TOKEN_ENCRYPTION_KEY','ab'.repeat(32));
 const db=await testDatabase();
 try{
  const provider:GoogleProvider={exchange:vi.fn(async()=>({access_token:'access-secret',refresh_token:'refresh-secret'})),listSpreadsheets:vi.fn(),sheet:vi.fn(),revoke:vi.fn(async()=>{})};
  const app=createApp(db.pool,undefined,provider),agent=request.agent(app);
  const host=(await createTeacherSession(agent,'Google')).body;
  const post=(p:string,b={})=>agent.post('/api/google/'+p).set('Origin',origin).set('X-CSRF-Token',host.csrf).send(b);
  const auth=await post('authorize');expect(auth.status).toBe(200);
  expect(new URL(auth.body.url).searchParams.get('scope')?.split(' ')).toEqual(['https://www.googleapis.com/auth/spreadsheets.readonly',driveMetadataScope]);
  const state=new URL(auth.body.url).searchParams.get('state');
  expect((await request(app).get('/api/google/callback').query({state,code:'code'})).status).toBe(400);
  expect((await agent.get('/api/google/callback').query({state,error:'access_denied'})).headers.location).toBe(origin+'/?google=import-denied');
  expect((await db.pool.query('SELECT * FROM google_connections')).rowCount).toBe(0);
  const retry=await post('authorize'),next=new URL(retry.body.url).searchParams.get('state');
  expect((await agent.get('/api/google/callback').query({state:next,code:'code'})).headers.location).toBe(origin+'/?google=import');
  const encrypted=(await db.pool.query('SELECT encrypted_tokens FROM google_connections')).rows[0].encrypted_tokens;
  expect(encrypted).not.toContain('secret');expect(decrypt<any>(encrypted,host.sessionId).refresh_token).toBe('refresh-secret');
  expect(()=>decrypt(encrypted,'other-session')).toThrow();
  const permissions=()=>agent.get('/api/google/permissions');
  for(const [scope,write,create] of [
   ['https://www.googleapis.com/auth/spreadsheets.readonly',false,false],
   ['https://www.googleapis.com/auth/spreadsheets',true,false],
   ['https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.file',true,true],
  ] as const){
   await db.pool.query('UPDATE google_connections SET encrypted_tokens=$2 WHERE session_id=$1',[host.sessionId,encrypt({...decrypt<any>(encrypted,host.sessionId),scope},host.sessionId)]);
   expect((await permissions()).body).toEqual({read:true,write,create,browse:false});
  }
  expect((await post('spreadsheets')).body.code).toBe('GOOGLE_DRIVE_SCOPE_REQUIRED');
  expect(provider.listSpreadsheets).not.toHaveBeenCalled();
  const granted={access_token:'old',scope:'https://www.googleapis.com/auth/spreadsheets.readonly '+driveMetadataScope};
  await db.pool.query('UPDATE google_connections SET encrypted_tokens=$2 WHERE session_id=$1',[host.sessionId,encrypt(granted,host.sessionId)]);
  expect((await permissions()).body).toEqual({read:true,write:false,create:false,browse:true});
  const files=[{id:'testSpreadsheet',name:'課堂填空'}];
  vi.mocked(provider.listSpreadsheets).mockResolvedValueOnce({files,nextPageToken:'next',tokens:{...granted,access_token:'fresh'}});
  const page=await post('spreadsheets',{query:'課堂',pageToken:'second'});
  expect(page.status).toBe(200);expect(page.body).toEqual({files,nextPageToken:'next'});
  expect(provider.listSpreadsheets).toHaveBeenCalledWith(granted,{query:'課堂',pageToken:'second'});
  const other=request.agent(app),another=(await createTeacherSession(other,'other')).body;
  expect((await other.post('/api/google/spreadsheets').set('Origin',origin).set('X-CSRF-Token',another.csrf).send({})).body.code).toBe('GOOGLE_AUTH_REQUIRED');
  const projector=(await agent.post('/api/sessions/'+host.sessionId+'/projector').set('Origin',origin).set('X-CSRF-Token',host.csrf).send({})).body;
  const screen=request.agent(app),joined=(await screen.post('/api/join').set('Origin',origin).send({code:projector.code})).body;
  expect((await screen.post('/api/google/spreadsheets').set('Origin',origin).set('X-CSRF-Token',joined.csrf).send({})).body.code).toBe('FORBIDDEN');
  expect((await agent.get('/api/google/callback').query({state:next,code:'code'})).status).toBe(400);
  expect((await post('revoke')).status).toBe(200);
  expect((await permissions()).body).toEqual({read:false,write:false,create:false,browse:false});
  expect((await db.pool.query('SELECT * FROM google_connections')).rowCount).toBe(0);
 }finally{await db.close();}
});
it('指定 Google 工作表範圍保存來源快照；API 失敗不建立部分文件',async()=>{
 vi.stubEnv('TOKEN_ENCRYPTION_KEY','cd'.repeat(32));
 const db=await testDatabase();
 try{
  const snapshot={properties:{title:'範例'},sheets:[{properties:{sheetId:0,title:'學習單'},data:[{rowData:[{values:[{userEnteredValue:{stringValue:'題號'}},{userEnteredValue:{stringValue:'題目'}},{userEnteredValue:{stringValue:'作答'}}]},{values:[{userEnteredValue:{numberValue:1}},{userEnteredValue:{stringValue:'文字題'}}]}]}]}]};
  const provider:GoogleProvider={exchange:vi.fn(),listSpreadsheets:vi.fn(),sheet:vi.fn(async()=>({snapshot,tokens:{access_token:'updated'}})),revoke:vi.fn()};
  const agent=request.agent(createApp(db.pool,undefined,provider));
  const host=(await createTeacherSession(agent,'Google')).body;
  await db.pool.query('INSERT INTO google_connections VALUES($1,$2,now())',[host.sessionId,encrypt({access_token:'old'},host.sessionId)]);
  const post=()=>agent.post('/api/google/import').set('Origin',origin).set('X-CSRF-Token',host.csrf).send({spreadsheetId:'testSpreadsheet',selections:[{sheetId:0,title:'學習單',range:'A1:C2'}]});
  const imported=await post();expect(imported.status).toBe(201);expect(imported.body.questions[0].locator.address).toBe('C2');
  expect(imported.body.questions[0].prompt).toBe('文字題');
  const stored=(await db.pool.query('SELECT * FROM documents')).rows[0];
  expect(stored.source.spreadsheetId).toBe('testSpreadsheet');expect(JSON.parse(stored.original.toString())).toEqual(snapshot);
  vi.mocked(provider.sheet).mockRejectedValueOnce(new HttpError(403,'GOOGLE_API_FAILED','授權失效'));
  expect((await post()).status).toBe(403);expect((await db.pool.query('SELECT * FROM documents')).rowCount).toBe(1);
 }finally{await db.close();}
});
it('留白讀取整張工作表並保留每題的回填位置，可與指定範圍混用',async()=>{
 vi.stubEnv('TOKEN_ENCRYPTION_KEY','ad'.repeat(32));
 const db=await testDatabase();
 try{
  const text=(stringValue:string)=>({userEnteredValue:{stringValue}});
  const title="老師's 學習單";
  const snapshot={sheets:[
   {properties:{sheetId:7,title,gridProperties:{rowCount:20000,columnCount:100}},data:[{startRow:3,startColumn:1,rowData:[
    {values:['題號','題目','作答'].map(text)},
    {values:['1','第一小題','（1）'].map(text)},
    {values:[{},text('第二小題'),text('（2）')]},
    {values:[]},{values:[text('補充 ___')]},
   ]}],merges:[{startRowIndex:4,endRowIndex:6,startColumnIndex:1,endColumnIndex:2}]},
   {properties:{sheetId:8,title:'延伸題'},data:[{startRow:9,startColumn:2,rowData:[{values:[text('指定 ___')]}]}]},
  ]};
  const provider:GoogleProvider={exchange:vi.fn(),listSpreadsheets:vi.fn(),revoke:vi.fn(),sheet:vi.fn(async tokens=>({snapshot,tokens}))};
  const host=request.agent(createApp(db.pool,undefined,provider));
  const h=(await createTeacherSession(host,'全部題目')).body;
  await db.pool.query('INSERT INTO google_connections VALUES($1,$2,now())',[h.sessionId,encrypt({access_token:'fake'},h.sessionId)]);
  const post=(path:string,body:object)=>host.post(path).set('Origin',origin).set('X-CSRF-Token',h.csrf).send(body);
  const {status,body}=await post('/api/google/import',{spreadsheetId:'testSpreadsheet',selections:[
   {sheetId:7,title,range:'  '},{sheetId:8,title:'延伸題',range:'C10:C10'},
  ]});
  expect(status).toBe(201);
  expect(body.questions.map((q:any)=>q.locator.address)).toEqual(['E5','E6','B8','C10']);
  const requested=["'老師''s 學習單'","'延伸題'!C10:C10"];
  expect(provider.sheet).toHaveBeenCalledWith({access_token:'fake'},'testSpreadsheet',requested);
  const {source}=(await db.pool.query('SELECT source FROM documents WHERE id=$1',[body.documentId])).rows[0];
  expect(source.ranges).toEqual(requested);
  expect(source.selections.map((s:any)=>s.range)).toEqual(['B4:E8','C10:C10']);
  expect((await post('/api/sessions/'+h.sessionId+'/confirm',{documentId:body.documentId})).status).toBe(200);
 }finally{await db.close();}
});
it('副本建立回應遺失可找回；原檔衝突拒絕、寫後待查只核對不重寫',async()=>{
 vi.stubEnv('TOKEN_ENCRYPTION_KEY','de'.repeat(32));
 const db=await testDatabase();
 try{
  const cell=(text:string)=>({userEnteredValue:{stringValue:text}});
  const original={properties:{title:'測試稿'},sheets:[{properties:{sheetId:0,title:'表'},data:[{rowData:[{values:[cell('題號'),cell('題目'),cell('作答')]},{values:[cell('1'),cell('原本題目'),cell('___')]}]}]}]};
  let live=structuredClone(original);
  const copy={properties:{title:'副本'},sheets:[{properties:{sheetId:0,title:'Sheet1'}}]};
  const output={find:vi.fn(async()=>'copyId'),create:vi.fn(async():Promise<string>=>{throw new Error('lost response');}),update:vi.fn(async(..._args:any[])=>{})};
  const provider:GoogleProvider={exchange:vi.fn(),listSpreadsheets:vi.fn(),revoke:vi.fn(),output,sheet:vi.fn(async(tokens,id)=>({tokens,snapshot:id==='copyId'?copy:live}))};
  const host=request.agent(createApp(db.pool,undefined,provider));
  const h=(await createTeacherSession(host,'Google 匯出')).body;
  const base='/api/sessions/'+h.sessionId;
  const post=(path:string,body:any)=>host.post(path).set('Origin',origin).set('X-CSRF-Token',h.csrf).send(body);
  await db.pool.query('INSERT INTO google_connections VALUES($1,$2,now())',[h.sessionId,encrypt({access_token:'fake'},h.sessionId)]);
  const doc=(await post('/api/google/import',{spreadsheetId:'testSpreadsheet',selections:[{sheetId:0,title:'表'}]})).body;
  await host.put(base+'/mapping').set('Origin',origin).set('X-CSRF-Token',h.csrf).send({documentId:doc.documentId,questions:doc.questions.map((q:any)=>({...q,prompt:'修改後的題目'}))}).expect(200);
  await post(base+'/confirm',{documentId:doc.documentId});await post(base+'/activate',{});
  for(const action of ['open','close','supplement','finalize']){
   const state=(await host.get(base+'/state')).body;
   expect((await post(base+'/commands',{action,requestId:crypto.randomUUID(),roundId:state.round.id,expectedVersion:state.version,answers:{[doc.questions[0].id]:'=老師'}})).status).toBe(200);
  }
  const exp=(mode:string,previewId?:string)=>post('/api/google/export',{mode,requestId:crypto.randomUUID(),previewId});
  const version=(await host.get(base+'/state')).body.version;
  await db.pool.query("INSERT INTO export_jobs(id,session_id,request_id,result_version,format,status,external_id,context) VALUES($1,$2,$3,$4,'google-copy','COMPLETE','legacy-copy',$5)",[crypto.randomUUID(),h.sessionId,crypto.randomUUID(),version,{contentVersion:2}]);
  expect((await exp('copy')).status).toBe(502);
  expect((await exp('copy')).body.spreadsheetId).toBe('copyId');expect((await exp('copy')).body.spreadsheetId).toBe('copyId');
  expect(output.create).toHaveBeenCalledTimes(1);expect(output.update).toHaveBeenCalledTimes(1);
  const copyBatch=output.update.mock.calls[0][2];expect(JSON.stringify(copyBatch)).toContain('=老師');expect(JSON.stringify(copyBatch)).toContain('修改後的題目');
  const preview=(await exp('preview')).body;expect(preview.targets).toEqual(['表!C2','表!B2']);
  live.sheets[0].data[0].rowData[1].values[1].userEnteredValue.stringValue='外部修改';
  expect((await exp('overwrite',preview.previewId)).body.code).toBe('GOOGLE_SOURCE_CHANGED');
  live=structuredClone(original);
  output.update.mockImplementationOnce(async(_tokens,id,batch)=>{
   expect(id).toBe('testSpreadsheet');
   for(const request of batch){const update=request.updateCells;live.sheets[0].data[0].rowData[update.start.rowIndex].values[update.start.columnIndex]=update.rows[0].values[0];}
   throw new Error('lost response');
  });
  expect((await exp('overwrite',preview.previewId)).body.code).toBe('GOOGLE_VERIFY_REQUIRED');
  expect((await exp('overwrite',preview.previewId)).body.spreadsheetId).toBe('testSpreadsheet');
  expect(output.update).toHaveBeenCalledTimes(2);
  expect(live.sheets[0].data[0].rowData[1].values[1].userEnteredValue.stringValue).toBe('修改後的題目');
  expect((await db.pool.query('SELECT answer,source FROM final_answers')).rows).toEqual([{answer:'=老師',source:'teacher_no_winner'}]);
 }finally{await db.close();}
});
