CREATE TABLE session_hosts (
 session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
 account_id uuid NOT NULL REFERENCES teacher_accounts(id),
 PRIMARY KEY (account_id,session_id)
);
INSERT INTO session_hosts SELECT DISTINCT session_id,teacher_account_id FROM credentials
 WHERE role='teacher' AND teacher_account_id IS NOT NULL;
-- Rooms created before named teacher accounts belonged to the shared administrator.
INSERT INTO session_hosts SELECT s.id,a.id FROM sessions s CROSS JOIN teacher_accounts a
 WHERE a.is_admin AND EXISTS (SELECT 1 FROM credentials c WHERE c.session_id=s.id AND c.role='teacher' AND c.teacher_account_id IS NULL)
 ON CONFLICT DO NOTHING;

ALTER TABLE access_codes ADD COLUMN redisplayable boolean NOT NULL DEFAULT false;
ALTER TABLE teams ADD COLUMN retired_at timestamptz;
ALTER TABLE teams DROP CONSTRAINT teams_session_id_name_key;
CREATE UNIQUE INDEX current_team_name ON teams(session_id,name) WHERE retired_at IS NULL;
-- Credentials follow the current roster. Submissions retain the team at receipt.
ALTER TABLE credentials DROP CONSTRAINT credentials_member_id_team_id_session_id_fkey;
ALTER TABLE credentials ADD FOREIGN KEY(member_id,team_id,session_id) REFERENCES members(id,team_id,session_id) ON UPDATE CASCADE;
ALTER TABLE submissions DROP CONSTRAINT submissions_member_id_team_id_session_id_fkey;
ALTER TABLE submissions ADD FOREIGN KEY(member_id,session_id) REFERENCES members(id,session_id);
ALTER TABLE submissions ADD FOREIGN KEY(team_id,session_id) REFERENCES teams(id,session_id);
