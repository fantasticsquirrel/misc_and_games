import type { JsonValue } from '@little-game-hub/game-core';
import { BATTLESHIP_GAME_ID, normalizeBattleshipSettings } from '@little-game-hub/game-battleship';
import type { DatabasePool as Pool, DatabaseClient as PoolClient } from './database-types.js';
import { transaction } from './database.js';
import { DISCOVERY_PAGE_SIZE, validateDiscoveryCursor, type DiscoveryCursor } from './discovery.js';
import { DomainError } from './errors.js';
import { newCaptureRoomSettings, requireCaptureMapSupport, type SupportedCaptureMaps } from './map-compatibility.js';
import { IdentityService } from './identity.js';
import { authoritativeGameSettings, GameRegistry } from './modules.js';
import {
  createRoomCode,
  normalizeRoomCode,
  randomId,
  secureRandom,
  validRoomCode,
  type SecretHasher,
} from './security.js';

// Reserve expired/closed codes too: an old invitation must never open another room.
export const ROOM_CODE_ALLOCATION_ATTEMPTS = 32;

export type RoomRole = 'host' | 'member' | 'viewer';
export type RoomJoinMode = 'player' | 'viewer';

export interface RoomView {
  readonly id: string;
  readonly gameId: string;
  readonly status: 'lobby' | 'started' | 'closed';
  readonly hostPlayerId: string;
  readonly members: readonly {
    readonly playerId: string;
    readonly displayName: string;
    readonly role: RoomRole;
    readonly ready: boolean;
    readonly seatIndex: number | null;
    readonly actorId: string | null;
  }[];
  readonly seats: readonly {
    readonly seatIndex: number;
    readonly actorId: string;
    readonly kind: 'human' | 'computer';
    readonly playerId: string | null;
    readonly displayName: string;
    readonly ready: boolean;
    readonly aiLevel: 1 | 2 | 3 | 4 | 5 | null;
  }[];
  readonly minSeats: number;
  readonly maxSeats: number;
  readonly matchId?: string;
}

export interface CreatedRoom {
  readonly room: RoomView;
  /** Admission only: this code grants no identity, seat, or action authority. */
  readonly roomCode: string;
}

export interface LeaveRoomResult {
  readonly left: true;
  readonly roomId: string;
  readonly roomStatus: 'lobby' | 'started' | 'closed';
  readonly hostPlayerId: string | null;
}

export class LobbyService {
  constructor(
    readonly pool: Pool,
    readonly identities: IdentityService,
    readonly registry: GameRegistry,
    readonly hasher: SecretHasher,
    readonly roomCodeTtlMs = 8 * 60 * 60 * 1_000,
    private readonly generateRoomCode: () => string = createRoomCode,
  ) {
    if (roomCodeTtlMs < 60_000 || roomCodeTtlMs > 24 * 60 * 60 * 1_000) throw new Error('Invalid room-code TTL');
  }

