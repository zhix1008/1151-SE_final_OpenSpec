ALTER TABLE submissions ADD CONSTRAINT submission_round_scope UNIQUE(id,round_id,session_id);
ALTER TABLE round_results ADD CONSTRAINT winner_in_same_round FOREIGN KEY(winner_submission_id,round_id,session_id) REFERENCES submissions(id,round_id,session_id);
