import { Router } from 'express';
import type pg from 'pg';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { teacher,transaction,hash } from '../auth.js';
import { ensure } from '../errors.js';
import { csv,renderNotes } from './render.js';

// Both CSVs use the classroom numbering and the roster of the relevant submission.
const questionNumber = "concat('題組 ', g.ordinal, ' · 小題 ', q.ordinal)";
const memberNames = "array_to_string(COALESCE(s.member_names, team_member_names(s.team_id)), '、')";

export function exportRouter(pool:pg.Pool){
 const router=Router();
 router.post('/sessions/:sessionId/exports',async(req,res)=>{
  const sessionId=z.uuid().parse(req.params.sessionId);teacher(res,sessionId);
  const {requestId,format}=z.object({requestId:z.uuid(),format:z.enum(['notes','submissions','final-answers'])}).parse(req.body);
  const payload=hash(format);
  const result=await transaction(pool,async c=>{
   // 匯出使用一致快照；不鎖住正在搶答的活動列。
   await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
   await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[sessionId+requestId]);
   const old=(await c.query('SELECT * FROM export_jobs WHERE session_id=$1 AND request_id=$2',[sessionId,requestId])).rows[0];
   if(old){ensure(old.payload_hash===payload,'REQUEST_CONFLICT','此匯出識別碼已用於其他內容');return {id:old.id};}
   const session=(await c.query('SELECT * FROM sessions WHERE id=$1',[sessionId])).rows[0];
   const partial=session.status!=='COMPLETED';let output:Buffer,extension='csv',contentType='text/csv; charset=utf-8';
   if(format==='notes'){
    const doc=(await c.query('SELECT d.* FROM documents d JOIN question_groups g ON g.document_id=d.id WHERE d.session_id=$1 LIMIT 1',[sessionId])).rows[0];
    ensure(doc,'NO_DOCUMENT','尚未匯入學習單');ensure(doc.format!=='google','GOOGLE_EXPORT_REQUIRED','Google 原稿請使用 Google 匯出');
    const finals=(await c.query(`SELECT f.*,q.prompt,q.locator FROM final_answers f JOIN questions q ON q.id=f.question_id
     JOIN question_groups g ON g.id=f.group_id WHERE f.session_id=$1 ORDER BY g.ordinal,q.ordinal`,[sessionId])).rows;
    ({output,extension,contentType}=await renderNotes(doc,finals,partial));
   }else if(format==='submissions'){
    const rows=(await c.query(`SELECT a.question_id AS "Question_ID", s.rank AS "Rank", s.team_id AS "Team_ID",
      ${questionNumber} AS "Question_Number", t.name AS "Team_Name", ${memberNames} AS "Team_Members",
      a.raw_answer AS "Submitted_Answer", s.received_at-r.opened_at AS "Submit_Time_Offset",
      COALESCE(rr.winner_submission_id=s.id,false) AS "Is_Selected", s.group_id AS "Group_ID",
      r.id AS "Round_ID", r.status AS "Round_Status",
      CASE WHEN a.final_verdict='PENDING' THEN NULL ELSE a.final_verdict='CORRECT' END AS "Is_Correct",
      f.answer AS "Final_Answer", f.source AS "Answer_Source", a.review_source AS "Review_Source", s.disqualified AS "Disqualified"
     FROM submissions s JOIN teams t ON t.id=s.team_id JOIN rounds r ON r.id=s.round_id
     JOIN submission_answers a ON a.submission_id=s.id JOIN questions q ON q.id=a.question_id
     JOIN question_groups g ON g.id=s.group_id LEFT JOIN round_results rr ON rr.round_id=r.id
     LEFT JOIN final_answers f ON f.round_id=r.id AND f.question_id=q.id
     WHERE s.session_id=$1 ORDER BY g.ordinal,r.attempt,s.rank,q.ordinal`,[sessionId])).rows;
    output=csv(['Question_ID','Rank','Team_ID','Question_Number','Team_Name','Team_Members','Submitted_Answer','Submit_Time_Offset','Is_Selected','Group_ID','Round_ID','Round_Status','Is_Correct','Final_Answer','Answer_Source','Review_Source','Disqualified'],rows);
   }else{
    const rows=(await c.query(`SELECT f.round_id AS "Round_ID", f.group_id AS "Group_ID", f.question_id AS "Question_ID",
      s.team_id AS "Winning_Team_ID", ${questionNumber} AS "Question_Number",
      t.name AS "Winning_Team_Name", ${memberNames} AS "Winning_Team_Members",
      f.answer AS "Final_Answer", f.source AS "Answer_Source"
     FROM final_answers f JOIN questions q ON q.id=f.question_id JOIN question_groups g ON g.id=f.group_id
     JOIN round_results rr ON rr.round_id=f.round_id LEFT JOIN submissions s ON s.id=rr.winner_submission_id
     LEFT JOIN teams t ON t.id=s.team_id WHERE f.session_id=$1 ORDER BY g.ordinal,q.ordinal`,[sessionId])).rows;
    output=csv(['Round_ID','Group_ID','Question_ID','Winning_Team_ID','Question_Number','Winning_Team_Name','Winning_Team_Members','Final_Answer','Answer_Source'],rows);
   }
   const id=randomUUID(),filename=(partial?'partial-':'')+format+'.'+extension;
   await c.query("INSERT INTO export_jobs(id,session_id,request_id,result_version,format,status,output,payload_hash,filename,content_type) VALUES($1,$2,$3,$4,$5,'COMPLETE',$6,$7,$8,$9)",[id,sessionId,requestId,session.version,format,output,payload,filename,contentType]);
   return {id};
  });res.status(201).json(result);
 });
 router.get('/exports/:id',async(req,res)=>{
  const id=z.uuid().parse(req.params.id),job=(await pool.query('SELECT * FROM export_jobs WHERE id=$1',[id])).rows[0];
  ensure(job,'NOT_FOUND','匯出不存在',404);teacher(res,job.session_id);
  ensure(job.status==='COMPLETE'&&job.output,'EXPORT_NOT_READY','匯出尚未完成');
  res.set('Content-Type',job.content_type);res.set('Content-Disposition','attachment; filename="'+job.filename+'"');res.set('Cache-Control','no-store');res.send(job.output);
 });return router;
}
