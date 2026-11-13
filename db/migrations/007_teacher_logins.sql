CREATE TABLE teacher_logins (
 token_hash text PRIMARY KEY,
 expires_at timestamptz NOT NULL
);
