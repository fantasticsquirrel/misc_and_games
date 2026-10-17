BEGIN;

ALTER TABLE room_seats
  ALTER COLUMN player_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS seat_kind varchar(16) NOT NULL DEFAULT 'human'
    CHECK (seat_kind IN ('human', 'computer')),
  ADD COLUMN IF NOT EXISTS ai_level smallint CHECK (ai_level BETWEEN 1 AND 5);

ALTER TABLE room_seats DROP CONSTRAINT IF EXISTS room_seats_occupant_check;
ALTER TABLE room_seats ADD CONSTRAINT room_seats_occupant_check CHECK (
  (seat_kind = 'human' AND player_id IS NOT NULL AND ai_level IS NULL)
  OR (seat_kind = 'computer' AND player_id IS NULL AND ai_level IS NOT NULL)
);

ALTER TABLE match_seats
  ALTER COLUMN player_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS seat_kind varchar(16) NOT NULL DEFAULT 'human'
    CHECK (seat_kind IN ('human', 'computer')),
  ADD COLUMN IF NOT EXISTS ai_level smallint CHECK (ai_level BETWEEN 1 AND 5);

ALTER TABLE match_seats DROP CONSTRAINT IF EXISTS match_seats_occupant_check;
ALTER TABLE match_seats ADD CONSTRAINT match_seats_occupant_check CHECK (
  (seat_kind = 'human' AND player_id IS NOT NULL AND ai_level IS NULL)
  OR (seat_kind = 'computer' AND player_id IS NULL AND ai_level IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS bot_advance_receipts (
  match_id uuid NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  requested_by_player_id uuid NOT NULL REFERENCES players(id),
  command_id varchar(64) NOT NULL,
  payload_hash char(64) NOT NULL,
  response jsonb NOT NULL,
  resulting_revision integer NOT NULL CHECK (resulting_revision >= 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (match_id, requested_by_player_id, command_id)
);

INSERT INTO server_schema_migrations (name)
VALUES ('004_capture_globe.sql')
ON CONFLICT (name) DO NOTHING;

COMMIT;
