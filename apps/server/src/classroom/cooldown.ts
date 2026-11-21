import type pg from 'pg';
export type FinalizedRound={winnerTeamId:string|null;totalQuestions:number;correctByTeam:Record<string,number>};
export type Cooldown={eligibleAt:number;durationMs:number;lookback:number;accuracy:number;correctCount:number;totalQuestions:number};
export function calculateCooldowns(history:FinalizedRound[],base:number,max:number,openedAt:number):Record<string,Cooldown>{
 const recent=history.slice(0,5),totalQuestions=recent.reduce((n,r)=>n+r.totalQuestions,0);
 const cooldowns:Record<string,Cooldown>={};
 if(!totalQuestions)return cooldowns;
 for(const [index,round] of recent.slice(0,2).entries()){
  const team=round.winnerTeamId;if(!team)continue;
  const correctCount=recent.reduce((n,r)=>n+(r.correctByTeam[team]??0),0),accuracy=Math.min(1,correctCount/totalQuestions);
  const durationMs=Math.round((base+(max-base)*accuracy**2)*(index===0?1:0.6)*1000);
  if(!cooldowns[team]||durationMs>cooldowns[team].durationMs)cooldowns[team]={eligibleAt:openedAt+durationMs,durationMs,lookback:index+1,accuracy,correctCount,totalQuestions};
 }
 return cooldowns;
}
export async function createCooldowns(db:pg.PoolClient,sessionId:string,ordinal:number,base:number,max:number,openedAt:number){
 const {rows}=await db.query(`SELECT r.id,s.team_id AS winner,
  (SELECT count(*)::int FROM questions q WHERE q.group_id=r.group_id) AS total
  FROM rounds r JOIN question_groups g ON g.id=r.group_id JOIN round_results rr ON rr.round_id=r.id
  LEFT JOIN submissions s ON s.id=rr.winner_submission_id
  WHERE r.session_id=$1 AND r.status='FINALIZED' AND g.ordinal<$2 ORDER BY g.ordinal DESC LIMIT 5`,[sessionId,ordinal]);
 if(!rows.length)return {};
 const scores=(await db.query(`SELECT s.round_id,s.team_id,count(*)::int AS correct FROM submissions s
  JOIN submission_answers a ON a.submission_id=s.id WHERE s.round_id=ANY($1::uuid[])
  AND NOT s.disqualified AND a.final_verdict='CORRECT' GROUP BY s.round_id,s.team_id`,[rows.map(r=>r.id)])).rows;
 return calculateCooldowns(rows.map(r=>({winnerTeamId:r.winner,totalQuestions:r.total,
  correctByTeam:Object.fromEntries(scores.filter(s=>s.round_id===r.id).map(s=>[s.team_id,s.correct]))})),base,max,openedAt);
}
