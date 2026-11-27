ALTER TABLE submissions ADD COLUMN member_names text[];

CREATE FUNCTION team_member_names(team uuid) RETURNS text[]
LANGUAGE sql STABLE AS $$
  SELECT ARRAY(
    SELECT m.name FROM members m
    WHERE m.team_id = team AND m.removed_at IS NULL
    ORDER BY m.name, m.id
  )
$$;
