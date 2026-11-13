CREATE TABLE google_oauth_states (
 state_hash text PRIMARY KEY, session_id uuid NOT NULL REFERENCES sessions(id),
 actor_id uuid NOT NULL REFERENCES credentials(id), browser_hash text NOT NULL,
 verifier text NOT NULL, purpose text NOT NULL CHECK(purpose IN ('import','export')),
 expires_at timestamptz NOT NULL
);
CREATE TABLE google_connections (
 session_id uuid PRIMARY KEY REFERENCES sessions(id), encrypted_tokens text NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
