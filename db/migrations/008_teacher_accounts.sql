CREATE TABLE teacher_accounts (
 id uuid PRIMARY KEY,
 username text NOT NULL CHECK (length(username) BETWEEN 1 AND 64),
 password_hash text NOT NULL,
 is_admin boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX teacher_accounts_username ON teacher_accounts (lower(username));

-- The old shared password could not identify an individual teacher.
DELETE FROM teacher_logins;
ALTER TABLE teacher_logins ADD COLUMN account_id uuid NOT NULL REFERENCES teacher_accounts(id);
CREATE INDEX teacher_logins_account ON teacher_logins(account_id);
ALTER TABLE credentials ADD COLUMN teacher_account_id uuid REFERENCES teacher_accounts(id);
