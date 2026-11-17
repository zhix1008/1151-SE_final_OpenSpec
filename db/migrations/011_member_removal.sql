-- Preserve historical submissions and their member foreign keys.
ALTER TABLE members ADD COLUMN removed_at timestamptz;
