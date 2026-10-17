BEGIN;

ALTER TABLE matches
  ADD COLUMN IF NOT EXISTS draw_accepted_by jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(draw_accepted_by) = 'array' AND jsonb_array_length(draw_accepted_by) <= 16),
  ADD COLUMN IF NOT EXISTS rematch_accepted_by jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(rematch_accepted_by) = 'array' AND jsonb_array_length(rematch_accepted_by) <= 16);

CREATE INDEX IF NOT EXISTS matches_discovery_idx ON matches(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS rooms_discovery_idx ON rooms(created_at DESC, id DESC);

INSERT INTO server_schema_migrations (name) VALUES ('005_multiplayer_consent.sql') ON CONFLICT DO NOTHING;
COMMIT;
