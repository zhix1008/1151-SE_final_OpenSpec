CREATE TABLE sessions (
 id uuid PRIMARY KEY, title text NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
 status text NOT NULL DEFAULT 'PREPARED' CHECK(status IN ('PREPARED','ACTIVE','COMPLETED')),
 cooldown_seconds integer NOT NULL DEFAULT 5 CHECK(cooldown_seconds BETWEEN 5 AND 10),
 version integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE teams (
 id uuid PRIMARY KEY, session_id uuid NOT NULL REFERENCES sessions(id),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
 UNIQUE(id,session_id), UNIQUE(session_id,name)
);
CREATE TABLE members (
 id uuid PRIMARY KEY, session_id uuid NOT NULL REFERENCES sessions(id),
 team_id uuid NOT NULL, name text NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
 FOREIGN KEY(team_id,session_id) REFERENCES teams(id,session_id), UNIQUE(id,session_id), UNIQUE(id,team_id,session_id)
);
CREATE TABLE access_codes (
 id uuid PRIMARY KEY, session_id uuid NOT NULL REFERENCES sessions(id), team_id uuid,
 role text NOT NULL CHECK(role IN ('teacher','student','projector')),
 code_hash text UNIQUE NOT NULL, expires_at timestamptz NOT NULL,
 revoked_at timestamptz, FOREIGN KEY(team_id,session_id) REFERENCES teams(id,session_id),
 CHECK((role='student') = (team_id IS NOT NULL))
);
CREATE TABLE credentials (
 id uuid PRIMARY KEY, session_id uuid NOT NULL REFERENCES sessions(id),
 team_id uuid, member_id uuid, role text NOT NULL CHECK(role IN ('teacher','student','projector')),
 token_hash text UNIQUE NOT NULL, csrf_hash text NOT NULL,
 expires_at timestamptz NOT NULL, revoked_at timestamptz,
 FOREIGN KEY(member_id,team_id,session_id) REFERENCES members(id,team_id,session_id),
 CHECK((role='student' AND team_id IS NOT NULL AND member_id IS NOT NULL) OR (role<>'student' AND team_id IS NULL AND member_id IS NULL))
);
CREATE TABLE documents (
 id uuid PRIMARY KEY, session_id uuid NOT NULL REFERENCES sessions(id),
 name text NOT NULL, format text NOT NULL CHECK(format IN ('txt','md','xlsx','google')),
 original bytea NOT NULL, source jsonb NOT NULL DEFAULT '{}', sha256 text NOT NULL,
 confirmed boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,session_id)
);
CREATE TABLE question_groups (
 id uuid PRIMARY KEY, session_id uuid NOT NULL REFERENCES sessions(id),
 document_id uuid NOT NULL, ordinal integer NOT NULL CHECK(ordinal>0), label text NOT NULL,
 FOREIGN KEY(document_id,session_id) REFERENCES documents(id,session_id),
 UNIQUE(id,session_id), UNIQUE(session_id,ordinal)
);
CREATE TABLE questions (
 id uuid PRIMARY KEY, session_id uuid NOT NULL REFERENCES sessions(id),
 group_id uuid NOT NULL, ordinal integer NOT NULL CHECK(ordinal>0), label text NOT NULL,
 prompt text NOT NULL DEFAULT '', locator jsonb NOT NULL,
 FOREIGN KEY(group_id,session_id) REFERENCES question_groups(id,session_id),
 UNIQUE(id,session_id), UNIQUE(id,group_id,session_id), UNIQUE(group_id,ordinal)
);
CREATE TABLE answer_keys (
 question_id uuid PRIMARY KEY REFERENCES questions(id),
 primary_answer text NOT NULL CHECK(length(trim(primary_answer))>0),
 accepted jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(accepted)='array'),
 case_sensitive boolean NOT NULL DEFAULT false
);
CREATE TABLE rounds (
 id uuid PRIMARY KEY, session_id uuid NOT NULL REFERENCES sessions(id), group_id uuid NOT NULL,
 attempt integer NOT NULL DEFAULT 1 CHECK(attempt>0),
 status text NOT NULL DEFAULT 'PREPARED' CHECK(status IN ('PREPARED','OPEN','REVIEWING','FINALIZED','INTERRUPTED','VOID')),
 opened_at bigint, closed_at bigint, cooldown_team_id uuid, eligible_at bigint,
 version integer NOT NULL DEFAULT 0,
 FOREIGN KEY(group_id,session_id) REFERENCES question_groups(id,session_id),
 FOREIGN KEY(cooldown_team_id,session_id) REFERENCES teams(id,session_id),
 UNIQUE(group_id,attempt), UNIQUE(id,session_id), UNIQUE(id,group_id,session_id)
);
CREATE UNIQUE INDEX one_live_round ON rounds(session_id) WHERE status IN ('OPEN','REVIEWING','INTERRUPTED');
CREATE TABLE submissions (
 id uuid PRIMARY KEY, session_id uuid NOT NULL, round_id uuid NOT NULL, group_id uuid NOT NULL,
 team_id uuid NOT NULL, member_id uuid NOT NULL, request_id uuid NOT NULL,
 received_at bigint NOT NULL, receipt_sequence bigint NOT NULL, rank integer NOT NULL CHECK(rank>0),
 disqualified boolean NOT NULL DEFAULT false,
 FOREIGN KEY(round_id,group_id,session_id) REFERENCES rounds(id,group_id,session_id),
 FOREIGN KEY(member_id,team_id,session_id) REFERENCES members(id,team_id,session_id),
 UNIQUE(round_id,team_id), UNIQUE(round_id,rank), UNIQUE(id,session_id), UNIQUE(id,group_id,session_id)
);
CREATE TABLE submission_answers (
 submission_id uuid NOT NULL, question_id uuid NOT NULL, group_id uuid NOT NULL, session_id uuid NOT NULL,
 raw_answer text NOT NULL, normalized_answer text NOT NULL,
 auto_verdict text NOT NULL CHECK(auto_verdict IN ('CORRECT','INCORRECT','PENDING')),
 final_verdict text NOT NULL CHECK(final_verdict IN ('CORRECT','INCORRECT','PENDING')),
 review_source text NOT NULL CHECK(review_source IN ('auto','teacher','pending')),
 FOREIGN KEY(submission_id,group_id,session_id) REFERENCES submissions(id,group_id,session_id),
 FOREIGN KEY(question_id,group_id,session_id) REFERENCES questions(id,group_id,session_id),
 PRIMARY KEY(submission_id,question_id)
);
CREATE TABLE adjudication_events (
 id uuid PRIMARY KEY, session_id uuid NOT NULL REFERENCES sessions(id), actor_id uuid NOT NULL REFERENCES credentials(id),
 submission_id uuid, question_id uuid, kind text NOT NULL,
 before_value jsonb, after_value jsonb, reason text, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(submission_id,session_id) REFERENCES submissions(id,session_id),
 FOREIGN KEY(question_id,session_id) REFERENCES questions(id,session_id)
);
CREATE TABLE round_results (
 round_id uuid PRIMARY KEY, session_id uuid NOT NULL, winner_submission_id uuid,
 correct_count integer NOT NULL CHECK(correct_count>=0), finalized_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(round_id,session_id) REFERENCES rounds(id,session_id),
 FOREIGN KEY(winner_submission_id,session_id) REFERENCES submissions(id,session_id),
 CHECK((winner_submission_id IS NULL AND correct_count=0) OR (winner_submission_id IS NOT NULL AND correct_count>0))
);
CREATE TABLE final_answers (
 round_id uuid NOT NULL, question_id uuid NOT NULL, group_id uuid NOT NULL, session_id uuid NOT NULL,
 answer text NOT NULL CHECK(length(trim(answer))>0),
 source text NOT NULL CHECK(source IN ('student','teacher_correction','teacher_no_winner')),
 FOREIGN KEY(round_id,group_id,session_id) REFERENCES rounds(id,group_id,session_id),
 FOREIGN KEY(question_id,group_id,session_id) REFERENCES questions(id,group_id,session_id),
 PRIMARY KEY(round_id,question_id)
);
CREATE TABLE command_receipts (
 session_id uuid NOT NULL REFERENCES sessions(id), actor_id uuid NOT NULL REFERENCES credentials(id),
 request_id uuid NOT NULL, payload_hash text NOT NULL, response jsonb NOT NULL,
 PRIMARY KEY(actor_id,request_id)
);
CREATE TABLE outbox (
 id bigserial PRIMARY KEY, session_id uuid NOT NULL REFERENCES sessions(id),
 audience text NOT NULL, view_version bigint NOT NULL, event_name text NOT NULL, payload jsonb NOT NULL,
 delivered_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(session_id,audience,view_version)
);
CREATE TABLE export_jobs (
 id uuid PRIMARY KEY, session_id uuid NOT NULL REFERENCES sessions(id), request_id uuid NOT NULL,
 result_version integer NOT NULL, format text NOT NULL, status text NOT NULL,
 external_id text, output bytea, error text, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(session_id,request_id)
);