  async createRoom(sessionToken: string, gameId: string, settings: JsonValue, supportedMaps: SupportedCaptureMaps = []): Promise<CreatedRoom> {
    const module = this.registry.get(gameId);
    const candidateSettings = authoritativeGameSettings(module, newCaptureRoomSettings(gameId, settings) as JsonValue);
    const authoritativeSettings = gameId === BATTLESHIP_GAME_ID
      ? normalizeBattleshipSettings(candidateSettings) : candidateSettings;
    if (authoritativeSettings === null) throw new DomainError('invalid-game-settings', 400);
    requireCaptureMapSupport(gameId, authoritativeSettings, supportedMaps);
    const roomId = randomId();
    const roomCode = await transaction(this.pool, async client => {
      const session = await this.identities.lockSession(client, sessionToken);
      let allocatedCode: string | undefined;
      for (let attempt = 0; attempt < ROOM_CODE_ALLOCATION_ATTEMPTS; attempt += 1) {
        const candidate = this.generateRoomCode();
        if (!/^[A-HJ-NP-Z2-9]{4}$/.test(candidate)) throw new Error('Invalid generated room code');
        // The host database's UNIQUE(code_hash), not a racy preflight SELECT,
        // arbitrates concurrent reservations. DO NOTHING keeps this transaction usable.
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO rooms
            (id, code_hash, code_expires_at, game_id, settings, status, host_player_id, min_seats, max_seats, max_members)
           VALUES ($1, $2, $3, $4, $5::jsonb, 'lobby', $6, $7, $8, $9)
           ON CONFLICT (code_hash) DO NOTHING RETURNING id`,
          [
            roomId,
            this.hasher.hash('room', candidate),
            new Date(Date.now() + this.roomCodeTtlMs),
            gameId,
            JSON.stringify(authoritativeSettings),
            session.playerId,
            module.manifest.playerCount.min,
            module.manifest.playerCount.max,
            Math.min(24, module.manifest.playerCount.max + (module.manifest.spectatorPolicy === 'allowed' ? 8 : 0)),
          ],
        );
        if (inserted.rows.length === 1) { allocatedCode = candidate; break; }
      }
      if (!allocatedCode) throw new DomainError('room-code-unavailable', 503);
      await client.query(
        `INSERT INTO room_members (room_id, player_id, role) VALUES ($1, $2, 'host')`,
        [roomId, session.playerId],
      );
      await this.identities.assertSessionCurrent(client, session.sessionId);
      return allocatedCode;
    });
    return { roomCode, room: await this.getRoom(sessionToken, roomId, supportedMaps) };
  }

  async joinRoom(sessionToken: string, roomCode: string, mode: RoomJoinMode = 'player', supportedMaps: SupportedCaptureMaps = []): Promise<RoomView> {
    if (mode !== 'player' && mode !== 'viewer') throw new DomainError('invalid-request', 400);
    roomCode = normalizeRoomCode(roomCode);
    if (!validRoomCode(roomCode)) throw new DomainError('invalid-room-code', 404);
    const roomId = await transaction(this.pool, async client => {
      const session = await this.identities.lockSession(client, sessionToken);
      const result = await client.query<{
        id: string; status: string; expired: boolean; max_members: number; max_seats: number; game_id: string; settings: JsonValue;
      }>(
        `SELECT id, status, max_members, max_seats, game_id, settings, code_expires_at <= clock_timestamp() AS expired
           FROM rooms WHERE code_hash = $1 FOR UPDATE`,
        [this.hasher.hash('room', roomCode)],
      );
      const room = result.rows[0];
      if (!room) throw new DomainError('invalid-room-code', 404);
      if (room.expired) throw new DomainError('room-code-expired', 410);
      if (room.status === 'closed') throw new DomainError('room-not-joinable', 409);
      requireCaptureMapSupport(room.game_id, room.settings, supportedMaps);
      if (mode === 'viewer' && this.registry.get(room.game_id).manifest.spectatorPolicy !== 'allowed') {
        throw new DomainError('spectating-forbidden', 403);
      }
      const existing = await client.query<{ active: boolean; role: RoomRole }>(
        'SELECT active, role FROM room_members WHERE room_id = $1 AND player_id = $2 FOR UPDATE',
        [room.id, session.playerId],
      );
      if (existing.rows[0]?.active) {
        if ((existing.rows[0].role === 'viewer') !== (mode === 'viewer')) {
          throw new DomainError('membership-mode-conflict', 409);
        }
        if (mode === 'player' && room.status !== 'lobby') throw new DomainError('room-not-joinable', 409);
        await this.identities.assertSessionCurrent(client, session.sessionId);
        return room.id;
      }
      if (mode === 'player' && room.status !== 'lobby') throw new DomainError('room-not-joinable', 409);
      const count = await client.query<{ count: string; viewers: string }>(
        "SELECT count(*)::text AS count, count(*) FILTER (WHERE role = 'viewer')::text AS viewers FROM room_members WHERE room_id = $1 AND active",
        [room.id],
      );
      if (Number(count.rows[0]?.count ?? 0) >= room.max_members) throw new DomainError('room-capacity-reached', 409);
      if (mode === 'viewer' && Number(count.rows[0]?.viewers ?? 0) >= room.max_members - room.max_seats) {
        throw new DomainError('room-capacity-reached', 409);
      }
      await client.query(
        `INSERT INTO room_members (room_id, player_id, role, active, ready)
         VALUES ($1, $2, $3, true, false)
         ON CONFLICT (room_id, player_id) DO UPDATE
           SET active = true, ready = false, role = EXCLUDED.role, left_at = NULL, leave_result = NULL,
               membership_generation = room_members.membership_generation + 1`,
        [room.id, session.playerId, mode === 'viewer' ? 'viewer' : 'member'],
      );
      await this.identities.assertSessionCurrent(client, session.sessionId);
      return room.id;
    });
    return this.getRoom(sessionToken, roomId, supportedMaps);
  }

  /** Explicitly continue watching a committed rematch; this never transfers a player seat. */
  async watchRematch(sessionToken: string, sourceMatchId: string, supportedMaps: SupportedCaptureMaps = []): Promise<RoomView> {
    const roomId = await transaction(this.pool, async client => {
      const session = await this.identities.lockSession(client, sessionToken);
      const source = await client.query<{ room_id: string }>('SELECT room_id FROM matches WHERE id = $1', [sourceMatchId]);
      if (!source.rows[0]) throw new DomainError('match-not-found', 404);
      // Match room identity is immutable. Follow leave's room -> match -> membership
      // order, then lock the later rematch room. SHARE on the source blocks leave
      // without conflicting with discovery's reverse-chronological SHARE locks.
      // Rematch creation never locks the original room.
      await client.query('SELECT id FROM rooms WHERE id = $1 FOR SHARE', [source.rows[0].room_id]);
      const linked = await client.query<{ rematch_match_id: string | null }>(
        `SELECT rl.rematch_match_id FROM matches m LEFT JOIN rematch_links rl ON rl.original_match_id = m.id
          WHERE m.id = $1 FOR SHARE OF m`, [sourceMatchId],
      );
      const member = await client.query<{ active: boolean; role: RoomRole }>(
        'SELECT active, role FROM room_members WHERE room_id = $1 AND player_id = $2 FOR SHARE',
        [source.rows[0].room_id, session.playerId],
      );
      if (!member.rows[0]?.active) throw new DomainError('membership-required', 403);
      if (member.rows[0].role !== 'viewer') throw new DomainError('membership-mode-conflict', 409);
      const rematchId = linked.rows[0]?.rematch_match_id;
      if (!rematchId) throw new DomainError('rematch-unavailable', 409);
      const target = await client.query<{ id: string; status: string; game_id: string; max_members: number; max_seats: number; settings: JsonValue }>(
        `SELECT r.id, r.status, r.game_id, r.max_members, r.max_seats, r.settings FROM rooms r JOIN matches m ON m.room_id = r.id
          WHERE m.id = $1 FOR UPDATE OF r`, [rematchId],
      );
      const room = target.rows[0];
      if (!room || room.status === 'closed') throw new DomainError('room-not-joinable', 409);
      requireCaptureMapSupport(room.game_id, room.settings, supportedMaps);
      if (this.registry.get(room.game_id).manifest.spectatorPolicy !== 'allowed') throw new DomainError('spectating-forbidden', 403);
      const existing = await client.query<{ active: boolean; role: RoomRole }>(
        'SELECT active, role FROM room_members WHERE room_id = $1 AND player_id = $2 FOR UPDATE',
        [room.id, session.playerId],
      );
      if (existing.rows[0]?.active) {
        if (existing.rows[0].role !== 'viewer') throw new DomainError('membership-mode-conflict', 409);
        await this.identities.assertSessionCurrent(client, session.sessionId);
        return room.id;
      }
      const count = await client.query<{ count: string; viewers: string }>(
        "SELECT count(*)::text AS count, count(*) FILTER (WHERE role = 'viewer')::text AS viewers FROM room_members WHERE room_id = $1 AND active", [room.id],
      );
      if (Number(count.rows[0]?.count ?? 0) >= room.max_members) throw new DomainError('room-capacity-reached', 409);
      if (Number(count.rows[0]?.viewers ?? 0) >= room.max_members - room.max_seats) {
        throw new DomainError('room-capacity-reached', 409);
      }
      await client.query(
        `INSERT INTO room_members (room_id, player_id, role, active, ready)
         VALUES ($1, $2, 'viewer', true, false)
         ON CONFLICT (room_id, player_id) DO UPDATE
           SET active = true, ready = false, role = 'viewer', left_at = NULL, leave_result = NULL,
               membership_generation = room_members.membership_generation + 1`,
        [room.id, session.playerId],
      );
      await this.identities.assertSessionCurrent(client, session.sessionId);
      return room.id;
    });
    return this.getRoom(sessionToken, roomId, supportedMaps);
  }

  async claimSeat(sessionToken: string, roomId: string, seatIndex: number, supportedMaps: SupportedCaptureMaps = []): Promise<RoomView> {
    if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= 16) throw new DomainError('seat-out-of-range', 400);
    await transaction(this.pool, async client => {
      const session = await this.identities.lockSession(client, sessionToken);
      const room = await this.#lockLobby(client, roomId, supportedMaps);
      await this.#lockMembership(client, roomId, session.playerId);
      if (seatIndex >= room.max_seats) throw new DomainError('seat-out-of-range', 400);
      const ownSeat = await client.query<{ seat_index: number }>(
        'SELECT seat_index FROM room_seats WHERE room_id = $1 AND player_id = $2 FOR UPDATE',
        [roomId, session.playerId],
      );
      if (ownSeat.rows[0]) {
        if (ownSeat.rows[0].seat_index !== seatIndex) throw new DomainError('already-seated', 409);
      } else {
        const occupied = await client.query(
          'SELECT player_id, seat_kind FROM room_seats WHERE room_id = $1 AND seat_index = $2 FOR UPDATE',
          [roomId, seatIndex],
        );
        if (occupied.rowCount) throw new DomainError('seat-occupied', 409);
        await client.query(
          `INSERT INTO room_seats (room_id, seat_index, actor_id, player_id, seat_kind, ai_level)
           VALUES ($1, $2, $3, $4, 'human', NULL)`,
          [roomId, seatIndex, `seat_${seatIndex + 1}`, session.playerId],
        );
      }
      await client.query(
        'UPDATE room_members SET ready = false WHERE room_id = $1 AND player_id = $2',
        [roomId, session.playerId],
      );
      await this.identities.assertSessionCurrent(client, session.sessionId);
    });
    return this.getRoom(sessionToken, roomId, supportedMaps);
  }

  async setComputerSeat(
    sessionToken: string,
    roomId: string,
    seatIndex: number,
    level: 1 | 2 | 3 | 4 | 5 | null,
    supportedMaps: SupportedCaptureMaps = [],
  ): Promise<RoomView> {
    if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= 16
      || !(level === null || (Number.isInteger(level) && level >= 1 && level <= 5))) {
      throw new DomainError('seat-out-of-range', 400);
    }
    await transaction(this.pool, async client => {
      const session = await this.identities.lockSession(client, sessionToken);
      const room = await this.#lockLobby(client, roomId, supportedMaps);
      await this.#lockMembership(client, roomId, session.playerId);
      if (room.host_player_id !== session.playerId) throw new DomainError('host-required', 403);
      if (seatIndex >= room.max_seats) throw new DomainError('seat-out-of-range', 400);
      const module = this.registry.get(room.game_id);
      if (!module.manifest.clientCapabilities.includes('computer-seats')) {
        throw new DomainError('computer-seats-not-supported', 409);
      }
      const existing = await client.query<{ seat_kind: 'human' | 'computer' }>(
        'SELECT seat_kind FROM room_seats WHERE room_id = $1 AND seat_index = $2 FOR UPDATE',
        [roomId, seatIndex],
      );
      if (existing.rows[0]?.seat_kind === 'human') throw new DomainError('seat-occupied', 409);
      if (level === null) {
        await client.query(
          "DELETE FROM room_seats WHERE room_id = $1 AND seat_index = $2 AND seat_kind = 'computer'",
          [roomId, seatIndex],
        );
      } else {
        await client.query(
          `INSERT INTO room_seats (room_id, seat_index, actor_id, player_id, seat_kind, ai_level)
           VALUES ($1, $2, $3, NULL, 'computer', $4)
           ON CONFLICT (room_id, seat_index) DO UPDATE
             SET actor_id = EXCLUDED.actor_id, player_id = NULL, seat_kind = 'computer', ai_level = EXCLUDED.ai_level`,
          [roomId, seatIndex, `seat_${seatIndex + 1}`, level],
        );
      }
      await this.identities.assertSessionCurrent(client, session.sessionId);
    });
    return this.getRoom(sessionToken, roomId, supportedMaps);
  }

  async setReady(sessionToken: string, roomId: string, ready: boolean, supportedMaps: SupportedCaptureMaps = []): Promise<RoomView> {
    await transaction(this.pool, async client => {
      const session = await this.identities.lockSession(client, sessionToken);
      await this.#lockLobby(client, roomId, supportedMaps);
      await this.#lockMembership(client, roomId, session.playerId);
      const seat = await client.query(
        'SELECT 1 FROM room_seats WHERE room_id = $1 AND player_id = $2 FOR SHARE',
        [roomId, session.playerId],
      );
      if (!seat.rowCount) throw new DomainError('seat-required', 409);
      await client.query(
        'UPDATE room_members SET ready = $3 WHERE room_id = $1 AND player_id = $2',
        [roomId, session.playerId, ready],
      );
      await this.identities.assertSessionCurrent(client, session.sessionId);
    });
    return this.getRoom(sessionToken, roomId, supportedMaps);
  }

  async startMatch(sessionToken: string, roomId: string, supportedMaps: SupportedCaptureMaps = []): Promise<{ readonly matchId: string; readonly revision: 0 }> {
    return transaction(this.pool, async client => {
      const session = await this.identities.lockSession(client, sessionToken);
      const room = await this.#lockLobby(client, roomId, supportedMaps);
      await this.#lockMembership(client, roomId, session.playerId);
      if (room.host_player_id !== session.playerId) throw new DomainError('host-required', 403);
      const seats = await client.query<{
        seat_index: number; actor_id: string; player_id: string | null; seat_kind: 'human' | 'computer';
        ai_level: 1 | 2 | 3 | 4 | 5 | null; ready: boolean | null; active: boolean | null; role: RoomRole | null;
      }>(
        `SELECT s.seat_index, s.actor_id, s.player_id, s.seat_kind, s.ai_level, m.ready, m.active, m.role
           FROM room_seats s LEFT JOIN room_members m ON m.room_id = s.room_id AND m.player_id = s.player_id
          WHERE s.room_id = $1 ORDER BY s.seat_index FOR UPDATE OF s`,
        [roomId],
      );
      if (seats.rowCount === null || seats.rowCount < room.min_seats || seats.rowCount > room.max_seats
        || !seats.rows.some(seat => seat.seat_kind === 'human')
        || seats.rows.some(seat => seat.seat_kind === 'human' ? !seat.active || !seat.ready || !seat.player_id || seat.role === 'viewer' : seat.ai_level === null)) {
        throw new DomainError('players-not-ready', 409);
      }

      const module = this.registry.get(room.game_id);
      let state: unknown;
      try {
        state = module.createGame(
          authoritativeGameSettings(module, room.settings),
          seats.rows.map(seat => seat.actor_id),
          { random: secureRandom },
        );
      } catch {
        throw new DomainError('invalid-game-settings', 400);
      }
      const valid = module.validateState(state);
      if (!valid.valid) throw new DomainError('invalid-game-settings', 400);
      const canonical = module.serializeState(valid.state);
      const outcome = module.getOutcome(valid.state);
      if (outcome.status !== 'ongoing') throw new DomainError('invalid-game-settings', 400);
      const matchId = randomId();
      await client.query(
        `INSERT INTO matches
          (id, room_id, game_id, module_version, rules_version, state_schema_version,
           canonical_state, revision, lifecycle, outcome)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 0, 'active', $8::jsonb)`,
        [
          matchId, roomId, room.game_id, module.manifest.moduleVersion, module.manifest.rulesVersion,
          module.manifest.stateSchemaVersion, JSON.stringify(canonical), JSON.stringify(outcome),
        ],
      );
      for (const seat of seats.rows) {
        await client.query(
          `INSERT INTO match_seats (match_id, seat_index, actor_id, player_id, seat_kind, ai_level)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [matchId, seat.seat_index, seat.actor_id, seat.player_id, seat.seat_kind, seat.ai_level],
        );
      }
      await client.query(
        `INSERT INTO match_events (match_id, revision, ordinal, event_kind, canonical_event)
         VALUES ($1, 0, 0, 'system', $2::jsonb)`,
        [matchId, JSON.stringify({ type: 'match.started' })],
      );
      await client.query(
        `UPDATE rooms SET status = 'started', started_at = clock_timestamp() WHERE id = $1`,
        [roomId],
      );
      await this.identities.assertSessionCurrent(client, session.sessionId);
      return { matchId, revision: 0 as const };
    });
  }

  /**
   * Explicit membership departure. Navigation and transport disconnect never call this.
   * Active actors must first resolve the match (normally by resigning), so an opponent
   * can never be left in an active match with a revoked seat.
   */
  async leaveRoom(sessionToken: string, roomId: string, commandId: string): Promise<LeaveRoomResult> {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(commandId)) throw new DomainError('invalid-request', 400);
    return transaction(this.pool, async client => {
      const session = await this.identities.lockSession(client, sessionToken);
      const roomResult = await client.query<{
        id: string; status: LeaveRoomResult['roomStatus']; host_player_id: string;
      }>('SELECT id, status, host_player_id FROM rooms WHERE id = $1 FOR UPDATE', [roomId]);
      const room = roomResult.rows[0];
      if (!room) throw new DomainError('room-not-found', 404);
      // Room-first serialization makes this recheck observe a concurrently started match.
      // Rematch acceptance never locks the original room, avoiding a room/match inversion.
      const matches = await client.query<{ id: string; lifecycle: 'active' | 'completed' | 'abandoned'; game_id: string; canonical_state: unknown; module_version: string; rules_version: string; state_schema_version: string }>(
        'SELECT id, lifecycle, game_id, canonical_state, module_version, rules_version, state_schema_version FROM matches WHERE room_id = $1 FOR UPDATE', [roomId],
      );
      const membership = await client.query<{
        active: boolean; role: RoomRole; leave_result: LeaveRoomResult | null; membership_generation: number;
      }>(
        'SELECT active, role, leave_result, membership_generation FROM room_members WHERE room_id = $1 AND player_id = $2 FOR UPDATE',
        [roomId, session.playerId],
      );
      const member = membership.rows[0];
      if (!member) throw new DomainError('membership-required', 403);
      const receipt = await client.query<{ response: LeaveRoomResult }>(
        `SELECT response FROM room_departure_receipts
          WHERE room_id = $1 AND player_id = $2 AND command_id = $3`,
        [roomId, session.playerId, commandId],
      );
      if (receipt.rows[0]) {
        await this.identities.assertSessionCurrent(client, session.sessionId);
        return receipt.rows[0].response;
      }
      if (!member.active) {
        if (!member.leave_result) throw new DomainError('membership-required', 403);
        await this.#insertLeaveReceipt(client, roomId, session.playerId, commandId, member.membership_generation, member.leave_result);
        await this.identities.assertSessionCurrent(client, session.sessionId);
        return member.leave_result;
      }

      // A viewer departure only changes that viewing membership and its receipt.
      // Historical seats must never make a rejoined viewer resign or affect a game.
      if (member.role === 'viewer') {
        const result: LeaveRoomResult = {
          left: true, roomId, roomStatus: room.status,
          hostPlayerId: room.status === 'closed' ? null : room.host_player_id,
        };
        await client.query(
          `UPDATE room_members SET active = false, ready = false, left_at = clock_timestamp(), leave_result = $3::jsonb
            WHERE room_id = $1 AND player_id = $2`,
          [roomId, session.playerId, JSON.stringify(result)],
        );
        await this.#insertLeaveReceipt(client, roomId, session.playerId, commandId, member.membership_generation, result);
        await this.identities.assertSessionCurrent(client, session.sessionId);
        return result;
      }

      for (const match of matches.rows.filter(candidate => candidate.lifecycle === 'active')) {
        const actor = await client.query<{ actor_id: string }>(
          `SELECT actor_id FROM match_seats
            WHERE match_id = $1 AND player_id = $2 AND revoked_at IS NULL FOR SHARE`,
          [match.id, session.playerId],
        );
        if (!actor.rows[0]) continue;
        const module = this.registry.get(match.game_id);
        if (module.manifest.moduleVersion !== match.module_version || module.manifest.rulesVersion !== match.rules_version
          || module.manifest.stateSchemaVersion !== match.state_schema_version) throw new Error('Pinned match module version is unavailable');
        const decoded = module.deserializeState(match.canonical_state);
        if (!decoded.valid) throw new Error('Persisted match state failed module validation');
        // Off-turn actors still participate. Only the module can establish that a
        // historical seat is eliminated/resigned and safe to revoke.
        if (module.isActorActive?.(decoded.state, actor.rows[0].actor_id) ?? true) {
          throw new DomainError('active-match-requires-resign', 409);
        }
      }

      await client.query('DELETE FROM room_seats WHERE room_id = $1 AND player_id = $2', [roomId, session.playerId]);
      await client.query(
        `UPDATE match_seats SET revoked_at = COALESCE(revoked_at, clock_timestamp())
          WHERE player_id = $2 AND match_id IN (SELECT id FROM matches WHERE room_id = $1)`,
        [roomId, session.playerId],
      );
      await client.query(
        `UPDATE room_members
            SET active = false, ready = false, role = 'member', left_at = clock_timestamp()
          WHERE room_id = $1 AND player_id = $2`,
        [roomId, session.playerId],
      );
      const remaining = await client.query<{ player_id: string }>(
        `SELECT player_id FROM room_members
          WHERE room_id = $1 AND active AND role <> 'viewer'
          ORDER BY joined_at, player_id
          LIMIT 1 FOR UPDATE`,
        [roomId],
      );
      let status = room.status;
      let hostPlayerId: string | null = room.host_player_id;
      if (!remaining.rows[0]) {
        status = 'closed';
        hostPlayerId = null;
        await client.query("UPDATE rooms SET status = 'closed' WHERE id = $1", [roomId]);
        // Closing the last participant's room also ends every viewing membership.
        // Keep a closed leave result so a viewer's later explicit Stop watching is
        // safe and idempotent rather than changing the room or host again.
        await client.query(
          `UPDATE room_members SET active = false, ready = false, left_at = clock_timestamp(), leave_result = $2::jsonb
            WHERE room_id = $1 AND active AND role = 'viewer'`,
          [roomId, JSON.stringify({ left: true, roomId, roomStatus: 'closed', hostPlayerId: null })],
        );
      } else if (room.host_player_id === session.playerId) {
        hostPlayerId = remaining.rows[0].player_id;
        await client.query('UPDATE rooms SET host_player_id = $2 WHERE id = $1', [roomId, hostPlayerId]);
        await client.query(
          `UPDATE room_members SET role = CASE WHEN player_id = $2 THEN 'host' ELSE 'member' END
            WHERE room_id = $1 AND active AND role <> 'viewer'`,
          [roomId, hostPlayerId],
        );
      }
      const result: LeaveRoomResult = { left: true, roomId, roomStatus: status, hostPlayerId };
      await client.query(
        'UPDATE room_members SET leave_result = $3::jsonb WHERE room_id = $1 AND player_id = $2',
        [roomId, session.playerId, JSON.stringify(result)],
      );
      await this.#insertLeaveReceipt(client, roomId, session.playerId, commandId, member.membership_generation, result);
      await this.identities.assertSessionCurrent(client, session.sessionId);
      return result;
    });
  }

  async #insertLeaveReceipt(
    client: PoolClient,
    roomId: string,
    playerId: string,
    commandId: string,
    membershipGeneration: number,
    result: LeaveRoomResult,
  ): Promise<void> {
    await client.query(
      `INSERT INTO room_departure_receipts
        (room_id, player_id, command_id, membership_generation, response)
       VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [roomId, playerId, commandId, membershipGeneration, JSON.stringify(result)],
    );
  }

  async listRooms(sessionToken: string, cursor?: DiscoveryCursor): Promise<{
    readonly rooms: readonly { readonly roomId: string; readonly gameId: string; readonly status: 'lobby' | 'started'; readonly role: RoomRole; readonly createdAt: string; readonly matchId?: string }[];
    readonly nextCursor: DiscoveryCursor | null;
  }> {
    validateDiscoveryCursor(cursor);
    return transaction(this.pool, async client => {
      const session = await this.identities.lockSession(client, sessionToken);
      const result = await client.query<{
        id: string; game_id: string; status: 'lobby' | 'started'; role: RoomRole; created_at: Date; cursor_time: string; match_id: string | null;
      }>(
        `SELECT r.id, r.game_id, r.status, rm.role, r.created_at, mt.id AS match_id,
                to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
           FROM rooms r JOIN room_members rm ON rm.room_id = r.id
           LEFT JOIN matches mt ON mt.room_id = r.id
          WHERE rm.player_id = $1 AND rm.active AND r.status IN ('lobby', 'started')
            AND ($2::timestamptz IS NULL OR (r.created_at, r.id) < ($2::timestamptz, $3::uuid))
          ORDER BY r.created_at DESC, r.id DESC LIMIT $4 FOR SHARE OF r, rm`,
        [session.playerId, cursor?.createdAt ?? null, cursor?.id ?? null, DISCOVERY_PAGE_SIZE + 1],
      );
      await this.identities.assertSessionCurrent(client, session.sessionId);
      const rows = result.rows.slice(0, DISCOVERY_PAGE_SIZE), last = rows.at(-1);
      return {
        rooms: rows.map(row => ({ roomId: row.id, gameId: row.game_id, status: row.status, role: row.role,
          createdAt: row.created_at.toISOString(), ...(row.match_id ? { matchId: row.match_id } : {}) })),
        nextCursor: result.rows.length > DISCOVERY_PAGE_SIZE && last ? { createdAt: last.cursor_time, id: last.id } : null,
      };
    });
  }

  async getRoom(sessionToken: string, roomId: string, supportedMaps: SupportedCaptureMaps = []): Promise<RoomView> {
    return transaction(this.pool, async client => {
      const session = await this.identities.lockSession(client, sessionToken);
      // Room mutations lock this row before membership/seats. Hold the matching
      // SHARE lock across every projection query so READ COMMITTED cannot mix
      // members from before a concurrent seat claim with seats from afterward.
      // Take it before membership to preserve the writer lock order.
      await client.query('SELECT id FROM rooms WHERE id = $1 FOR SHARE', [roomId]);
      const membership = await client.query(
        'SELECT 1 FROM room_members WHERE room_id = $1 AND player_id = $2 AND active FOR SHARE',
        [roomId, session.playerId],
      );
      if (!membership.rowCount) throw new DomainError('membership-required', 403);
      const view = await this.#roomView(client, roomId, supportedMaps);
      await this.identities.assertSessionCurrent(client, session.sessionId);
      return view;
    });
  }

  async #lockLobby(client: PoolClient, roomId: string, supportedMaps: SupportedCaptureMaps): Promise<{
    id: string; status: string; host_player_id: string; min_seats: number; max_seats: number;
    game_id: string; settings: JsonValue;
  }> {
    const result = await client.query<{
      id: string; status: string; host_player_id: string; min_seats: number; max_seats: number;
      game_id: string; settings: JsonValue;
    }>(
      `SELECT id, status, host_player_id, min_seats, max_seats, game_id, settings
         FROM rooms WHERE id = $1 FOR UPDATE`,
      [roomId],
    );
    const room = result.rows[0];
    if (!room) throw new DomainError('room-not-found', 404);
    if (room.status !== 'lobby') throw new DomainError('room-not-joinable', 409);
    requireCaptureMapSupport(room.game_id, room.settings, supportedMaps);
    return room;
  }

  async #lockMembership(client: PoolClient, roomId: string, playerId: string): Promise<void> {
    const result = await client.query<{ active: boolean; role: RoomRole }>(
      'SELECT active, role FROM room_members WHERE room_id = $1 AND player_id = $2 FOR SHARE',
      [roomId, playerId],
    );
    if (!result.rows[0]?.active) throw new DomainError('membership-required', 403);
    if (result.rows[0].role === 'viewer') throw new DomainError('viewer-read-only', 403);
  }

  async #roomView(client: PoolClient, roomId: string, supportedMaps: SupportedCaptureMaps): Promise<RoomView> {
    const roomResult = await client.query<{
      id: string; game_id: string; status: RoomView['status']; host_player_id: string;
      min_seats: number; max_seats: number; match_id: string | null; settings: JsonValue;
    }>(
      `SELECT r.id, r.game_id, r.status, r.host_player_id, r.min_seats, r.max_seats, r.settings, mt.id AS match_id
         FROM rooms r LEFT JOIN matches mt ON mt.room_id = r.id WHERE r.id = $1`,
      [roomId],
    );
    const room = roomResult.rows[0];
    if (!room) throw new DomainError('room-not-found', 404);
    requireCaptureMapSupport(room.game_id, room.settings, supportedMaps);
    const members = await client.query<{
      player_id: string; display_name: string; role: RoomRole; ready: boolean;
      seat_index: number | null; actor_id: string | null;
    }>(
      `SELECT m.player_id, p.display_name, m.role, m.ready, s.seat_index, s.actor_id
         FROM room_members m
         JOIN players p ON p.id = m.player_id
         LEFT JOIN room_seats s ON s.room_id = m.room_id AND s.player_id = m.player_id AND m.role <> 'viewer'
        WHERE m.room_id = $1 AND m.active
        ORDER BY s.seat_index NULLS LAST, m.joined_at`,
      [roomId],
    );
    const seats = await client.query<{
      seat_index: number; actor_id: string; seat_kind: 'human' | 'computer'; player_id: string | null;
      ai_level: 1 | 2 | 3 | 4 | 5 | null; display_name: string | null; ready: boolean | null;
    }>(
      `SELECT s.seat_index, s.actor_id, s.seat_kind, s.player_id, s.ai_level, p.display_name, m.ready
         FROM room_seats s
         LEFT JOIN players p ON p.id = s.player_id
         LEFT JOIN room_members m ON m.room_id = s.room_id AND m.player_id = s.player_id
        WHERE s.room_id = $1 ORDER BY s.seat_index`,
      [roomId],
    );
    return {
      id: room.id,
      gameId: room.game_id,
      status: room.status,
      hostPlayerId: room.host_player_id,
      minSeats: room.min_seats,
      maxSeats: room.max_seats,
      members: members.rows.map(member => ({
        playerId: member.player_id,
        displayName: member.display_name,
        role: member.role,
        ready: member.ready,
        seatIndex: member.seat_index,
        actorId: member.actor_id,
      })),
      seats: seats.rows.map(seat => ({
        seatIndex: seat.seat_index,
        actorId: seat.actor_id,
        kind: seat.seat_kind,
        playerId: seat.player_id,
        displayName: seat.seat_kind === 'computer' ? `Computer · level ${seat.ai_level}` : seat.display_name ?? 'Player',
        ready: seat.seat_kind === 'computer' ? true : seat.ready === true,
        aiLevel: seat.ai_level,
      })),
      ...(room.match_id ? { matchId: room.match_id } : {}),
    };
  }
}
