/** Reviewed fixed statement pairs. No runtime SQL translation or fallback is permitted.
 * Full client leases are exclusive, replacing PostgreSQL row/advisory locks.
 * Timestamp storage is canonical UTC ISO six-digit fractional seconds; cursors preserve that exact precision. */
export const SQLITE_STATEMENTS = [
  {
    "source": "identity:58",
    "postgres": "INSERT INTO pairing_codes (id, code_hash, display_name, expires_at)\n       VALUES ($1, $2, $3, $4)",
    "sqlite": "INSERT INTO pairing_codes (id, code_hash, display_name, expires_at) VALUES ($1, $2, $3, $4)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "identity:71",
    "postgres": "SELECT id, display_name, consumed_at, expires_at <= clock_timestamp() AS expired\n           FROM pairing_codes WHERE code_hash = $1 FOR UPDATE",
    "sqlite": "SELECT id, display_name, consumed_at, expires_at <= clock_timestamp() AS expired FROM pairing_codes WHERE code_hash = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "identity:83",
    "postgres": "UPDATE pairing_codes SET consumed_at = clock_timestamp() WHERE id = $1",
    "sqlite": "UPDATE pairing_codes SET consumed_at = clock_timestamp() WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "identity:91",
    "postgres": "SELECT d.id, d.player_id, d.revoked_at, p.display_name\n           FROM devices d JOIN players p ON p.id = d.player_id\n          WHERE d.credential_hash = $1 FOR UPDATE OF d",
    "sqlite": "SELECT d.id, d.player_id, d.revoked_at, p.display_name FROM devices d JOIN players p ON p.id = d.player_id WHERE d.credential_hash = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "identity:103",
    "postgres": "UPDATE devices SET last_seen_at = clock_timestamp() WHERE id = $1",
    "sqlite": "UPDATE devices SET last_seen_at = clock_timestamp() WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "identity:120",
    "postgres": "UPDATE sessions SET revoked_at = clock_timestamp() WHERE id = $1",
    "sqlite": "UPDATE sessions SET revoked_at = clock_timestamp() WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "identity:134",
    "postgres": "SELECT s.id AS session_id, d.id AS device_id, d.player_id, p.display_name,\n              s.revoked_at AS session_revoked_at, d.revoked_at AS device_revoked_at,\n              s.expires_at <= clock_timestamp() AS expired\n         FROM sessions s\n         JOIN devices d ON d.id = s.device_id\n         JOIN players p ON p.id = d.player_id\n        WHERE s.token_hash = $1\n        FOR SHARE OF s, d",
    "sqlite": "SELECT s.id AS session_id, d.id AS device_id, d.player_id, p.display_name, s.revoked_at AS session_revoked_at, d.revoked_at AS device_revoked_at, s.expires_at <= clock_timestamp() AS expired FROM sessions s JOIN devices d ON d.id = s.device_id JOIN players p ON p.id = d.player_id WHERE s.token_hash = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "identity:162",
    "postgres": "SELECT s.revoked_at IS NOT NULL AS session_revoked,\n              d.revoked_at IS NOT NULL AS device_revoked,\n              s.expires_at <= clock_timestamp() AS expired\n         FROM sessions s JOIN devices d ON d.id = s.device_id WHERE s.id = $1\n         FOR SHARE OF s, d",
    "sqlite": "SELECT s.revoked_at IS NOT NULL AS session_revoked, d.revoked_at IS NOT NULL AS device_revoked, s.expires_at <= clock_timestamp() AS expired FROM sessions s JOIN devices d ON d.id = s.device_id WHERE s.id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "identity:178",
    "postgres": "INSERT INTO players (id, display_name) VALUES ($1, $2)",
    "sqlite": "INSERT INTO players (id, display_name) VALUES ($1, $2)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "identity:179",
    "postgres": "INSERT INTO devices (id, player_id, label, credential_hash) VALUES ($1, $2, $3, $4)",
    "sqlite": "INSERT INTO devices (id, player_id, label, credential_hash) VALUES ($1, $2, $3, $4)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "identity:194",
    "postgres": "INSERT INTO sessions (id, device_id, token_hash, expires_at) VALUES ($1, $2, $3, $4)",
    "sqlite": "INSERT INTO sessions (id, device_id, token_hash, expires_at) VALUES ($1, $2, $3, $4)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:89",
    "postgres": "INSERT INTO rooms\n            (id, code_hash, code_expires_at, game_id, settings, status, host_player_id, min_seats, max_seats, max_members)\n           VALUES ($1, $2, $3, $4, $5::jsonb, 'lobby', $6, $7, $8, $9)\n           ON CONFLICT (code_hash) DO NOTHING RETURNING id",
    "sqlite": "INSERT INTO rooms (id, code_hash, code_expires_at, game_id, settings, status, host_player_id, min_seats, max_seats, max_members) VALUES ($1, $2, $3, $4, $5, 'lobby', $6, $7, $8, $9) ON CONFLICT (code_hash) DO NOTHING RETURNING id",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:109",
    "postgres": "INSERT INTO room_members (room_id, player_id, role) VALUES ($1, $2, 'host')",
    "sqlite": "INSERT INTO room_members (room_id, player_id, role) VALUES ($1, $2, 'host')",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:125",
    "postgres": "SELECT id, status, max_members, max_seats, game_id, settings, code_expires_at <= clock_timestamp() AS expired\n           FROM rooms WHERE code_hash = $1 FOR UPDATE",
    "sqlite": "SELECT id, status, max_members, max_seats, game_id, settings, code_expires_at <= clock_timestamp() AS expired FROM rooms WHERE code_hash = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:140",
    "postgres": "SELECT active, role FROM room_members WHERE room_id = $1 AND player_id = $2 FOR UPDATE",
    "sqlite": "SELECT active, role FROM room_members WHERE room_id = $1 AND player_id = $2",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:153",
    "postgres": "SELECT count(*)::text AS count, count(*) FILTER (WHERE role = 'viewer')::text AS viewers FROM room_members WHERE room_id = $1 AND active",
    "sqlite": "SELECT count(*) AS count, count(*) FILTER (WHERE role = 'viewer') AS viewers FROM room_members WHERE room_id = $1 AND active",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:161",
    "postgres": "INSERT INTO room_members (room_id, player_id, role, active, ready)\n         VALUES ($1, $2, $3, true, false)\n         ON CONFLICT (room_id, player_id) DO UPDATE\n           SET active = true, ready = false, role = EXCLUDED.role, left_at = NULL, leave_result = NULL,\n               membership_generation = room_members.membership_generation + 1",
    "sqlite": "INSERT INTO room_members (room_id, player_id, role, active, ready) VALUES ($1, $2, $3, true, false) ON CONFLICT (room_id, player_id) DO UPDATE SET active = true, ready = false, role = EXCLUDED.role, left_at = NULL, leave_result = NULL, membership_generation = room_members.membership_generation + 1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:179",
    "postgres": "SELECT room_id FROM matches WHERE id = $1",
    "sqlite": "SELECT room_id FROM matches WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:185",
    "postgres": "SELECT id FROM rooms WHERE id = $1 FOR SHARE",
    "sqlite": "SELECT id FROM rooms WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:186",
    "postgres": "SELECT rl.rematch_match_id FROM matches m LEFT JOIN rematch_links rl ON rl.original_match_id = m.id\n          WHERE m.id = $1 FOR SHARE OF m",
    "sqlite": "SELECT rl.rematch_match_id FROM matches m LEFT JOIN rematch_links rl ON rl.original_match_id = m.id WHERE m.id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:190",
    "postgres": "SELECT active, role FROM room_members WHERE room_id = $1 AND player_id = $2 FOR SHARE",
    "sqlite": "SELECT active, role FROM room_members WHERE room_id = $1 AND player_id = $2",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:198",
    "postgres": "SELECT r.id, r.status, r.game_id, r.max_members, r.max_seats, r.settings FROM rooms r JOIN matches m ON m.room_id = r.id\n          WHERE m.id = $1 FOR UPDATE OF r",
    "sqlite": "SELECT r.id, r.status, r.game_id, r.max_members, r.max_seats, r.settings FROM rooms r JOIN matches m ON m.room_id = r.id WHERE m.id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:222",
    "postgres": "INSERT INTO room_members (room_id, player_id, role, active, ready)\n         VALUES ($1, $2, 'viewer', true, false)\n         ON CONFLICT (room_id, player_id) DO UPDATE\n           SET active = true, ready = false, role = 'viewer', left_at = NULL, leave_result = NULL,\n               membership_generation = room_members.membership_generation + 1",
    "sqlite": "INSERT INTO room_members (room_id, player_id, role, active, ready) VALUES ($1, $2, 'viewer', true, false) ON CONFLICT (room_id, player_id) DO UPDATE SET active = true, ready = false, role = 'viewer', left_at = NULL, leave_result = NULL, membership_generation = room_members.membership_generation + 1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:243",
    "postgres": "SELECT seat_index FROM room_seats WHERE room_id = $1 AND player_id = $2 FOR UPDATE",
    "sqlite": "SELECT seat_index FROM room_seats WHERE room_id = $1 AND player_id = $2",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:250",
    "postgres": "SELECT player_id, seat_kind FROM room_seats WHERE room_id = $1 AND seat_index = $2 FOR UPDATE",
    "sqlite": "SELECT player_id, seat_kind FROM room_seats WHERE room_id = $1 AND seat_index = $2",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:255",
    "postgres": "INSERT INTO room_seats (room_id, seat_index, actor_id, player_id, seat_kind, ai_level)\n           VALUES ($1, $2, $3, $4, 'human', NULL)",
    "sqlite": "INSERT INTO room_seats (room_id, seat_index, actor_id, player_id, seat_kind, ai_level) VALUES ($1, $2, $3, $4, 'human', NULL)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:261",
    "postgres": "UPDATE room_members SET ready = false WHERE room_id = $1 AND player_id = $2",
    "sqlite": "UPDATE room_members SET ready = false WHERE room_id = $1 AND player_id = $2",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:291",
    "postgres": "SELECT seat_kind FROM room_seats WHERE room_id = $1 AND seat_index = $2 FOR UPDATE",
    "sqlite": "SELECT seat_kind FROM room_seats WHERE room_id = $1 AND seat_index = $2",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:297",
    "postgres": "DELETE FROM room_seats WHERE room_id = $1 AND seat_index = $2 AND seat_kind = 'computer'",
    "sqlite": "DELETE FROM room_seats WHERE room_id = $1 AND seat_index = $2 AND seat_kind = 'computer'",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:302",
    "postgres": "INSERT INTO room_seats (room_id, seat_index, actor_id, player_id, seat_kind, ai_level)\n           VALUES ($1, $2, $3, NULL, 'computer', $4)\n           ON CONFLICT (room_id, seat_index) DO UPDATE\n             SET actor_id = EXCLUDED.actor_id, player_id = NULL, seat_kind = 'computer', ai_level = EXCLUDED.ai_level",
    "sqlite": "INSERT INTO room_seats (room_id, seat_index, actor_id, player_id, seat_kind, ai_level) VALUES ($1, $2, $3, NULL, 'computer', $4) ON CONFLICT (room_id, seat_index) DO UPDATE SET actor_id = EXCLUDED.actor_id, player_id = NULL, seat_kind = 'computer', ai_level = EXCLUDED.ai_level",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:320",
    "postgres": "SELECT 1 FROM room_seats WHERE room_id = $1 AND player_id = $2 FOR SHARE",
    "sqlite": "SELECT 1 FROM room_seats WHERE room_id = $1 AND player_id = $2",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:325",
    "postgres": "UPDATE room_members SET ready = $3 WHERE room_id = $1 AND player_id = $2",
    "sqlite": "UPDATE room_members SET ready = $3 WHERE room_id = $1 AND player_id = $2",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:340",
    "postgres": "SELECT s.seat_index, s.actor_id, s.player_id, s.seat_kind, s.ai_level, m.ready, m.active, m.role\n           FROM room_seats s LEFT JOIN room_members m ON m.room_id = s.room_id AND m.player_id = s.player_id\n          WHERE s.room_id = $1 ORDER BY s.seat_index FOR UPDATE OF s",
    "sqlite": "SELECT s.seat_index, s.actor_id, s.player_id, s.seat_kind, s.ai_level, m.ready, m.active, m.role FROM room_seats s LEFT JOIN room_members m ON m.room_id = s.room_id AND m.player_id = s.player_id WHERE s.room_id = $1 ORDER BY s.seat_index",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:372",
    "postgres": "INSERT INTO matches\n          (id, room_id, game_id, module_version, rules_version, state_schema_version,\n           canonical_state, revision, lifecycle, outcome)\n         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 0, 'active', $8::jsonb)",
    "sqlite": "INSERT INTO matches (id, room_id, game_id, module_version, rules_version, state_schema_version, canonical_state, revision, lifecycle, outcome) VALUES ($1, $2, $3, $4, $5, $6, $7, 0, 'active', $8)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:383",
    "postgres": "INSERT INTO match_seats (match_id, seat_index, actor_id, player_id, seat_kind, ai_level)\n           VALUES ($1, $2, $3, $4, $5, $6)",
    "sqlite": "INSERT INTO match_seats (match_id, seat_index, actor_id, player_id, seat_kind, ai_level) VALUES ($1, $2, $3, $4, $5, $6)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:389",
    "postgres": "INSERT INTO match_events (match_id, revision, ordinal, event_kind, canonical_event)\n         VALUES ($1, 0, 0, 'system', $2::jsonb)",
    "sqlite": "INSERT INTO match_events (match_id, revision, ordinal, event_kind, canonical_event) VALUES ($1, 0, 0, 'system', $2)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:394",
    "postgres": "UPDATE rooms SET status = 'started', started_at = clock_timestamp() WHERE id = $1",
    "sqlite": "UPDATE rooms SET status = 'started', started_at = clock_timestamp() WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:412",
    "postgres": "SELECT id, status, host_player_id FROM rooms WHERE id = $1 FOR UPDATE",
    "sqlite": "SELECT id, status, host_player_id FROM rooms WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:419",
    "postgres": "SELECT id, lifecycle, game_id, canonical_state, module_version, rules_version, state_schema_version FROM matches WHERE room_id = $1 FOR UPDATE",
    "sqlite": "SELECT id, lifecycle, game_id, canonical_state, module_version, rules_version, state_schema_version FROM matches WHERE room_id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:422",
    "postgres": "SELECT active, role, leave_result, membership_generation FROM room_members WHERE room_id = $1 AND player_id = $2 FOR UPDATE",
    "sqlite": "SELECT active, role, leave_result, membership_generation FROM room_members WHERE room_id = $1 AND player_id = $2",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:430",
    "postgres": "SELECT response FROM room_departure_receipts\n          WHERE room_id = $1 AND player_id = $2 AND command_id = $3",
    "sqlite": "SELECT response FROM room_departure_receipts WHERE room_id = $1 AND player_id = $2 AND command_id = $3",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:453",
    "postgres": "UPDATE room_members SET active = false, ready = false, left_at = clock_timestamp(), leave_result = $3::jsonb\n            WHERE room_id = $1 AND player_id = $2",
    "sqlite": "UPDATE room_members SET active = false, ready = false, left_at = clock_timestamp(), leave_result = $3 WHERE room_id = $1 AND player_id = $2",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:464",
    "postgres": "SELECT actor_id FROM match_seats\n            WHERE match_id = $1 AND player_id = $2 AND revoked_at IS NULL FOR SHARE",
    "sqlite": "SELECT actor_id FROM match_seats WHERE match_id = $1 AND player_id = $2 AND revoked_at IS NULL",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:482",
    "postgres": "DELETE FROM room_seats WHERE room_id = $1 AND player_id = $2",
    "sqlite": "DELETE FROM room_seats WHERE room_id = $1 AND player_id = $2",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:483",
    "postgres": "UPDATE match_seats SET revoked_at = COALESCE(revoked_at, clock_timestamp())\n          WHERE player_id = $2 AND match_id IN (SELECT id FROM matches WHERE room_id = $1)",
    "sqlite": "UPDATE match_seats SET revoked_at = COALESCE(revoked_at, clock_timestamp()) WHERE player_id = $2 AND match_id IN (SELECT id FROM matches WHERE room_id = $1)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:488",
    "postgres": "UPDATE room_members\n            SET active = false, ready = false, role = 'member', left_at = clock_timestamp()\n          WHERE room_id = $1 AND player_id = $2",
    "sqlite": "UPDATE room_members SET active = false, ready = false, role = 'member', left_at = clock_timestamp() WHERE room_id = $1 AND player_id = $2",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:494",
    "postgres": "SELECT player_id FROM room_members\n          WHERE room_id = $1 AND active AND role <> 'viewer'\n          ORDER BY joined_at, player_id\n          LIMIT 1 FOR UPDATE",
    "sqlite": "SELECT player_id FROM room_members WHERE room_id = $1 AND active AND role <> 'viewer' ORDER BY joined_at, player_id LIMIT 1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:506",
    "postgres": "UPDATE rooms SET status = 'closed' WHERE id = $1",
    "sqlite": "UPDATE rooms SET status = 'closed' WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:510",
    "postgres": "UPDATE room_members SET active = false, ready = false, left_at = clock_timestamp(), leave_result = $2::jsonb\n            WHERE room_id = $1 AND active AND role = 'viewer'",
    "sqlite": "UPDATE room_members SET active = false, ready = false, left_at = clock_timestamp(), leave_result = $2 WHERE room_id = $1 AND active AND role = 'viewer'",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:517",
    "postgres": "UPDATE rooms SET host_player_id = $2 WHERE id = $1",
    "sqlite": "UPDATE rooms SET host_player_id = $2 WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:518",
    "postgres": "UPDATE room_members SET role = CASE WHEN player_id = $2 THEN 'host' ELSE 'member' END\n            WHERE room_id = $1 AND active AND role <> 'viewer'",
    "sqlite": "UPDATE room_members SET role = CASE WHEN player_id = $2 THEN 'host' ELSE 'member' END WHERE room_id = $1 AND active AND role <> 'viewer'",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:525",
    "postgres": "UPDATE room_members SET leave_result = $3::jsonb WHERE room_id = $1 AND player_id = $2",
    "sqlite": "UPDATE room_members SET leave_result = $3 WHERE room_id = $1 AND player_id = $2",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:543",
    "postgres": "INSERT INTO room_departure_receipts\n        (room_id, player_id, command_id, membership_generation, response)\n       VALUES ($1, $2, $3, $4, $5::jsonb)",
    "sqlite": "INSERT INTO room_departure_receipts (room_id, player_id, command_id, membership_generation, response) VALUES ($1, $2, $3, $4, $5)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:558",
    "postgres": "SELECT r.id, r.game_id, r.status, rm.role, r.created_at, mt.id AS match_id,\n                to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS cursor_time\n           FROM rooms r JOIN room_members rm ON rm.room_id = r.id\n           LEFT JOIN matches mt ON mt.room_id = r.id\n          WHERE rm.player_id = $1 AND rm.active AND r.status IN ('lobby', 'started')\n            AND ($2::timestamptz IS NULL OR (r.created_at, r.id) < ($2::timestamptz, $3::uuid))\n          ORDER BY r.created_at DESC, r.id DESC LIMIT $4 FOR SHARE OF r, rm",
    "sqlite": "SELECT r.id, r.game_id, r.status, rm.role, r.created_at, mt.id AS match_id, r.created_at AS cursor_time FROM rooms r JOIN room_members rm ON rm.room_id = r.id LEFT JOIN matches mt ON mt.room_id = r.id WHERE rm.player_id = $1 AND rm.active AND r.status IN ('lobby', 'started') AND ($2 IS NULL OR (r.created_at, r.id) < ($2, $3)) ORDER BY r.created_at DESC, r.id DESC LIMIT $4",
    "timestampParameters": [
      2
    ],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:583",
    "postgres": "SELECT 1 FROM room_members WHERE room_id = $1 AND player_id = $2 AND active FOR SHARE",
    "sqlite": "SELECT 1 FROM room_members WHERE room_id = $1 AND player_id = $2 AND active",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:598",
    "postgres": "SELECT id, status, host_player_id, min_seats, max_seats, game_id, settings\n         FROM rooms WHERE id = $1 FOR UPDATE",
    "sqlite": "SELECT id, status, host_player_id, min_seats, max_seats, game_id, settings FROM rooms WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:623",
    "postgres": "SELECT r.id, r.game_id, r.status, r.host_player_id, r.min_seats, r.max_seats, r.settings, mt.id AS match_id\n         FROM rooms r LEFT JOIN matches mt ON mt.room_id = r.id WHERE r.id = $1",
    "sqlite": "SELECT r.id, r.game_id, r.status, r.host_player_id, r.min_seats, r.max_seats, r.settings, mt.id AS match_id FROM rooms r LEFT JOIN matches mt ON mt.room_id = r.id WHERE r.id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:634",
    "postgres": "SELECT m.player_id, p.display_name, m.role, m.ready, s.seat_index, s.actor_id\n         FROM room_members m\n         JOIN players p ON p.id = m.player_id\n         LEFT JOIN room_seats s ON s.room_id = m.room_id AND s.player_id = m.player_id AND m.role <> 'viewer'\n        WHERE m.room_id = $1 AND m.active\n        ORDER BY s.seat_index NULLS LAST, m.joined_at",
    "sqlite": "SELECT m.player_id, p.display_name, m.role, m.ready, s.seat_index, s.actor_id FROM room_members m JOIN players p ON p.id = m.player_id LEFT JOIN room_seats s ON s.room_id = m.room_id AND s.player_id = m.player_id AND m.role <> 'viewer' WHERE m.room_id = $1 AND m.active ORDER BY s.seat_index NULLS LAST, m.joined_at",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "lobby:646",
    "postgres": "SELECT s.seat_index, s.actor_id, s.seat_kind, s.player_id, s.ai_level, p.display_name, m.ready\n         FROM room_seats s\n         LEFT JOIN players p ON p.id = s.player_id\n         LEFT JOIN room_members m ON m.room_id = s.room_id AND m.player_id = s.player_id\n        WHERE s.room_id = $1 ORDER BY s.seat_index",
    "sqlite": "SELECT s.seat_index, s.actor_id, s.seat_kind, s.player_id, s.ai_level, p.display_name, m.ready FROM room_seats s LEFT JOIN players p ON p.id = s.player_id LEFT JOIN room_members m ON m.room_id = s.room_id AND m.player_id = s.player_id WHERE s.room_id = $1 ORDER BY s.seat_index",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:159",
    "postgres": "SELECT payload_hash, response FROM command_receipts\n          WHERE match_id = $1 AND actor_id = $2 AND command_id = $3",
    "sqlite": "SELECT payload_hash, response FROM command_receipts WHERE match_id = $1 AND actor_id = $2 AND command_id = $3",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:224",
    "postgres": "UPDATE matches\n            SET canonical_state = $2::jsonb, revision = $3, outcome = $4::jsonb, lifecycle = $5::varchar,\n                completed_at = CASE WHEN $5::varchar = 'completed' THEN clock_timestamp() ELSE NULL END,\n                draw_offered_by = CASE WHEN $6::boolean THEN NULL ELSE draw_offered_by END,\n                draw_accepted_by = CASE WHEN $6::boolean THEN '[]'::jsonb ELSE draw_accepted_by END\n          WHERE id = $1",
    "sqlite": "UPDATE matches SET canonical_state = $2, revision = $3, outcome = $4, lifecycle = $5, completed_at = CASE WHEN $5 = 'completed' THEN clock_timestamp() ELSE NULL END, draw_offered_by = CASE WHEN $6 THEN NULL ELSE draw_offered_by END, draw_accepted_by = CASE WHEN $6 THEN '[]' ELSE draw_accepted_by END WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:236",
    "postgres": "INSERT INTO match_events (match_id, revision, ordinal, event_kind, canonical_event)\n           VALUES ($1, $2, $3, 'module', $4::jsonb)",
    "sqlite": "INSERT INTO match_events (match_id, revision, ordinal, event_kind, canonical_event) VALUES ($1, $2, $3, 'module', $4)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:263",
    "postgres": "SELECT payload_hash, response FROM bot_advance_receipts\n          WHERE match_id = $1 AND requested_by_player_id = $2 AND command_id = $3",
    "sqlite": "SELECT payload_hash, response FROM bot_advance_receipts WHERE match_id = $1 AND requested_by_player_id = $2 AND command_id = $3",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:287",
    "postgres": "SELECT actor_id, seat_kind, ai_level FROM match_seats\n          WHERE match_id = $1 AND revoked_at IS NULL ORDER BY seat_index FOR SHARE",
    "sqlite": "SELECT actor_id, seat_kind, ai_level FROM match_seats WHERE match_id = $1 AND revoked_at IS NULL ORDER BY seat_index",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:459",
    "postgres": "SELECT m.id AS match_id, m.room_id, m.game_id, m.revision, m.lifecycle,\n                ms.actor_id, m.created_at,\n                to_char(m.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS cursor_time\n           FROM match_seats ms JOIN matches m ON m.id = ms.match_id\n           JOIN room_members rm ON rm.room_id = m.room_id AND rm.player_id = ms.player_id\n          WHERE ms.player_id = $1 AND ms.revoked_at IS NULL AND rm.active AND rm.role <> 'viewer'\n            AND ($2::timestamptz IS NULL OR (m.created_at, m.id) < ($2::timestamptz, $3::uuid))\n          ORDER BY m.created_at DESC, m.id DESC LIMIT $4\n          FOR SHARE OF m, ms, rm",
    "sqlite": "SELECT m.id AS match_id, m.room_id, m.game_id, m.revision, m.lifecycle, ms.actor_id, m.created_at, m.created_at AS cursor_time FROM match_seats ms JOIN matches m ON m.id = ms.match_id JOIN room_members rm ON rm.room_id = m.room_id AND rm.player_id = ms.player_id WHERE ms.player_id = $1 AND ms.revoked_at IS NULL AND rm.active AND rm.role <> 'viewer' AND ($2 IS NULL OR (m.created_at, m.id) < ($2, $3)) ORDER BY m.created_at DESC, m.id DESC LIMIT $4",
    "timestampParameters": [
      2
    ],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:501",
    "postgres": "INSERT INTO match_events (match_id, revision, ordinal, event_kind, canonical_event)\n         VALUES ($1, $2, 0, 'system', $3::jsonb)",
    "sqlite": "INSERT INTO match_events (match_id, revision, ordinal, event_kind, canonical_event) VALUES ($1, $2, 0, 'system', $3)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:534",
    "postgres": "UPDATE matches SET canonical_state = $2::jsonb, revision = $3, lifecycle = $4::varchar,\n              outcome = $5::jsonb, completed_at = CASE WHEN $4::varchar = 'completed' THEN clock_timestamp() ELSE NULL END,\n              draw_offered_by = NULL, draw_accepted_by = '[]'::jsonb\n            WHERE id = $1",
    "sqlite": "UPDATE matches SET canonical_state = $2, revision = $3, lifecycle = $4, outcome = $5, completed_at = CASE WHEN $4 = 'completed' THEN clock_timestamp() ELSE NULL END, draw_offered_by = NULL, draw_accepted_by = '[]' WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:543",
    "postgres": "INSERT INTO match_events (match_id, revision, ordinal, event_kind, canonical_event)\n             VALUES ($1, $2, $3, 'module', $4::jsonb)",
    "sqlite": "INSERT INTO match_events (match_id, revision, ordinal, event_kind, canonical_event) VALUES ($1, $2, $3, 'module', $4)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:562",
    "postgres": "UPDATE matches SET revision = $2, lifecycle = 'completed', outcome = $3::jsonb,\n            completed_at = clock_timestamp(), draw_offered_by = NULL, draw_accepted_by = '[]'::jsonb\n          WHERE id = $1",
    "sqlite": "UPDATE matches SET revision = $2, lifecycle = 'completed', outcome = $3, completed_at = clock_timestamp(), draw_offered_by = NULL, draw_accepted_by = '[]' WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:580",
    "postgres": "UPDATE matches SET revision = $2, draw_offered_by = $3, draw_accepted_by = $4::jsonb WHERE id = $1",
    "sqlite": "UPDATE matches SET revision = $2, draw_offered_by = $3, draw_accepted_by = $4 WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:593",
    "postgres": "UPDATE matches SET revision = $2, draw_accepted_by = $3::jsonb WHERE id = $1",
    "sqlite": "UPDATE matches SET revision = $2, draw_accepted_by = $3 WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:601",
    "postgres": "UPDATE matches SET revision = $2, lifecycle = 'completed', outcome = $3::jsonb,\n              completed_at = clock_timestamp(), draw_offered_by = NULL, draw_accepted_by = '[]'::jsonb\n            WHERE id = $1",
    "sqlite": "UPDATE matches SET revision = $2, lifecycle = 'completed', outcome = $3, completed_at = clock_timestamp(), draw_offered_by = NULL, draw_accepted_by = '[]' WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:610",
    "postgres": "UPDATE matches SET revision = $2, draw_offered_by = NULL, draw_accepted_by = '[]'::jsonb WHERE id = $1",
    "sqlite": "UPDATE matches SET revision = $2, draw_offered_by = NULL, draw_accepted_by = '[]' WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:625",
    "postgres": "UPDATE matches SET revision = $2 WHERE id = $1",
    "sqlite": "UPDATE matches SET revision = $2 WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:628",
    "postgres": "UPDATE matches SET revision = $2, rematch_offered_by = $3, rematch_swap_seats = $4, rematch_accepted_by = $5::jsonb\n          WHERE id = $1",
    "sqlite": "UPDATE matches SET revision = $2, rematch_offered_by = $3, rematch_swap_seats = $4, rematch_accepted_by = $5 WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:638",
    "postgres": "UPDATE matches SET revision = $2, rematch_offered_by = NULL, rematch_swap_seats = false, rematch_accepted_by = '[]'::jsonb\n          WHERE id = $1",
    "sqlite": "UPDATE matches SET revision = $2, rematch_offered_by = NULL, rematch_swap_seats = false, rematch_accepted_by = '[]' WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:648",
    "postgres": "UPDATE matches SET revision = $2, rematch_accepted_by = $3::jsonb WHERE id = $1",
    "sqlite": "UPDATE matches SET revision = $2, rematch_accepted_by = $3 WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:653",
    "postgres": "UPDATE matches SET revision = $2, rematch_offered_by = NULL, rematch_swap_seats = false, rematch_accepted_by = '[]'::jsonb\n        WHERE id = $1",
    "sqlite": "UPDATE matches SET revision = $2, rematch_offered_by = NULL, rematch_swap_seats = false, rematch_accepted_by = '[]' WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:664",
    "postgres": "SELECT actor_id, player_id, seat_index, seat_kind FROM match_seats\n        WHERE match_id = $1 AND revoked_at IS NULL ORDER BY seat_index FOR SHARE",
    "sqlite": "SELECT actor_id, player_id, seat_index, seat_kind FROM match_seats WHERE match_id = $1 AND revoked_at IS NULL ORDER BY seat_index",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:676",
    "postgres": "SELECT ms.actor_id, ms.player_id, ms.seat_index, ms.seat_kind, ms.ai_level,\n              ms.revoked_at, rm.active, rm.role, rm.joined_at\n         FROM match_seats ms\n         LEFT JOIN room_members rm ON rm.room_id = $2 AND rm.player_id = ms.player_id\n        WHERE ms.match_id = $1 ORDER BY ms.seat_index",
    "sqlite": "SELECT ms.actor_id, ms.player_id, ms.seat_index, ms.seat_kind, ms.ai_level, ms.revoked_at, rm.active, rm.role, rm.joined_at FROM match_seats ms LEFT JOIN room_members rm ON rm.room_id = $2 AND rm.player_id = ms.player_id WHERE ms.match_id = $1 ORDER BY ms.seat_index",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:699",
    "postgres": "SELECT settings, host_player_id, min_seats, max_seats, max_members\n         FROM rooms WHERE id = $1",
    "sqlite": "SELECT settings, host_player_id, min_seats, max_seats, max_members FROM rooms WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:732",
    "postgres": "INSERT INTO rooms\n        (id, code_hash, code_expires_at, game_id, settings, status, host_player_id,\n         min_seats, max_seats, max_members, started_at)\n       VALUES ($1, $2, clock_timestamp(), $3, $4::jsonb, 'started', $5, $6, $7, $8, clock_timestamp())",
    "sqlite": "INSERT INTO rooms (id, code_hash, code_expires_at, game_id, settings, status, host_player_id, min_seats, max_seats, max_members, started_at) VALUES ($1, $2, clock_timestamp(), $3, $4, 'started', $5, $6, $7, $8, clock_timestamp())",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:743",
    "postgres": "INSERT INTO room_members (room_id, player_id, role, ready)\n         VALUES ($1, $2, $3, true)",
    "sqlite": "INSERT INTO room_members (room_id, player_id, role, ready) VALUES ($1, $2, $3, true)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:750",
    "postgres": "INSERT INTO room_seats (room_id, seat_index, actor_id, player_id, seat_kind, ai_level)\n         VALUES ($1, $2, $3, $4, $5, $6)",
    "sqlite": "INSERT INTO room_seats (room_id, seat_index, actor_id, player_id, seat_kind, ai_level) VALUES ($1, $2, $3, $4, $5, $6)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:757",
    "postgres": "INSERT INTO matches\n        (id, room_id, game_id, module_version, rules_version, state_schema_version,\n         canonical_state, revision, lifecycle, outcome)\n       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 0, 'active', $8::jsonb)",
    "sqlite": "INSERT INTO matches (id, room_id, game_id, module_version, rules_version, state_schema_version, canonical_state, revision, lifecycle, outcome) VALUES ($1, $2, $3, $4, $5, $6, $7, 0, 'active', $8)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:766",
    "postgres": "INSERT INTO match_seats (match_id, seat_index, actor_id, player_id, seat_kind, ai_level)\n         VALUES ($1, $2, $3, $4, $5, $6)",
    "sqlite": "INSERT INTO match_seats (match_id, seat_index, actor_id, player_id, seat_kind, ai_level) VALUES ($1, $2, $3, $4, $5, $6)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:772",
    "postgres": "INSERT INTO match_events (match_id, revision, ordinal, event_kind, canonical_event)\n       VALUES ($1, 0, 0, 'system', $2::jsonb)",
    "sqlite": "INSERT INTO match_events (match_id, revision, ordinal, event_kind, canonical_event) VALUES ($1, 0, 0, 'system', $2)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:777",
    "postgres": "INSERT INTO rematch_links (original_match_id, rematch_match_id, swap_seats)\n       VALUES ($1, $2, $3)",
    "sqlite": "INSERT INTO rematch_links (original_match_id, rematch_match_id, swap_seats) VALUES ($1, $2, $3)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:786",
    "postgres": "SELECT m.id, m.room_id, m.game_id, m.module_version, m.rules_version, m.state_schema_version,\n              m.canonical_state, m.revision, m.lifecycle, m.outcome, m.draw_offered_by,\n              m.rematch_offered_by, m.rematch_swap_seats, m.draw_accepted_by, m.rematch_accepted_by, rl.rematch_match_id\n         FROM matches m LEFT JOIN rematch_links rl ON rl.original_match_id = m.id\n        WHERE m.id = $1 FOR UPDATE OF m",
    "sqlite": "SELECT m.id, m.room_id, m.game_id, m.module_version, m.rules_version, m.state_schema_version, m.canonical_state, m.revision, m.lifecycle, m.outcome, m.draw_offered_by, m.rematch_offered_by, m.rematch_swap_seats, m.draw_accepted_by, m.rematch_accepted_by, rl.rematch_match_id FROM matches m LEFT JOIN rematch_links rl ON rl.original_match_id = m.id WHERE m.id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:800",
    "postgres": "SELECT m.id, m.room_id, m.game_id, m.module_version, m.rules_version, m.state_schema_version,\n              m.canonical_state, m.revision, m.lifecycle, m.outcome, m.draw_offered_by,\n              m.rematch_offered_by, m.rematch_swap_seats, m.draw_accepted_by, m.rematch_accepted_by, rl.rematch_match_id\n         FROM matches m LEFT JOIN rematch_links rl ON rl.original_match_id = m.id\n        WHERE m.id = $1 FOR SHARE OF m",
    "sqlite": "SELECT m.id, m.room_id, m.game_id, m.module_version, m.rules_version, m.state_schema_version, m.canonical_state, m.revision, m.lifecycle, m.outcome, m.draw_offered_by, m.rematch_offered_by, m.rematch_swap_seats, m.draw_accepted_by, m.rematch_accepted_by, rl.rematch_match_id FROM matches m LEFT JOIN rematch_links rl ON rl.original_match_id = m.id WHERE m.id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:825",
    "postgres": "SELECT role FROM room_members WHERE room_id = $1 AND player_id = $2 AND active FOR SHARE",
    "sqlite": "SELECT role FROM room_members WHERE room_id = $1 AND player_id = $2 AND active",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:877",
    "postgres": "SELECT ai_level FROM match_seats\n        WHERE match_id = $1 AND actor_id = $2 AND revoked_at IS NULL AND seat_kind = 'computer'\n        FOR SHARE",
    "sqlite": "SELECT ai_level FROM match_seats WHERE match_id = $1 AND actor_id = $2 AND revoked_at IS NULL AND seat_kind = 'computer'",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:908",
    "postgres": "SELECT actor_id, revoked_at FROM match_seats\n        WHERE match_id = $1 AND player_id = $2 FOR SHARE",
    "sqlite": "SELECT actor_id, revoked_at FROM match_seats WHERE match_id = $1 AND player_id = $2",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:937",
    "postgres": "SELECT revision, ordinal, canonical_event FROM match_events\n        WHERE match_id = $1 AND event_kind = 'module' AND canonical_event->>'type' = ANY($2::text[])\n        ORDER BY revision DESC, ordinal DESC LIMIT $3",
    "sqlite": "SELECT revision, ordinal, canonical_event FROM match_events WHERE match_id = $1 AND event_kind = 'module' AND json_extract(canonical_event, '$.type') IN (SELECT value FROM json_each($2)) ORDER BY revision DESC, ordinal DESC LIMIT $3",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:958",
    "postgres": "SELECT revision, ordinal, event_kind, canonical_event\n         FROM match_events WHERE match_id = $1 AND revision > $2\n        ORDER BY revision, ordinal LIMIT $3",
    "sqlite": "SELECT revision, ordinal, event_kind, canonical_event FROM match_events WHERE match_id = $1 AND revision > $2 ORDER BY revision, ordinal LIMIT $3",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:986",
    "postgres": "INSERT INTO command_receipts\n        (match_id, actor_id, command_id, payload_hash, response, resulting_revision)\n       VALUES ($1, $2, $3, $4, $5::jsonb, $6)",
    "sqlite": "INSERT INTO command_receipts (match_id, actor_id, command_id, payload_hash, response, resulting_revision) VALUES ($1, $2, $3, $4, $5, $6)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "coordinator:1003",
    "postgres": "INSERT INTO bot_advance_receipts\n        (match_id, requested_by_player_id, command_id, payload_hash, response, resulting_revision)\n       VALUES ($1, $2, $3, $4, $5::jsonb, $6)",
    "sqlite": "INSERT INTO bot_advance_receipts (match_id, requested_by_player_id, command_id, payload_hash, response, resulting_revision) VALUES ($1, $2, $3, $4, $5, $6)",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "pairing-requests:74",
    "postgres": "SELECT pg_advisory_xact_lock(1279742034, 1)",
    "sqlite": "SELECT 1 AS pg_advisory_xact_lock",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "pairing-requests:77",
    "postgres": "DELETE FROM pairing_requests WHERE\n        (device_id IS NULL AND expires_at <= clock_timestamp())\n        OR expires_at + interval '300 seconds' <= clock_timestamp()",
    "sqlite": "DELETE FROM pairing_requests WHERE (device_id IS NULL AND expires_at <= clock_timestamp()) OR add_seconds(expires_at, 300) <= clock_timestamp()",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "pairing-requests:80",
    "postgres": "SELECT source_hash, comparison_code FROM pairing_requests",
    "sqlite": "SELECT source_hash, comparison_code FROM pairing_requests",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "pairing-requests:96",
    "postgres": "INSERT INTO pairing_requests (id, proof_hash, source_hash, display_name, device_label, comparison_code, status, expires_at)\n         VALUES ($1, $2, $3, $4, $5, $6, 'pending', date_trunc('milliseconds', clock_timestamp()) + interval '300 seconds')\n         RETURNING *, false AS expired",
    "sqlite": "INSERT INTO pairing_requests (id, proof_hash, source_hash, display_name, device_label, comparison_code, status, expires_at) VALUES ($1, $2, $3, $4, $5, $6, 'pending', add_seconds(clock_timestamp(), 300)) RETURNING *, false AS expired",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "pairing-requests:111",
    "postgres": "SELECT *, expires_at <= clock_timestamp() AS expired,\n         expires_at + interval '300 seconds' <= clock_timestamp() AS cleanup_expired\n       FROM pairing_requests WHERE id = $1 FOR UPDATE",
    "sqlite": "SELECT *, expires_at <= clock_timestamp() AS expired, add_seconds(expires_at, 300) <= clock_timestamp() AS cleanup_expired FROM pairing_requests WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "pairing-requests:130",
    "postgres": "SELECT *, false AS expired FROM pairing_requests WHERE status = 'pending' AND expires_at > clock_timestamp()\n       ORDER BY created_at, id LIMIT 64",
    "sqlite": "SELECT *, false AS expired FROM pairing_requests WHERE status = 'pending' AND expires_at > clock_timestamp() ORDER BY created_at, id LIMIT 64",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "pairing-requests:143",
    "postgres": "SELECT *, expires_at <= clock_timestamp() AS expired FROM pairing_requests WHERE id = $1 FOR UPDATE",
    "sqlite": "SELECT *, expires_at <= clock_timestamp() AS expired FROM pairing_requests WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "pairing-requests:153",
    "postgres": "UPDATE pairing_requests SET status = $2 WHERE id = $1",
    "sqlite": "UPDATE pairing_requests SET status = $2 WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "pairing-requests:164",
    "postgres": "UPDATE pairing_requests SET status = 'completed', device_id = $2 WHERE id = $1",
    "sqlite": "UPDATE pairing_requests SET status = 'completed', device_id = $2 WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "pairing-requests:175",
    "postgres": "UPDATE devices SET revoked_at = COALESCE(revoked_at, clock_timestamp()) WHERE id = $1",
    "sqlite": "UPDATE devices SET revoked_at = COALESCE(revoked_at, clock_timestamp()) WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "pairing-requests:176",
    "postgres": "UPDATE sessions SET revoked_at = COALESCE(revoked_at, clock_timestamp()) WHERE device_id = $1",
    "sqlite": "UPDATE sessions SET revoked_at = COALESCE(revoked_at, clock_timestamp()) WHERE device_id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "pairing-requests:178",
    "postgres": "UPDATE pairing_requests SET status = 'cancelled' WHERE id = $1",
    "sqlite": "UPDATE pairing_requests SET status = 'cancelled' WHERE id = $1",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "device-status:45",
    "postgres": "SELECT d.id, d.label, p.display_name, d.revoked_at IS NOT NULL AS revoked, d.last_seen_at,\n            ARRAY(SELECT s.id::text FROM sessions s\n                   WHERE s.device_id = d.id AND s.id = ANY($1::uuid[])\n                     AND s.revoked_at IS NULL AND s.expires_at > clock_timestamp()\n                     AND d.revoked_at IS NULL) AS current_sessions\n       FROM devices d JOIN players p ON p.id = d.player_id\n      ORDER BY (d.id = ANY($3::uuid[])) DESC, d.created_at, d.id LIMIT $2",
    "sqlite": "SELECT d.id, d.label, p.display_name, d.revoked_at IS NOT NULL AS revoked, d.last_seen_at, (SELECT json_group_array(s.id) FROM sessions s WHERE s.device_id = d.id AND s.id IN (SELECT value FROM json_each($1)) AND s.revoked_at IS NULL AND s.expires_at > clock_timestamp() AND d.revoked_at IS NULL) AS current_sessions FROM devices d JOIN players p ON p.id = d.player_id ORDER BY (d.id IN (SELECT value FROM json_each($3))) DESC, d.created_at, d.id LIMIT $2",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "device-status:119",
    "postgres": "UPDATE devices d SET last_seen_at = GREATEST(d.last_seen_at, recent.last_seen_at)\n       FROM (SELECT s.device_id, MAX(a.seen_at) AS last_seen_at\n               FROM unnest($1::uuid[], $2::timestamptz[]) AS a(session_id, seen_at)\n               JOIN sessions s ON s.id = a.session_id\n              WHERE s.revoked_at IS NULL AND s.expires_at > clock_timestamp()\n              GROUP BY s.device_id) AS recent\n      WHERE d.id = recent.device_id AND d.revoked_at IS NULL",
    "sqlite": "UPDATE devices AS d SET last_seen_at = MAX(d.last_seen_at, recent.last_seen_at) FROM (SELECT s.device_id, MAX(times.value) AS last_seen_at FROM json_each($1) ids JOIN json_each($2) times ON ids.key = times.key JOIN sessions s ON s.id = ids.value WHERE s.revoked_at IS NULL AND s.expires_at > clock_timestamp() GROUP BY s.device_id) AS recent WHERE d.id = recent.device_id AND d.revoked_at IS NULL",
    "timestampParameters": [],
    "timestampArrayParameters": [
      2
    ]
  },
  {
    "source": "database:25",
    "postgres": "COMMIT",
    "sqlite": "COMMIT",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "database:33",
    "postgres": "ROLLBACK",
    "sqlite": "ROLLBACK",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "database:82",
    "postgres": "\n      SELECT\n        NOT pg_is_in_recovery()\n          AND current_setting('transaction_read_only') = 'off'\n          AND current_setting('default_transaction_read_only') = 'off' AS writable_primary,\n        ARRAY(SELECT name FROM public.server_schema_migrations ORDER BY name) AS migrations,\n        ARRAY(\n          SELECT relation FROM unnest($1::text[]) relation\n          WHERE to_regclass('public.' || relation) IS NOT NULL\n          ORDER BY relation\n        ) AS relations\n    ",
    "sqlite": "SELECT 1 AS writable_primary, (SELECT json_group_array(name) FROM (SELECT name FROM server_schema_migrations ORDER BY name)) AS migrations, (SELECT json_group_array(value) FROM (SELECT value FROM json_each($1) WHERE value IN (SELECT name FROM sqlite_master WHERE type = 'table') ORDER BY value)) AS relations",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "transaction boundary",
    "postgres": "BEGIN ISOLATION LEVEL READ COMMITTED",
    "sqlite": "BEGIN IMMEDIATE",
    "timestampParameters": [],
    "timestampArrayParameters": []
  },
  {
    "source": "transaction boundary",
    "postgres": "BEGIN ISOLATION LEVEL SERIALIZABLE",
    "sqlite": "BEGIN IMMEDIATE",
    "timestampParameters": [],
    "timestampArrayParameters": []
  }
] as const;
