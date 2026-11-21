import type pg from 'pg';

export async function leaderboard(db:pg.PoolClient,sessionId:string,lastFinalizedId:string|null){
 const {rows}=await db.query(`WITH round_scores AS (
   SELECT s.team_id,s.round_id,s.rank AS arrival,rr.correct_count AS best,
          count(*) FILTER (WHERE a.final_verdict='CORRECT' AND NOT s.disqualified)::int AS correct
   FROM submissions s JOIN rounds r ON r.id=s.round_id
   JOIN round_results rr ON rr.round_id=r.id
   JOIN submission_answers a ON a.submission_id=s.id
   WHERE s.session_id=$1 AND r.status='FINALIZED'
   GROUP BY s.id,rr.correct_count
 ), bonuses AS (
   SELECT *,CASE WHEN correct>0 AND correct=best THEN
     CASE row_number() OVER (PARTITION BY round_id,correct ORDER BY arrival)
       WHEN 1 THEN 2 WHEN 2 THEN 1 ELSE 0 END
     ELSE 0 END AS bonus
   FROM round_scores
 ), totals AS (
   SELECT t.id,t.name,t.retired_at IS NOT NULL AS retired,
          coalesce(sum(b.correct),0)::int AS correct_count,
          coalesce(sum(b.correct+b.bonus),0)::int AS points,
          coalesce(max(b.correct) FILTER (WHERE b.round_id=$2),0) AS last_correct,
          coalesce(max(b.bonus) FILTER (WHERE b.round_id=$2),0) AS last_bonus
   FROM teams t LEFT JOIN bonuses b ON b.team_id=t.id
   WHERE t.session_id=$1 AND (t.retired_at IS NULL OR b.team_id IS NOT NULL)
   GROUP BY t.id
 ) SELECT id AS "teamId",name AS "teamName",retired,correct_count AS "correctCount",points,
          last_correct AS "lastCorrect",last_bonus AS "lastBonus",
          rank() OVER (ORDER BY points DESC)::int AS rank
   FROM totals ORDER BY points DESC,name,id`,[sessionId,lastFinalizedId]);
 return rows;
}
