ALTER TABLE sessions ADD COLUMN cooldown_max_seconds integer NOT NULL DEFAULT 8;
UPDATE sessions SET cooldown_max_seconds=GREATEST(8,cooldown_seconds);
ALTER TABLE sessions ADD CONSTRAINT sessions_cooldown_range_check
 CHECK(cooldown_max_seconds BETWEEN cooldown_seconds AND 10);
ALTER TABLE rounds ADD COLUMN cooldowns jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(cooldowns)='object');
-- Preserve the deadlines of rounds that were already opened under the fixed rule.
UPDATE rounds SET cooldowns=jsonb_build_object(cooldown_team_id::text,
 jsonb_build_object('eligibleAt',eligible_at,'durationMs',eligible_at-opened_at,'lookback',1,'accuracy',NULL))
 WHERE cooldown_team_id IS NOT NULL AND eligible_at IS NOT NULL AND opened_at IS NOT NULL;
