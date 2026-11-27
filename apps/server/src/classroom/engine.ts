import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import type pg from 'pg';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import { ensure,HttpError } from '../errors.js';
import { hash,transaction,type Identity } from '../auth.js';
import { publishState } from './realtime.js';
import { candidate,normalized,validAnswer,verdict } from './judging.js';
import {createCooldowns} from './cooldown.js';

const commandSchema=z.object({requestId:z.uuid(),expectedVersion:z.number().int().nonnegative().optional(),expectedTeamId:z.uuid().optional(),action:z.enum(['open','close','submit','verdict','qualification','supplement','finalize','recover']),roundId:z.uuid(),leaveBlank:z.boolean().optional(),answers:z.record(z.string(),z.string()).optional(),submissionId:z.uuid().optional(),questionId:z.uuid().optional(),verdict:z.enum(['CORRECT','INCORRECT']).optional(),disqualified:z.boolean().optional(),reason:z.string().trim().min(1).max(500).optional(),recovery:z.enum(['review','restart']).optional()});
type Command=z.infer<typeof commandSchema>;
const canonical=(v:any):string=>v&&typeof v==='object'?Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v);
export interface Receipt {time:number;sequence:bigint;}
export class ClassroomEngine {
 private sequence=0n;private epoch=Date.now();private monotonic=performance.now();
 private queues=new Map<string,Promise<void>>();private initialized=false;
 readonly ready:Promise<void>;
 constructor(readonly pool:pg.Pool){this.ready=this.initialize();}
 private async initialize(){
  const row=(await this.pool.query('SELECT * FROM receipt_clock WHERE id=1')).rows[0];
  this.sequence=BigInt(row.sequence);this.epoch=Math.max(Date.now(),Number(row.received_at));this.monotonic=performance.now();this.initialized=true;
 }
 stamp():Receipt{return {time:this.epoch+Math.floor(performance.now()-this.monotonic),sequence:++this.sequence};}
 middleware:RequestHandler=(req,res,next)=>{
  if(!/^\/api\/sessions\/[a-f0-9-]+\/commands$/.test(req.path)||req.method!=='POST'){next();return;}
  if(!this.initialized){res.status(503).json({code:'STARTING',message:'教室服務啟動中'});return;}
  const receipt=this.stamp(),sessionId=req.path.split('/')[3];
  // 完整 body 抵達後、身分資料庫查詢前，依活動排入同一佇列。
  const previous=this.queues.get(sessionId)??Promise.resolve();
  const current=previous.then(()=>new Promise<void>(resolve=>{
   if(res.destroyed){resolve();return;}
   res.locals.receipt=receipt;res.locals.releaseCommand=resolve;
   res.once('finish',resolve);res.once('close',()=>{if(!res.locals.executingCommand)resolve();});next();
  }));
  this.queues.set(sessionId,current);void current.finally(()=>{if(this.queues.get(sessionId)===current)this.queues.delete(sessionId);});
 };
 async execute(sessionId:string,who:Identity,input:unknown,receipt:Receipt){
  const {expectedTeamId,...command}=commandSchema.parse(input),payload=hash(canonical(command));
  ensure(who.session_id===sessionId,'FORBIDDEN','沒有此活動權限',403);
  ensure(command.action==='submit'?who.role==='student':who.role==='teacher','FORBIDDEN','角色無法執行此操作',403);
  return transaction(this.pool,async c=>{
   const session=(await c.query('SELECT * FROM sessions WHERE id=$1 FOR UPDATE',[sessionId])).rows[0];
   ensure(session,'NOT_FOUND','教室已刪除',404);
   const existing=(await c.query('SELECT * FROM command_receipts WHERE actor_id=$1 AND request_id=$2',[who.id,command.requestId])).rows[0];
   if(existing){ensure(existing.payload_hash===payload,'REQUEST_CONFLICT','識別碼已用於其他內容');return existing.response;}
   if(command.action==='submit'){
    const credential=(await c.query('SELECT team_id FROM credentials WHERE id=$1 AND revoked_at IS NULL AND expires_at>now()',[who.id])).rows[0];
    ensure(credential&&credential.team_id===who.team_id&&(!expectedTeamId||credential.team_id===expectedTeamId),'TEAM_CHANGED','組別已變更，請依新組別重新作答',409);
   }
   const round=(await c.query('SELECT r.*,g.ordinal FROM rounds r JOIN question_groups g ON g.id=r.group_id WHERE r.id=$1 AND r.session_id=$2 FOR UPDATE OF r',[command.roundId,sessionId])).rows[0];
   ensure(round,'NOT_FOUND','找不到回合',404);
   if(command.action!=='submit')ensure(command.expectedVersion===session.version,'VERSION_CONFLICT','教室狀態已更新，請重新取得狀態');
   let result:unknown;
   if(command.action==='submit')result=await this.submit(c,who,round,command,receipt);
   else{
    ensure(!['FINALIZED','VOID'].includes(round.status),'ROUND_FROZEN','已定案或作廢回合不能修改');
    if(command.action==='open'){
     ensure(session.status==='ACTIVE'&&round.status==='PREPARED','ROUND_NOT_PREPARED','此回合不能開啟');
     const unfinished=await c.query("SELECT 1 FROM rounds r JOIN question_groups g ON g.id=r.group_id WHERE r.session_id=$1 AND r.status NOT IN ('FINALIZED','VOID') AND (g.ordinal<$2 OR r.status IN ('OPEN','REVIEWING','INTERRUPTED'))",[sessionId,round.ordinal]);
     ensure(!unfinished.rowCount,'REVIEW_INCOMPLETE','請先完成前一回合審核');
     const cooldowns=await createCooldowns(c,sessionId,round.ordinal,session.cooldown_seconds,session.cooldown_max_seconds,receipt.time);
     await c.query("UPDATE rounds SET status='OPEN',opened_at=$2,cooldowns=$3::jsonb,version=version+1 WHERE id=$1",[round.id,receipt.time,JSON.stringify(cooldowns)]);
    }else if(command.action==='close'){
     ensure(round.status==='OPEN','ROUND_NOT_OPEN','目前未開放搶答');await c.query("UPDATE rounds SET status='REVIEWING',closed_at=$2,version=version+1 WHERE id=$1",[round.id,receipt.time]);
    }else if(command.action==='recover'){
     ensure(round.status==='INTERRUPTED'&&command.recovery,'NOT_INTERRUPTED','此回合不需恢復');
     if(command.recovery==='review')await c.query("UPDATE rounds SET status='REVIEWING',closed_at=$2,version=version+1 WHERE id=$1",[round.id,receipt.time]);
     else{
      await c.query("UPDATE rounds SET status='VOID',version=version+1 WHERE id=$1",[round.id]);
      await c.query('INSERT INTO rounds(id,session_id,group_id,attempt) VALUES($1,$2,$3,$4)',[randomUUID(),sessionId,round.group_id,round.attempt+1]);
     }
    }else{
     ensure(round.status==='REVIEWING','NOT_REVIEWING','請先關題再審核');
     await this.review(c,who,round,command);
    }
    await c.query('UPDATE sessions SET version=version+1 WHERE id=$1',[sessionId]);
    result={accepted:true,version:session.version+1};
   }
   await c.query('UPDATE receipt_clock SET sequence=GREATEST(sequence,$1),received_at=GREATEST(received_at,$2) WHERE id=1',[receipt.sequence.toString(),receipt.time]);
   await c.query('INSERT INTO command_receipts VALUES($1,$2,$3,$4,$5)',[sessionId,who.id,command.requestId,payload,JSON.stringify(result)]);
   if(!(result as {alreadySubmitted?:boolean}).alreadySubmitted)await this.events(c,sessionId,command.action,who.team_id);
   return result;
  });
 }
 private async submit(c:pg.PoolClient,who:Identity,round:any,cmd:Command,receipt:Receipt){
  const old=(await c.query('SELECT id FROM submissions WHERE round_id=$1 AND team_id=$2',[round.id,who.team_id])).rows[0];
  if(old)return {accepted:true,alreadySubmitted:true,submissionId:old.id};
  ensure(round.status==='OPEN','ROUND_NOT_OPEN','目前未開放搶答');
  const eligibleAt=round.cooldowns[who.team_id!]?.eligibleAt??Number(round.opened_at);
  if(receipt.time<eligibleAt)throw new HttpError(409,'COOLDOWN_ACTIVE','冷卻尚未結束',{eligibleAt});
  const questions=(await c.query('SELECT q.id,k.primary_answer,k.accepted,k.case_sensitive FROM questions q LEFT JOIN answer_keys k ON k.question_id=q.id WHERE q.group_id=$1 ORDER BY q.ordinal',[round.group_id])).rows;
  const answers=cmd.answers??{};
  const invalid=questions.filter(q=>typeof answers[q.id]!=='string'||!validAnswer(answers[q.id],q.primary_answer===null?undefined:q)).map(q=>q.id);
  const extra=Object.keys(answers).filter(id=>!questions.some(q=>q.id===id));
  if(invalid.length||extra.length)throw new HttpError(400,'INVALID_ANSWERS','請填齊全部小題，且不得只填空白或未允許的符號',{questionIds:invalid,extraQuestionIds:extra});
  const submissionId=randomUUID(),rank=Number((await c.query('SELECT count(*) AS n FROM submissions WHERE round_id=$1',[round.id])).rows[0].n)+1;
  await c.query(`INSERT INTO submissions(id,session_id,round_id,group_id,team_id,member_id,request_id,received_at,receipt_sequence,rank,member_names)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,team_member_names($5))`,[submissionId,who.session_id,round.id,round.group_id,who.team_id,who.member_id,cmd.requestId,receipt.time,receipt.sequence.toString(),rank]);
  for(const q of questions){const v=verdict(answers[q.id],q.primary_answer===null?undefined:q);await c.query('INSERT INTO submission_answers VALUES($1,$2,$3,$4,$5,$6,$7,$7,$8)',[submissionId,q.id,round.group_id,who.session_id,answers[q.id],normalized(answers[q.id]),v,v==='PENDING'?'pending':'auto']);}
  return {accepted:true,alreadySubmitted:false,submissionId};
 }
 private async review(c:pg.PoolClient,who:Identity,round:any,cmd:Command){
  if(cmd.action==='verdict'||cmd.action==='qualification'){
   const submission=(await c.query('SELECT * FROM submissions WHERE id=$1 AND round_id=$2',[cmd.submissionId,round.id])).rows[0];ensure(submission,'NOT_FOUND','找不到提交',404);
   let before:unknown,after:unknown;
   if(cmd.action==='verdict'){
    ensure(cmd.questionId&&cmd.verdict,'INVALID_INPUT','請提供題目與判定',400);
    before=(await c.query('SELECT final_verdict FROM submission_answers WHERE submission_id=$1 AND question_id=$2',[cmd.submissionId,cmd.questionId])).rows[0]?.final_verdict;
    ensure(before,'NOT_FOUND','找不到作答格',404);after=cmd.verdict;
    await c.query("UPDATE submission_answers SET final_verdict=$3,review_source='teacher' WHERE submission_id=$1 AND question_id=$2",[cmd.submissionId,cmd.questionId,cmd.verdict]);
   }else{
    ensure(typeof cmd.disqualified==='boolean'&&cmd.reason,'REASON_REQUIRED','取消或恢復資格須填原因',400);
    before=submission.disqualified;after=cmd.disqualified;await c.query('UPDATE submissions SET disqualified=$2 WHERE id=$1',[submission.id,cmd.disqualified]);
   }
   await c.query('INSERT INTO adjudication_events(id,session_id,actor_id,submission_id,question_id,kind,before_value,after_value,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[randomUUID(),who.session_id,who.id,submission.id,cmd.action==='verdict'?cmd.questionId:null,cmd.action,JSON.stringify(before),JSON.stringify(after),cmd.reason??null]);
  }
  if(cmd.action==='supplement'||(cmd.action==='finalize'&&!cmd.leaveBlank)){
   for(const [questionId,value] of Object.entries(cmd.answers??{})){
    ensure(value.length<=2000,'INVALID_ANSWERS','每題補答最多 2000 個字',400);
    ensure((await c.query('SELECT 1 FROM questions WHERE id=$1 AND group_id=$2',[questionId,round.group_id])).rowCount,'INVALID_ANSWERS','題號不屬於本回合',400);
    const old=(await c.query('SELECT answer FROM teacher_answers WHERE round_id=$1 AND question_id=$2',[round.id,questionId])).rows[0]?.answer??null;
    const answer=value.trim()||null;
    if(answer===old)continue;
    if(answer===null)await c.query('DELETE FROM teacher_answers WHERE round_id=$1 AND question_id=$2',[round.id,questionId]);
    else await c.query('INSERT INTO teacher_answers VALUES($1,$2,$3,$4) ON CONFLICT(round_id,question_id) DO UPDATE SET answer=$4',[round.id,questionId,who.session_id,answer]);
    await c.query('INSERT INTO adjudication_events(id,session_id,actor_id,question_id,kind,before_value,after_value) VALUES($1,$2,$3,$4,$5,$6,$7)',[randomUUID(),who.session_id,who.id,questionId,'supplement',JSON.stringify(old),JSON.stringify(answer)]);
   }
  }
  if(cmd.action==='finalize'){
   const submissions=await this.submissions(c,round.id),selected=candidate(submissions);
   ensure(!selected.pending,'REVIEW_INCOMPLETE','尚有作答待老師核對');
   ensure(!cmd.leaveBlank||!selected.winner,'BLANK_NOT_ALLOWED','有組別答對時不可整組留白定案');
   const questions=(await c.query('SELECT q.id,k.primary_answer,t.answer AS supplement FROM questions q LEFT JOIN answer_keys k ON k.question_id=q.id LEFT JOIN teacher_answers t ON t.question_id=q.id AND t.round_id=$2 WHERE q.group_id=$1 ORDER BY q.ordinal',[round.group_id,round.id])).rows;
   for(const q of questions){
    const answer=selected.winner?.answers.find((a:any)=>a.question_id===q.id) as any;
    const student=answer?.final_verdict==='CORRECT';
    const value=cmd.leaveBlank?'':student?answer.normalized_answer:q.supplement??q.primary_answer??'';
    ensure(!selected.winner||(typeof value==='string'&&value.trim()),'FINAL_ANSWER_MISSING','請補齊教師答案再定案');
    await c.query('INSERT INTO final_answers VALUES($1,$2,$3,$4,$5,$6)',[round.id,q.id,round.group_id,who.session_id,value.trim(),!value.trim()?'unanswered':student?'student':selected.winner?'teacher_correction':'teacher_no_winner']);
   }
   await c.query('INSERT INTO round_results(round_id,session_id,winner_submission_id,correct_count) VALUES($1,$2,$3,$4)',[round.id,who.session_id,selected.winner?.id??null,selected.threshold]);
   await c.query("UPDATE rounds SET status='FINALIZED',version=version+1 WHERE id=$1",[round.id]);
   if(!(await c.query("SELECT 1 FROM rounds WHERE session_id=$1 AND status NOT IN ('FINALIZED','VOID')",[who.session_id])).rowCount)await c.query("UPDATE sessions SET status='COMPLETED' WHERE id=$1",[who.session_id]);
  }
 }
 async submissions(c:pg.Pool|pg.PoolClient,roundId:string){
  const rows=(await c.query('SELECT s.*,t.name AS team_name FROM submissions s JOIN teams t ON t.id=s.team_id WHERE round_id=$1 ORDER BY rank',[roundId])).rows;
  const answers=(await c.query('SELECT a.* FROM submission_answers a JOIN submissions s ON s.id=a.submission_id JOIN questions q ON q.id=a.question_id WHERE s.round_id=$1 ORDER BY s.rank,q.ordinal',[roundId])).rows;
  return rows.map(s=>({...s,answers:answers.filter(a=>a.submission_id===s.id)}));
 }
 private async events(c:pg.PoolClient,sessionId:string,action:string,teamId:string|null){
  const audiences=['verdict','qualification','supplement'].includes(action)?['teacher']:action==='submit'?['teacher','projector','team:'+teamId]:['teacher','projector',...(await c.query('SELECT id FROM teams WHERE session_id=$1 AND retired_at IS NULL',[sessionId])).rows.map(t=>'team:'+t.id)];
  await publishState(c,sessionId,audiences);
 }
 async interruptOpenRounds(){
  await transaction(this.pool,async c=>{
   const changed=(await c.query("UPDATE rounds SET status='INTERRUPTED',version=version+1 WHERE status='OPEN' RETURNING session_id")).rows;
   for(const row of changed){await c.query('UPDATE sessions SET version=version+1 WHERE id=$1',[row.session_id]);await this.events(c,row.session_id,'interrupted',null);}
  });
 }
}
