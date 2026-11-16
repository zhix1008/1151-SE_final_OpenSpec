import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { transaction,hash } from '../auth.js';
import { ensure } from '../errors.js';
import type { ParsedDocument } from './parse.js';

export async function storeDocument(pool:pg.Pool,sessionId:string,name:string,format:string,original:Buffer,source:unknown,parsed:ParsedDocument) {
 const documentId=randomUUID();
 await transaction(pool,async c=>{
  const state=(await c.query('SELECT status FROM sessions WHERE id=$1 FOR UPDATE',[sessionId])).rows[0];
  ensure(state?.status==='PREPARED','SESSION_FROZEN','活動開始後不能重新匯入');
  await c.query('DELETE FROM answer_keys WHERE question_id IN (SELECT id FROM questions WHERE session_id=$1)',[sessionId]);
  await c.query('DELETE FROM questions WHERE session_id=$1',[sessionId]);
  await c.query('DELETE FROM question_groups WHERE session_id=$1',[sessionId]);
  await c.query('UPDATE documents SET confirmed=false WHERE session_id=$1',[sessionId]);
  await c.query('INSERT INTO documents(id,session_id,name,format,original,source,sha256) VALUES($1,$2,$3,$4,$5,$6,$7)',[documentId,sessionId,name,format,original,source,hash(original.toString('base64'))]);
  const groups=new Map<string,string>(),order=new Map<string,number>();
  for(const q of parsed.questions){
   let group=groups.get(q.groupKey);
   if(!group){group=randomUUID();groups.set(q.groupKey,group);await c.query('INSERT INTO question_groups VALUES($1,$2,$3,$4,$5)',[group,sessionId,documentId,groups.size,String(groups.size)]);}
   const ordinal=(order.get(group)??0)+1;order.set(group,ordinal);
   q.label=String(ordinal);
   await c.query('INSERT INTO questions VALUES($1,$2,$3,$4,$5,$6,$7)',[q.id,sessionId,group,ordinal,q.label,q.prompt,q.locator]);
  }
  await c.query('UPDATE sessions SET version=version+1 WHERE id=$1',[sessionId]);
 });
 return {documentId,...parsed,format,confirmed:false};
}
