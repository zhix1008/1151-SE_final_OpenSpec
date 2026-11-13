import assert from 'node:assert/strict';
import https from 'node:https';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {randomUUID,createHash} from 'node:crypto';
import {testDatabase} from '../tests/helpers/database.ts';

// Run via node --import tsx, against an isolated test schema. Both arguments are built server entry points.
const [current,previous]=process.argv.slice(2);
assert(current&&previous,'請指定目前及相容前版的 apps/server/dist/index.js');
const digest=async file=>createHash('sha256').update(await readFile(file)).digest('hex');
assert.notEqual(await digest(current),await digest(previous),'回退演練需要兩個不同的 build');
const dir=await mkdtemp(path.join(tmpdir(),'quiz-release-'));
const key=path.join(dir,'key.pem'),cert=path.join(dir,'cert.pem'),dump=path.join(dir,'schema.dump');
const pgBin=process.env.PG_BIN??(process.platform==='win32'?'C:/Program Files/PostgreSQL/17/bin':'');
const openssl=process.env.OPENSSL_BIN??(process.platform==='win32'?'C:/Program Files/Git/usr/bin/openssl.exe':'openssl');
const drillPassword=randomUUID();
process.env.TEACHER_USERNAME='teacher';
process.env.TEACHER_PASSWORD=drillPassword;
const db=await testDatabase();
const database=new URL(process.env.TEST_DATABASE_URL??'postgresql://quiz:quiz_local_only@127.0.0.1:55432/quiz');
const port=Number(process.env.DRILL_PORT??31443),origin='https://127.0.0.1:'+port;
const isolated=new URL(database);isolated.searchParams.set('options','-c search_path='+db.schema);
let service,ca,held=false;
function run(binary,args,env=process.env){
 const result=spawnSync(binary,args,{env,windowsHide:true,encoding:'utf8'});
 if(result.status!==0)throw new Error(binary+' 失敗 '+(result.error?.message??result.stderr));
}
function request(route,method='GET',body,auth={}){
 return new Promise((resolve,reject)=>{
  const req=https.request(origin+route,{ca,method,headers:{Origin:origin,'Content-Type':'application/json',Cookie:auth.cookie??'','X-CSRF-Token':auth.csrf??''}},res=>{
   let content='';res.setEncoding('utf8');res.on('data',s=>content+=s);res.on('end',()=>{
    try{assert(res.statusCode<300,'API '+route+' '+res.statusCode);resolve({data:JSON.parse(content),cookies:(res.headers['set-cookie']??[]).map(c=>c.split(';')[0]).join('; ')});}catch(e){reject(e);}
   });});
  req.on('error',reject);req.end(body===undefined?undefined:JSON.stringify(body));
 });
}
async function start(entry){
 service=spawn(process.execPath,[path.resolve(entry)],{stdio:'ignore',windowsHide:true,env:{...process.env,NODE_ENV:'production',TEACHER_PASSWORD:drillPassword,DATABASE_URL:isolated.href,APP_ORIGIN:origin,PORT:String(port),TLS_CERT_FILE:cert,TLS_KEY_FILE:key}});
 for(let i=0;i<100;i++){
  assert(service.exitCode===null,'測試服務無法啟動');
  try{await request('/api/health');return;}catch{await new Promise(r=>setTimeout(r,100));}
 }
 throw new Error('測試服務啟動逾時');
}
async function stop(){if(service&&service.exitCode===null&&service.signalCode===null){const exited=once(service,'exit');service.kill();await exited;}service=undefined;}
try{
 run(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert]);
 ca=await readFile(cert);
 await start(current);
 const login=await request('/api/teacher/login','POST',{username:'teacher',password:drillPassword});
 const host=await request('/api/sessions','POST',{title:'部署回退演練'},{cookie:login.cookies});
 const {sessionId,csrf}=host.data,auth={csrf,cookie:[login.cookies,host.cookies].join('; ')};
 const team=(await request('/api/sessions/'+sessionId+'/teams','POST',{name:'測試組'},auth)).data;
 const joined=await request('/api/join','POST',{code:team.code,name:'學生'});
 // Upload with the same HTTPS origin and teacher cookies.
 const payload=Buffer.from('--quiz\r\nContent-Disposition: form-data; name="file"; filename="test.txt"\r\nContent-Type: text/plain\r\n\r\n___\r\n--quiz--\r\n');
 const doc=await new Promise((resolve,reject)=>{
  const req=https.request(origin+'/api/sessions/'+sessionId+'/imports',{ca,method:'POST',headers:{Origin:origin,Cookie:auth.cookie,'X-CSRF-Token':csrf,'Content-Type':'multipart/form-data; boundary=quiz'}},res=>{
   let body='';res.on('data',x=>body+=x);res.on('end',()=>{try{assert.equal(res.statusCode,201);resolve(JSON.parse(body));}catch(e){reject(e);}});});req.on('error',reject);req.end(payload);
 });
 const base='/api/sessions/'+sessionId;
 await request(base+'/confirm','POST',{documentId:doc.documentId},auth);
 await request(base+'/activate','POST',{},auth);
 const state=async()=>(await request(base+'/state','GET',undefined,auth)).data;
 const s=await state();
 await request(base+'/commands','POST',{roundId:s.round.id,expectedVersion:s.version,requestId:randomUUID(),action:'open'},auth);
 await request(base+'/commands','POST',{roundId:s.round.id,requestId:randomUUID(),action:'submit',answers:{[doc.questions[0].id]:'演練答案'}},{csrf:joined.data.csrf,cookie:joined.cookies});
 await stop();
 const toolEnv={...process.env,PGHOST:database.hostname,PGPORT:database.port,PGUSER:decodeURIComponent(database.username),PGPASSWORD:decodeURIComponent(database.password),PGDATABASE:decodeURIComponent(database.pathname.slice(1))};
 run(path.join(pgBin,'pg_dump'),['-Fc','-n',db.schema,'-f',dump],toolEnv);
 // Restore the backup under its original schema name, retaining the previous schema until verification finishes.
 await db.pool.query('ALTER SCHEMA "'+db.schema+'" RENAME TO "'+db.schema+'_held"');held=true;
 run(path.join(pgBin,'pg_restore'),['--exit-on-error','--no-owner','-d',toolEnv.PGDATABASE,dump],toolEnv);
 await start(previous);
 const recovered=await state();assert.equal(recovered.round.status,'INTERRUPTED');
 await request(base+'/commands','POST',{roundId:s.round.id,expectedVersion:recovered.version,requestId:randomUUID(),action:'recover',recovery:'review'},auth);
 const reviewing=await state();assert.equal(reviewing.submissions.length,1);assert.equal(reviewing.submissions[0].answers[0].raw_answer,'演練答案');
 console.log('HTTPS、備份還原、回退到不同 build、原身分續審與提交內容核對通過');
}finally{
 await stop();if(held)await db.pool.query('DROP SCHEMA "'+db.schema+'_held" CASCADE');
 await db.close();await rm(dir,{recursive:true,force:true});
}
