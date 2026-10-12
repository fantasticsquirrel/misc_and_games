BEGIN;

CREATE TABLE IF NOT EXISTS players (
  id uuid PRIMARY KEY,
  display_name varchar(40) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE IF NOT EXISTS devices (
  id uuid PRIMARY KEY,
  player_id uuid NOT NULL REFERENCES players(id),
  label varchar(64) NOT NULL,
  credential_hash char(64) NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  revoked_at timestamptz
);

CREATE TABLE IF NOT EXISTS pairing_codes (
  id uuid PRIMARY KEY,
  code_hash char(64) NOT NULL UNIQUE,
  display_name varchar(40) NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY,
  device_id uuid NOT NULL REFERENCES devices(id),
  token_hash char(64) NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS sessions_device_active_idx ON sessions(device_id, expires_at) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS rooms (
  id uuid PRIMARY KEY,
  code_hash char(64) NOT NULL UNIQUE,
  code_expires_at timestamptz NOT NULL,
  game_id varchar(64) NOT NULL,
  settings jsonb NOT NULL,
  status varchar(16) NOT NULL CHECK (status IN ('lobby', 'started', 'closed')),
  host_player_id uuid NOT NULL REFERENCES players(id),
  min_seats smallint NOT NULL CHECK (min_seats > 0),
  max_seats smallint NOT NULL CHECK (max_seats >= min_seats AND max_seats <= 16),
  max_members smallint NOT NULL CHECK (max_members >= max_seats AND max_members <= 24),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  started_at timestamptz
);

CREATE TABLE IF NOT EXISTS room_members (
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES players(id),
  role varchar(16) NOT NULL CHECK (role IN ('host', 'member')),
  ready boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  joined_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (room_id, player_id)
);

CREATE TABLE IF NOT EXISTS room_seats (
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  seat_index smallint NOT NULL CHECK (seat_index >= 0 AND seat_index < 16),
  actor_id varchar(64) NOT NULL,
  player_id uuid NOT NULL REFERENCES players(id),
  PRIMARY KEY (room_id, seat_index),
  UNIQUE (room_id, actor_id),
  UNIQUE (room_id, player_id)
);

CREATE TABLE IF NOT EXISTS matches (
  id uuid PRIMARY KEY,
  room_id uuid NOT NULL UNIQUE REFERENCES rooms(id),
  game_id varchar(64) NOT NULL,
  module_version varchar(32) NOT NULL,
  rules_version varchar(32) NOT NULL,
  state_schema_version varchar(32) NOT NULL,
  canonical_state jsonb NOT NULL,
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  lifecycle varchar(16) NOT NULL CHECK (lifecycle IN ('active', 'completed', 'abandoned')),
  outcome jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  completed_at timestamptz
);

CREATE TABLE IF NOT EXISTS match_seats (
  match_id uuid NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seat_index smallint NOT NULL,
  actor_id varchar(64) NOT NULL,
  player_id uuid NOT NULL REFERENCES players(id),
  revoked_at timestamptz,
  PRIMARY KEY (match_id, actor_id),
  UNIQUE (match_id, seat_index),
  UNIQUE (match_id, player_id)
);

CREATE TABLE IF NOT EXISTS match_events (
  match_id uuid NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision >= 0),
  ordinal smallint NOT NULL CHECK (ordinal >= 0),
  event_kind varchar(16) NOT NULL CHECK (event_kind IN ('module', 'system')),
  canonical_event jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (match_id, revision, ordinal)
);

CREATE TABLE IF NOT EXISTS command_receipts (
  match_id uuid NOT NULL,
  actor_id varchar(64) NOT NULL,
  command_id varchar(64) NOT NULL,
  payload_hash char(64) NOT NULL,
  response jsonb NOT NULL,
  resulting_revision integer NOT NULL CHECK (resulting_revision >= 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (match_id, actor_id, command_id),
  FOREIGN KEY (match_id, actor_id) REFERENCES match_seats(match_id, actor_id)
);

CREATE INDEX IF NOT EXISTS match_events_revision_idx ON match_events(match_id, revision, ordinal);
CREATE INDEX IF NOT EXISTS match_seats_player_idx ON match_seats(player_id, match_id) WHERE revoked_at IS NULL;

COMMIT;
