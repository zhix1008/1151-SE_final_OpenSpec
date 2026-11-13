import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createPool} from '../apps/server/src/db.ts';
import {decrypt} from '../apps/server/src/google/crypto.ts';
import {googleProvider as google} from '../apps/server/src/google/provider.ts';
import {answerCells,copyRequests,matchesWritten,requireUnchangedSource} from '../apps/server/src/google/output.ts';

// Operator drill: use a real, explicitly selected test classroom. All Google
// writes target the app-owned copy, never the supplied source spreadsheet.
const [sessionId,sourceId]=process.argv.slice(2);
if(!sessionId||!sourceId)throw Error('請指定測試教室 ID 與原試算表 ID');
const pool=createPool();
let phase='確認教室';
try{
 const row=(await pool.query(`SELECT d.id,d.original,d.source,c.encrypted_tokens
   FROM documents d JOIN google_connections c USING(session_id)
   WHERE d.session_id=$1 AND d.format='google' AND d.source->>'spreadsheetId'=$2
   AND EXISTS (SELECT 1 FROM question_groups g WHERE g.document_id=d.id)`,[sessionId,sourceId])).rows[0];
 assert(row,'找不到同時具備授權及指定原稿的教室');
 const snapshot=JSON.parse(row.original.toString());
 const creds=decrypt(row.encrypted_tokens,sessionId);
 const read=async(id,ranges)=>(await google.sheet(creds,id,ranges)).snapshot;
 phase='檢查匯入的原稿';
 requireUnchangedSource(snapshot,await read(sourceId,row.source.ranges));
 const questions=(await pool.query('SELECT q.id,q.locator FROM questions q JOIN question_groups g ON g.id=q.group_id WHERE g.document_id=$1 ORDER BY g.ordinal,q.ordinal',[row.id])).rows;
 assert(questions.length,'原稿沒有題目');
 const answers=questions.map((q,i)=>({question_id:q.id,locator:q.locator,answer:'驗收答案 '+(i+1),source:'teacher_no_winner'}));
 const targets=answerCells(snapshot,answers);
 const key=createHash('sha256').update('guided-notes-live-drill:'+sessionId+':'+row.id).digest('hex').slice(0,32);
 phase='Google Drive 查詢驗收副本';
 let copy=await google.output.find(creds,key);
 if(!copy){
  phase='Google Drive 建立驗收副本';
  copy=await google.output.create(creds,key,'驗收副本（測試答案） · '+snapshot.properties.title);
 }
 assert(copy!==sourceId,'驗收副本必須與原稿不同');
 console.log('副本 ID',copy);
 phase='Google Sheets 寫入副本';
 const blank=await read(copy);
 if(!blank.developerMetadata?.some(m=>m.metadataKey==='guidedNotesExport'&&m.metadataValue===key)){
  assert.equal(blank.sheets.length,1);
  await google.output.update(creds,copy,copyRequests(snapshot,targets,blank.sheets[0].properties.sheetId,key));
 }
 phase='逐格讀回';
 const fresh=await read(copy,row.source.ranges);
 const rebound=targets.map(t=>{
  const name=snapshot.sheets.find(s=>s.properties.sheetId===t.start.sheetId).properties.title;
  const sheetId=fresh.sheets.find(s=>s.properties.title===name).properties.sheetId;
  return {...t,start:{...t.start,sheetId}};
 });
 assert(matchesWritten(fresh,rebound),'答案、粗體、高亮或註記不一致');
 assert.equal(await google.output.find(creds,key),copy);
 console.log('副本已重新讀取：',rebound.length,'格答案及來源格式正確；重查為同一文件');
 phase='驗證已有外部變更的範圍';
 const first=rebound[0],marker='衝突驗收 '+key;
 const writeNote=note=>google.output.update(creds,copy,[{updateCells:{start:first.start,rows:[{values:[{note}]}],fields:'note'}}]);
 await writeNote(marker);
 try{
  const changed=await read(copy,row.source.ranges);
  assert.throws(()=>requireUnchangedSource(fresh,changed),{code:'GOOGLE_SOURCE_CHANGED'});
  console.log('實際外部變更已觸發 GOOGLE_SOURCE_CHANGED');
 }finally{
  const tab=fresh.sheets.find(s=>s.properties.sheetId===first.start.sheetId);
  const letter=first.target.slice(first.target.lastIndexOf('!')+1);
  const one=await read(copy,["'"+tab.properties.title.replaceAll("'","''")+"'!"+letter]);
  const cell=one.sheets[0].data[0].rowData?.[0]?.values?.[0];
  if(cell?.note===marker)await writeNote(first.cell.note);
 }
 requireUnchangedSource(fresh,await read(copy,row.source.ranges));
 requireUnchangedSource(snapshot,await read(sourceId,row.source.ranges));
 console.log('驗收副本註記已復原；原稿範圍與匯入快照一致');
}catch(error){
 const remote=error.response?.data?.error;
 console.error(phase,remote?.status??error.code??'FAILED',remote?.details?.map(d=>d.reason).filter(Boolean)??[],remote?.message??error.message);
 process.exitCode=1;
}finally{await pool.end();}
