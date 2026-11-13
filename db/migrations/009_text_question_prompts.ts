import type pg from 'pg';
import { textPrompt } from '../../apps/server/src/imports/text-prompt.js';

export async function up(client:pg.PoolClient){
 const documents=await client.query(`SELECT DISTINCT d.id FROM documents d JOIN question_groups g ON g.document_id=d.id
  WHERE d.format IN ('md','txt')`);
 for(const {id} of documents.rows){
  const {rows:[document]}=await client.query('SELECT original FROM documents WHERE id=$1',[id]);
  const source=new TextDecoder().decode(document.original);
  const questions=await client.query(`SELECT q.id,q.prompt,q.locator FROM questions q JOIN question_groups g ON g.id=q.group_id
   WHERE g.document_id=$1 AND q.locator->>'kind'='text'`,[id]);
  for(const q of questions.rows){
   const {start,end}=q.locator;
   // Only replace the original importer's automatic preview. Preserve teacher edits.
   if(q.prompt!==source.slice(Math.max(0,start-50),end+50))continue;
   const prompt=textPrompt(source,start,end);
   if(prompt!==q.prompt)await client.query('UPDATE questions SET prompt=$1 WHERE id=$2',[prompt,q.id]);
  }
 }
}
