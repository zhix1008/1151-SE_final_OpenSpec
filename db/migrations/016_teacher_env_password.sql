ALTER TABLE teacher_accounts ADD COLUMN env_password_hash text;
CREATE UNIQUE INDEX teacher_env_admin ON teacher_accounts ((true)) WHERE env_password_hash IS NOT NULL;
