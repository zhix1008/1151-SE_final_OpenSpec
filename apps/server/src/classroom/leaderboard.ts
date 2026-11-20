import type pg from 'pg';

export async function leaderboard(db:pg.PoolClient,sessionId:string){
 const {rows}=await db.query(`WITH scores AS (
  SELECT s.team_id,count(a.question_id) FILTER (WHERE a.final_verdict='CORRECT' AND NOT s.disqualified)::int AS correct_count
  FROM submissions s JOIN rounds r ON r.id=s.round_id
  JOIN round_results rr ON rr.round_id=r.id
  JOIN submission_answers a ON a.submission_id=s.id
  WHERE s.session_id=$1 AND r.status='FINALIZED' GROUP BY s.team_id
 ), teams_scored AS (
  SELECT t.id,t.name,t.retired_at IS NOT NULL AS retired,COALESCE(s.correct_count,0) AS correct_count
  FROM teams t LEFT JOIN scores s ON s.team_id=t.id
  WHERE t.session_id=$1 AND (t.retired_at IS NULL OR s.team_id IS NOT NULL)
 ) SELECT id AS "teamId",name AS "teamName",retired,correct_count AS "correctCount",
  rank() OVER(ORDER BY correct_count DESC)::int AS rank
 FROM teams_scored ORDER BY correct_count DESC,name,id`,[sessionId]);
 return rows;
}
