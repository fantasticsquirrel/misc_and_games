/** SQLite v1 stores the final seven PostgreSQL migrations, with explicit SQLite constraints. */
export const SQLITE_SCHEMA_VERSION = 1;
export const SQLITE_SCHEMA = `
CREATE TABLE host_identity (singleton INTEGER PRIMARY KEY CHECK(singleton=1), fingerprint TEXT NOT NULL CHECK(length(fingerprint)=64));
CREATE TABLE players (id TEXT PRIMARY KEY NOT NULL, display_name TEXT NOT NULL CHECK(length(display_name)<=40), created_at TEXT NOT NULL DEFAULT(clock_timestamp()));
CREATE TABLE devices (
 id TEXT PRIMARY KEY NOT NULL, player_id TEXT NOT NULL REFERENCES players(id), label TEXT NOT NULL CHECK(length(label)<=64),
 credential_hash TEXT NOT NULL UNIQUE CHECK(length(credential_hash)=64), created_at TEXT NOT NULL DEFAULT(clock_timestamp()),
 last_seen_at TEXT NOT NULL DEFAULT(clock_timestamp()), revoked_at TEXT
);
CREATE TABLE pairing_codes (
 id TEXT PRIMARY KEY NOT NULL, code_hash TEXT NOT NULL UNIQUE CHECK(length(code_hash)=64), display_name TEXT NOT NULL,
 expires_at TEXT NOT NULL, consumed_at TEXT, created_at TEXT NOT NULL DEFAULT(clock_timestamp())
);
CREATE TABLE sessions (
 id TEXT PRIMARY KEY NOT NULL, device_id TEXT NOT NULL REFERENCES devices(id), token_hash TEXT NOT NULL UNIQUE CHECK(length(token_hash)=64),
 expires_at TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT(clock_timestamp()), revoked_at TEXT
);
CREATE INDEX sessions_device_active_idx ON sessions(device_id,expires_at) WHERE revoked_at IS NULL;
CREATE TABLE rooms (
 id TEXT PRIMARY KEY NOT NULL, code_hash TEXT NOT NULL UNIQUE, code_expires_at TEXT NOT NULL, game_id TEXT NOT NULL,
 settings TEXT NOT NULL CHECK(json_valid(settings)), status TEXT NOT NULL CHECK(status IN ('lobby','started','closed')),
 host_player_id TEXT NOT NULL REFERENCES players(id), min_seats INTEGER NOT NULL CHECK(min_seats>0),
 max_seats INTEGER NOT NULL CHECK(max_seats>=min_seats AND max_seats<=16), max_members INTEGER NOT NULL CHECK(max_members>=max_seats AND max_members<=24),
 created_at TEXT NOT NULL DEFAULT(clock_timestamp()), started_at TEXT
);
CREATE TABLE room_members (
 room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE, player_id TEXT NOT NULL REFERENCES players(id),
 role TEXT NOT NULL CHECK(role IN ('host','member','viewer')), ready INTEGER NOT NULL DEFAULT 0 CHECK(ready IN (0,1)),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), joined_at TEXT NOT NULL DEFAULT(clock_timestamp()),
 left_at TEXT, leave_result TEXT CHECK(leave_result IS NULL OR json_valid(leave_result)), membership_generation INTEGER NOT NULL DEFAULT 1 CHECK(membership_generation>0),
 PRIMARY KEY(room_id,player_id), CHECK(role<>'viewer' OR NOT ready)
);
CREATE TABLE room_seats (
 room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE, seat_index INTEGER NOT NULL CHECK(seat_index>=0 AND seat_index<16),
 actor_id TEXT NOT NULL, player_id TEXT REFERENCES players(id), seat_kind TEXT NOT NULL DEFAULT 'human' CHECK(seat_kind IN ('human','computer')),
 ai_level INTEGER CHECK(ai_level BETWEEN 1 AND 5), PRIMARY KEY(room_id,seat_index), UNIQUE(room_id,actor_id), UNIQUE(room_id,player_id),
 CHECK((seat_kind='human' AND player_id IS NOT NULL AND ai_level IS NULL) OR (seat_kind='computer' AND player_id IS NULL AND ai_level IS NOT NULL))
);
CREATE TABLE matches (
 id TEXT PRIMARY KEY NOT NULL, room_id TEXT NOT NULL UNIQUE REFERENCES rooms(id), game_id TEXT NOT NULL, module_version TEXT NOT NULL,
 rules_version TEXT NOT NULL, state_schema_version TEXT NOT NULL, canonical_state TEXT NOT NULL CHECK(json_valid(canonical_state)),
 revision INTEGER NOT NULL DEFAULT 0 CHECK(revision>=0), lifecycle TEXT NOT NULL CHECK(lifecycle IN ('active','completed','abandoned')),
 outcome TEXT NOT NULL CHECK(json_valid(outcome)), created_at TEXT NOT NULL DEFAULT(clock_timestamp()), completed_at TEXT,
 draw_offered_by TEXT, rematch_offered_by TEXT, rematch_swap_seats INTEGER NOT NULL DEFAULT 0 CHECK(rematch_swap_seats IN (0,1)),
 draw_accepted_by TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(draw_accepted_by) AND json_type(draw_accepted_by)='array' AND json_array_length(draw_accepted_by)<=16),
 rematch_accepted_by TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(rematch_accepted_by) AND json_type(rematch_accepted_by)='array' AND json_array_length(rematch_accepted_by)<=16)
);
CREATE TABLE match_seats (
 match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE, seat_index INTEGER NOT NULL, actor_id TEXT NOT NULL,
 player_id TEXT REFERENCES players(id), revoked_at TEXT, seat_kind TEXT NOT NULL DEFAULT 'human' CHECK(seat_kind IN ('human','computer')),
 ai_level INTEGER CHECK(ai_level BETWEEN 1 AND 5), PRIMARY KEY(match_id,actor_id), UNIQUE(match_id,seat_index), UNIQUE(match_id,player_id),
 CHECK((seat_kind='human' AND player_id IS NOT NULL AND ai_level IS NULL) OR (seat_kind='computer' AND player_id IS NULL AND ai_level IS NOT NULL))
);
CREATE TABLE match_events (
 match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE, revision INTEGER NOT NULL CHECK(revision>=0), ordinal INTEGER NOT NULL CHECK(ordinal>=0),
 event_kind TEXT NOT NULL CHECK(event_kind IN ('module','system')), canonical_event TEXT NOT NULL CHECK(json_valid(canonical_event)),
 created_at TEXT NOT NULL DEFAULT(clock_timestamp()), PRIMARY KEY(match_id,revision,ordinal)
);
CREATE TABLE command_receipts (
 match_id TEXT NOT NULL, actor_id TEXT NOT NULL, command_id TEXT NOT NULL, payload_hash TEXT NOT NULL,
 response TEXT NOT NULL CHECK(json_valid(response)), resulting_revision INTEGER NOT NULL CHECK(resulting_revision>=0),
 created_at TEXT NOT NULL DEFAULT(clock_timestamp()), PRIMARY KEY(match_id,actor_id,command_id),
 FOREIGN KEY(match_id,actor_id) REFERENCES match_seats(match_id,actor_id)
);
CREATE TABLE room_departure_receipts (
 room_id TEXT NOT NULL, player_id TEXT NOT NULL, command_id TEXT NOT NULL, membership_generation INTEGER NOT NULL CHECK(membership_generation>0),
 response TEXT NOT NULL CHECK(json_valid(response)), created_at TEXT NOT NULL DEFAULT(clock_timestamp()), PRIMARY KEY(room_id,player_id,command_id),
 FOREIGN KEY(room_id,player_id) REFERENCES room_members(room_id,player_id) ON DELETE CASCADE
);
CREATE TABLE rematch_links (
 original_match_id TEXT PRIMARY KEY NOT NULL REFERENCES matches(id) ON DELETE CASCADE, rematch_match_id TEXT NOT NULL UNIQUE REFERENCES matches(id) ON DELETE CASCADE,
 swap_seats INTEGER NOT NULL CHECK(swap_seats IN (0,1)), created_at TEXT NOT NULL DEFAULT(clock_timestamp()), CHECK(original_match_id<>rematch_match_id)
);
CREATE TABLE bot_advance_receipts (
 match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE, requested_by_player_id TEXT NOT NULL REFERENCES players(id), command_id TEXT NOT NULL,
 payload_hash TEXT NOT NULL, response TEXT NOT NULL CHECK(json_valid(response)), resulting_revision INTEGER NOT NULL CHECK(resulting_revision>=0),
 created_at TEXT NOT NULL DEFAULT(clock_timestamp()), PRIMARY KEY(match_id,requested_by_player_id,command_id)
);
CREATE TABLE pairing_requests (
 id TEXT PRIMARY KEY NOT NULL, proof_hash TEXT NOT NULL, source_hash TEXT NOT NULL, display_name TEXT NOT NULL, device_label TEXT NOT NULL,
 comparison_code TEXT NOT NULL UNIQUE CHECK(length(comparison_code)=6 AND comparison_code NOT GLOB '*[^0-9]*'),
 status TEXT NOT NULL CHECK(status IN ('pending','approved','denied','cancelled','completed')), expires_at TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT(clock_timestamp()), device_id TEXT REFERENCES devices(id),
 CHECK(((status='completed')=(device_id IS NOT NULL)) OR status='cancelled')
);
CREATE TABLE server_schema_migrations(name TEXT PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL DEFAULT(clock_timestamp()));
CREATE INDEX match_events_revision_idx ON match_events(match_id,revision,ordinal);
CREATE INDEX match_seats_player_idx ON match_seats(player_id,match_id) WHERE revoked_at IS NULL;
CREATE INDEX room_members_active_host_idx ON room_members(room_id,joined_at,player_id) WHERE active;
CREATE INDEX matches_discovery_idx ON matches(created_at DESC,id DESC);
CREATE INDEX rooms_discovery_idx ON rooms(created_at DESC,id DESC);
CREATE INDEX pairing_requests_expiry_idx ON pairing_requests(expires_at);
`;
