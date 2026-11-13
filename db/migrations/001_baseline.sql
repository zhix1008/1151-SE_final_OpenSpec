-- Migration 基線；業務資料表於後續 migration 加入。
CREATE TABLE application_metadata (
  key text PRIMARY KEY,
  value text NOT NULL
);
INSERT INTO application_metadata(key,value) VALUES ('application','guided-notes-classroom');
