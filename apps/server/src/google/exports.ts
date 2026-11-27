import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type pg from 'pg';
import type { Credentials } from 'google-auth-library';
import { z } from 'zod';
import { teacher,transaction } from '../auth.js';
import { ensure,HttpError } from '../errors.js';
import { decrypt } from './crypto.js';
import type { GoogleProvider } from './provider.js';
import { answerCells,answerRequests,copyRequests,matchesWritten,requireUnchangedSource } from './output.js';

const contentVersion=3;

export function googleExportRouter(pool:pg.Pool,provider:GoogleProvider){
 const router=Router();
 router.post('/google/export',async(req,res)=>{
  const sessionId=res.locals.identity.session_id;
  teacher(res,sessionId);
  const input=z.object({mode:z.enum(['copy','preview','overwrite']),requestId:z.uuid(),previewId:z.uuid().optional()}).parse(req.body);
  const access=(await pool.query('SELECT encrypted_tokens FROM google_connections WHERE session_id=$1',[sessionId])).rows[0];
  ensure(access,'GOOGLE_AUTH_REQUIRED','請先授權匯出試算表',403);
  const tokens=decrypt<Credentials>(access.encrypted_tokens,sessionId);
  const output=provider.output;
  ensure(output,'GOOGLE_OUTPUT_UNAVAILABLE','匯出服務無法使用',503);
  const context=await transaction(pool,async c=>{
   await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
   const doc=(await c.query('SELECT DISTINCT d.id,d.format,d.source,d.original,d.name,s.status,s.version FROM documents d JOIN sessions s ON d.session_id=s.id WHERE s.id=$1 AND EXISTS (SELECT 1 FROM question_groups g WHERE g.document_id=d.id)',[sessionId])).rows[0];
   ensure(doc?.format==='google','GOOGLE_DOCUMENT_REQUIRED','請先匯入 Google 試算表');
   const finals=(await c.query('SELECT f.question_id,f.answer,f.source,q.prompt,q.locator FROM final_answers f JOIN questions q ON q.id=f.question_id WHERE f.session_id=$1 ORDER BY f.question_id',[sessionId])).rows;
   const snapshot=JSON.parse(doc.original.toString());
   return {doc,snapshot,targets:answerCells(snapshot,finals,doc.source)};
  });
  const {doc,snapshot,targets}=context;
  const sourceId=doc.source.spreadsheetId;
  // Serialize only external exports for this session. Persist each external boundary before making its call.
  const client=await pool.connect();
  const lockKey='google-export:'+sessionId;
  let acquired=false;
  try{
   const lock=await client.query('SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS acquired',[lockKey]);
   ensure(lock.rows[0].acquired,'EXPORT_IN_PROGRESS','此教室正在匯出，請稍後查詢');
   acquired=true;
   const format=input.mode==='copy'?'google-copy':'google-overwrite';
   let job=(await client.query('SELECT * FROM export_jobs WHERE session_id=$1 AND request_id=$2',[sessionId,input.requestId])).rows[0];
   ensure(!job||job.format===format,'REQUEST_CONFLICT','匯出識別碼已使用');
   if(input.mode==='overwrite'){
    ensure(input.previewId,'PREVIEW_REQUIRED','請先預覽並確認變更位置');
    job=(await client.query('SELECT * FROM export_jobs WHERE session_id=$1 AND id=$2 AND format=$3',[sessionId,input.previewId,format])).rows[0];
    ensure(job,'PREVIEW_REQUIRED','找不到這次預覽');
    if(job.status!=='COMPLETE')ensure(job.context?.contentVersion===contentVersion,'PREVIEW_REQUIRED','匯出內容已更新，請重新預覽題目與答案位置');
   }
   if(job?.status==='COMPLETE'){res.json({id:job.id,spreadsheetId:job.external_id});return;}
   ensure(!job||job.result_version===doc.version,'EXPORT_VERSION_CHANGED','活動結果已變更，請重新預覽');
   if(!job&&input.mode==='copy'){
    job=(await client.query("SELECT * FROM export_jobs WHERE session_id=$1 AND result_version=$2 AND format=$3 AND context->>'contentVersion'=$4 ORDER BY created_at LIMIT 1",[sessionId,doc.version,format,String(contentVersion)])).rows[0];
   }
   if(!job){
    job=(await client.query("INSERT INTO export_jobs(id,session_id,request_id,result_version,format,status,context) VALUES($1,$2,$3,$4,$5,'READY',$6) RETURNING *",[randomUUID(),sessionId,input.requestId,doc.version,format,{contentVersion}])).rows[0];
   }
   const save=async(status:string,id:string|null)=>client.query('UPDATE export_jobs SET status=$2,external_id=$3 WHERE id=$1',[job.id,status,id]);
   if(input.mode==='copy'){
    let file=job.external_id as string|null;
    if(!file && job.status==='CREATING')file=await output.find(tokens,job.id);
    if(!file){
     ensure(job.status==='READY','GOOGLE_COPY_UNKNOWN','副本建立結果待核對，請稍後再查詢');
     await save('CREATING',null);
     try{file=await output.create(tokens,job.id,(doc.status==='COMPLETED'?'完成版':'部分結果')+' · '+doc.name);}
     catch(error){
      const status=(error as {response?:{status:number}}).response?.status;
      if(status && [400,401,403,429].includes(status))await save('READY',null);
      throw new HttpError(502,'GOOGLE_COPY_FAILED','請確認 Google 寫入授權後查詢副本');
     }
    }
    if(job.status!=='COMPLETE'){
     await save('POPULATING',file);
     const current=(await provider.sheet(tokens,file)).snapshot;
     if(!current.developerMetadata?.some((m:any)=>m.metadataKey==='guidedNotesExport'&&m.metadataValue===job.id)){
      ensure(current.sheets?.length===1,'GOOGLE_COPY_CHANGED','副本已變更，請核對');
      await output.update(tokens,file,copyRequests(snapshot,targets,current.sheets[0].properties.sheetId,job.id));
     }
     await save('COMPLETE',file);
    }
    res.json({id:job.id,spreadsheetId:file});return;
   }
   const read=async()=>(await provider.sheet(tokens,sourceId,doc.source.ranges)).snapshot;
   const current=await read();
   if(input.mode==='preview'){
    requireUnchangedSource(snapshot,current);
    res.json({previewId:job.id,spreadsheetId:sourceId,targets:targets.map(t=>t.target)});return;
   }
   if(job.status!=='VERIFY'){
    requireUnchangedSource(snapshot,current);
    await save('VERIFY',sourceId);
    try{if(targets.length)await output.update(tokens,sourceId,answerRequests(targets));}
    catch{throw new HttpError(502,'GOOGLE_VERIFY_REQUIRED','寫入結果待核對，請重新查詢');}
   }
   ensure(matchesWritten(await read(),targets),'GOOGLE_VERIFY_REQUIRED','未能驗證原檔，請人工核對；系統已停止寫入');
   await save('COMPLETE',sourceId);res.json({id:job.id,spreadsheetId:sourceId});
  }finally{
   try{if(acquired)await client.query('SELECT pg_advisory_unlock(hashtextextended($1,0))',[lockKey]);}
   finally{client.release();}
  }
 });
 return router;
}
