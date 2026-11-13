ALTER TABLE export_jobs ADD COLUMN payload_hash text;
ALTER TABLE export_jobs ADD COLUMN filename text;
ALTER TABLE export_jobs ADD COLUMN content_type text;
ALTER TABLE export_jobs ADD COLUMN context jsonb;
