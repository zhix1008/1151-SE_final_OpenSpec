import { Router } from 'express';
import { z } from 'zod';
import { ensure } from '../errors.js';
import { transaction,type Identity } from '../auth.js';
import { candidate } from './judging.js';
import type { ClassroomEngine,Receipt } from './engine.js';
import {leaderboard} from './leaderboard.js';

export function classroomRouter(engine:ClassroomEngine){
 const router=Router(),pool=engine.pool;
 router.post('/sessions/:sessionId/commands',async(req,res)=>{
  if(res.destroyed)return;
  res.locals.executingCommand=true;
  try{
  const sessionId=z.uuid().parse(req.params.sessionId);
  res.json(await engine.execute(sessionId,res.locals.identity,req.body,res.locals.receipt as Receipt));
  }finally{res.locals.releaseCommand?.();}
 });
 router.get('/requests/:requestId',async(req,res)=>{
  const who=res.locals.identity as Identity,requestId=z.uuid().parse(req.params.requestId);
  const row=(await pool.query('SELECT response FROM command_receipts WHERE actor_id=$1 AND request_id=$2',[who.id,requestId])).rows[0];
  res.json(row?{found:true,result:row.response}:{found:false});
 });
 router.get('/sessions/:sessionId/state',async(req,res)=>{
  const who=res.locals.identity as Identity,sessionId=z.uuid().parse(req.params.sessionId);
  ensure(who.session_id===sessionId,'FORBIDDEN','沒有此教室權限',403);
  const result=await transaction(pool,async c=>{
   await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
   const session=(await c.query('SELECT * FROM sessions WHERE id=$1',[sessionId])).rows[0];
   ensure(session,'NOT_FOUND','教室已刪除',404);
   const audience=who.role==='student'?'team:'+who.team_id:who.role;
   const version=(await c.query('SELECT COALESCE(max(view_version),0) AS version FROM outbox WHERE session_id=$1 AND audience=$2',[sessionId,audience])).rows[0].version;
   const rounds=(await c.query('SELECT r.*,g.ordinal,g.ordinal::text AS label FROM rounds r JOIN question_groups g ON g.id=r.group_id WHERE r.session_id=$1 ORDER BY g.ordinal,r.attempt',[sessionId])).rows;
   const round=rounds.find(r=>['OPEN','REVIEWING','INTERRUPTED'].includes(r.status))??rounds.find(r=>r.status==='PREPARED')??rounds.filter(r=>r.status==='FINALIZED').at(-1);
   const common:any={sessionId,title:session.title,status:session.status,role:who.role,viewVersion:Number(version),serverTime:engine.stamp().time,round:null};
   const groups=(await c.query('SELECT g.id,count(q.id)::int AS count FROM question_groups g JOIN questions q ON q.group_id=g.id WHERE g.session_id=$1 GROUP BY g.id,g.ordinal ORDER BY g.ordinal',[sessionId])).rows;
   const currentIndex=groups.findIndex(g=>g.id===round?.group_id),before=groups.slice(0,Math.max(0,currentIndex)).reduce((n,g)=>n+g.count,0);
   common.progress={currentGroup:currentIndex+1,totalGroups:groups.length,totalQuestions:groups.reduce((n,g)=>n+g.count,0),questionStart:currentIndex<0?0:before+1,questionEnd:currentIndex<0?0:before+groups[currentIndex].count,completedGroups:new Set(rounds.filter(r=>r.status==='FINALIZED').map(r=>r.group_id)).size};
   if (who.role !== 'projector' || session.status === 'COMPLETED') {
    const lastFinalized=rounds.filter(r=>r.status==='FINALIZED').at(-1);
    common.leaderboard = await leaderboard(c,sessionId,lastFinalized?.id??null);
   }
   if(who.role==='student'){
    const team=(await c.query('SELECT t.id,t.name FROM credentials c JOIN teams t ON t.id=c.team_id WHERE c.id=$1 AND c.revoked_at IS NULL AND t.retired_at IS NULL',[who.id])).rows[0];
    ensure(team&&team.id===who.team_id,'TEAM_CHANGED','組別已變更，請重新取得教室身分',409);
    common.teamName=team.name;
    common.teamId=team.id;
   }
   if(round){
    const includePrompt=who.role==='teacher'||(who.role==='student'&&round.opened_at!==null);
    const fields=includePrompt?'id,ordinal::text AS label,prompt':'id,ordinal::text AS label';
    const questions=(await c.query(`SELECT ${fields} FROM questions WHERE group_id=$1 ORDER BY ordinal`,[round.group_id])).rows;
    common.round={id:round.id,label:round.label,status:round.status,questions,openedAt:round.opened_at===null?null:Number(round.opened_at)};
    if(who.role==='student'){
     common.round.cooldown=round.cooldowns[who.team_id!]??null;
     common.round.eligibleAt=common.round.cooldown?.eligibleAt??Number(round.opened_at);
     const own=(await c.query('SELECT id,received_at FROM submissions WHERE round_id=$1 AND team_id=$2',[round.id,who.team_id])).rows[0];
     common.submission=own?{id:own.id,receivedAt:Number(own.received_at),answers:(await c.query('SELECT question_id,raw_answer FROM submission_answers WHERE submission_id=$1',[own.id])).rows}:null;
    }else if(who.role==='projector'){
     common.teams=(await c.query('SELECT t.id,t.name,s.id IS NOT NULL AS submitted,s.received_at-$2::bigint AS offset_ms FROM teams t LEFT JOIN submissions s ON s.team_id=t.id AND s.round_id=$3 WHERE t.session_id=$1 AND (t.retired_at IS NULL OR s.id IS NOT NULL) ORDER BY t.name',[sessionId,round.opened_at,round.id])).rows;
    }else{
     common.submissions=await engine.submissions(c,round.id);common.candidate=candidate(common.submissions);
     common.supplements=(await c.query('SELECT question_id,answer FROM teacher_answers WHERE round_id=$1',[round.id])).rows;
    }
   }
   const resultPrompt=who.role==='projector'?'':',q.prompt';
   common.results=(await c.query(`SELECT r.id AS round_id,g.ordinal::text AS label,f.question_id,q.ordinal::text AS question_label${resultPrompt},f.answer,f.source,t.name AS winning_team FROM final_answers f JOIN rounds r ON r.id=f.round_id JOIN question_groups g ON g.id=r.group_id JOIN questions q ON q.id=f.question_id JOIN round_results rr ON rr.round_id=r.id LEFT JOIN submissions s ON s.id=rr.winner_submission_id LEFT JOIN teams t ON t.id=s.team_id WHERE f.session_id=$1 ORDER BY g.ordinal,q.ordinal`,[sessionId])).rows;
   if(who.role==='teacher'){
    common.canReturnToPreparation=session.status==='ACTIVE'&&rounds.length>0&&rounds.every(r=>r.status==='PREPARED'&&r.opened_at===null);
    common.documentFormat=(await c.query('SELECT d.format FROM question_groups g JOIN documents d ON d.id=g.document_id WHERE g.session_id=$1 LIMIT 1',[sessionId])).rows[0]?.format;
    common.version=session.version;common.rounds=rounds;common.cooldownSeconds=session.cooldown_seconds;common.cooldownMaxSeconds=session.cooldown_max_seconds;
    common.teams=(await c.query('SELECT id,name FROM teams WHERE session_id=$1 AND retired_at IS NULL ORDER BY name',[sessionId])).rows;
    if(round)common.round.cooldowns=Object.entries(round.cooldowns).map(([teamId,value])=>({teamId,...value as object,teamName:common.teams.find((t:any)=>t.id===teamId)?.name??'已刪除組別'}));
    common.keys=(await c.query('SELECT k.* FROM answer_keys k JOIN questions q ON q.id=k.question_id WHERE q.session_id=$1',[sessionId])).rows;
    common.audit=(await c.query('SELECT * FROM adjudication_events WHERE session_id=$1 ORDER BY created_at',[sessionId])).rows;
   }
   return common;
  });res.set('Cache-Control','no-store');res.json(result);
 });return router;
}
