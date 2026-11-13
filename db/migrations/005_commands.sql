CREATE TABLE receipt_clock (id integer PRIMARY KEY CHECK(id=1), sequence bigint NOT NULL, received_at bigint NOT NULL);
INSERT INTO receipt_clock VALUES(1,0,0);
CREATE TABLE teacher_answers (
 round_id uuid NOT NULL, question_id uuid NOT NULL, session_id uuid NOT NULL,
 answer text NOT NULL CHECK(length(trim(answer))>0),
 FOREIGN KEY(round_id,session_id) REFERENCES rounds(id,session_id),
 FOREIGN KEY(question_id,session_id) REFERENCES questions(id,session_id),
 PRIMARY KEY(round_id,question_id)
);
