BEGIN;

ALTER TABLE room_members
  ADD COLUMN IF NOT EXISTS left_at timestamptz,
  ADD COLUMN IF NOT EXISTS leave_result jsonb,
  ADD COLUMN IF NOT EXISTS membership_generation integer NOT NULL DEFAULT 1
    CHECK (membership_generation > 0);

CREATE TABLE IF NOT EXISTS room_departure_receipts (
  room_id uuid NOT NULL,
  player_id uuid NOT NULL,
  command_id varchar(64) NOT NULL,
  membership_generation integer NOT NULL CHECK (membership_generation > 0),
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (room_id, player_id, command_id),
  FOREIGN KEY (room_id, player_id) REFERENCES room_members(room_id, player_id) ON DELETE CASCADE
);

ALTER TABLE matches
  ADD COLUMN IF NOT EXISTS draw_offered_by varchar(64),
  ADD COLUMN IF NOT EXISTS rematch_offered_by varchar(64),
  ADD COLUMN IF NOT EXISTS rematch_swap_seats boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS rematch_links (
  original_match_id uuid PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE,
  rematch_match_id uuid NOT NULL UNIQUE REFERENCES matches(id) ON DELETE CASCADE,
  swap_seats boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (original_match_id <> rematch_match_id)
);

CREATE INDEX IF NOT EXISTS room_members_active_host_idx
  ON room_members(room_id, joined_at, player_id) WHERE active;

COMMIT;
