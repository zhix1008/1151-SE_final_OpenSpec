ALTER TABLE final_answers DROP CONSTRAINT final_answers_answer_check;
ALTER TABLE final_answers DROP CONSTRAINT final_answers_source_check;
ALTER TABLE final_answers ADD CONSTRAINT final_answers_source_check
 CHECK(source IN ('student','teacher_correction','teacher_no_winner','unanswered'));
ALTER TABLE final_answers ADD CONSTRAINT final_answers_answer_check
 CHECK((source='unanswered' AND answer='') OR (source<>'unanswered' AND length(trim(answer))>0));
