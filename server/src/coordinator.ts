import type { GameActionCommand } from '@little-game-hub/protocol';
import type { GameViewer, JsonValue } from '@little-game-hub/game-core';
import type { Pool, PoolClient } from 'pg';
import { transaction } from './database.js';
import { DomainError } from './errors.js';
import { IdentityService, type AuthenticatedSession } from './identity.js';
import { GameRegistry, type RegisteredGameModule } from './modules.js';
import { secureRandom, stableJson, type SecretHasher } from './security.js';

const MAX_RECONCILE_EVENTS = 256;

export type CommandResponse =
  | {
      readonly status: 'accepted';
      readonly commandId: string;
      readonly revision: number;
      readonly events: readonly ProjectedEvent[];
      readonly duplicate?: true;
    }
  | {
      readonly status: 'rejected';
      readonly commandId: string;
      readonly code: 'revision-conflict' | 'game-action-rejected' | 'match-not-active';
      readonly currentRevision: number;
      readonly gameCode?: string;
      readonly duplicate?: true;
    };

export interface ProjectedEvent {
  readonly revision: number;
  readonly ordinal: number;
  readonly event: JsonValue;
}

export interface MatchView {
  readonly matchId: string;
  readonly gameId: string;
  readonly revision: number;
  readonly lifecycle: 'active' | 'completed' | 'abandoned';
  readonly viewer: GameViewer;
  readonly state: JsonValue;
  readonly phase: JsonValue;
  readonly availableActions: readonly JsonValue[];
  readonly outcome: JsonValue;
  readonly events: readonly ProjectedEvent[];
  readonly reconciliation: {
    readonly requestedRevision: number;
    readonly currentRevision: number;
    readonly completeEventWindow: boolean;
  };
}

export interface ResumableMatch {
  readonly matchId: string;
  readonly roomId: string;
  readonly gameId: string;
  readonly revision: number;
  readonly lifecycle: MatchView['lifecycle'];
  readonly actorId: string;
  readonly createdAt: string;
}

interface LockedMatch {
  id: string;
  room_id: string;
  game_id: string;
  module_version: string;
  rules_version: string;
  state_schema_version: string;
  canonical_state: unknown;
  revision: number;
  lifecycle: MatchView['lifecycle'];
  outcome: JsonValue;
}

export class MatchCoordinator {
  constructor(
    readonly pool: Pool,
    readonly identities: IdentityService,
    readonly registry: GameRegistry,
    readonly hasher: SecretHasher,
  ) {}

  async executeAction(sessionToken: string, command: GameActionCommand): Promise<CommandResponse> {
    return transaction(this.pool, async client => {
      const session = await this.identities.lockSession(client, sessionToken);
      const match = await this.#lockMatch(client, command.matchId);
      const viewer = await this.#authorizeViewer(client, match, session, true);
      if (viewer.kind !== 'actor') throw new DomainError('match-membership-required', 403);
      const module = this.#moduleForMatch(match);
      const payloadHash = this.hasher.hash('command', stableJson({
        protocolVersion: command.protocolVersion,
        type: command.type,
        matchId: command.matchId,
        commandId: command.commandId,
        expectedRevision: command.expectedRevision,
        action: command.action,
      }));
      const receipt = await client.query<{ payload_hash: string; response: CommandResponse }>(
        `SELECT payload_hash, response FROM command_receipts
          WHERE match_id = $1 AND actor_id = $2 AND command_id = $3`,
        [match.id, viewer.actorId, command.commandId],
      );
      const previous = receipt.rows[0];
      if (previous) {
        if (previous.payload_hash !== payloadHash) throw new DomainError('command-id-reused', 409);
        await this.identities.assertSessionCurrent(client, session.sessionId);
        return { ...previous.response, duplicate: true };
      }

      if (match.lifecycle !== 'active') {
        const response: CommandResponse = {
          status: 'rejected', commandId: command.commandId, code: 'match-not-active', currentRevision: match.revision,
        };
        await this.#insertReceipt(client, match.id, viewer.actorId, command.commandId, payloadHash, response, match.revision);
        await this.identities.assertSessionCurrent(client, session.sessionId);
        return response;
      }
      if (command.expectedRevision !== match.revision) {
        const response: CommandResponse = {
          status: 'rejected', commandId: command.commandId, code: 'revision-conflict', currentRevision: match.revision,
        };
        await this.#insertReceipt(client, match.id, viewer.actorId, command.commandId, payloadHash, response, match.revision);
        await this.identities.assertSessionCurrent(client, session.sessionId);
        return response;
      }

      const decoded = module.deserializeState(match.canonical_state);
      if (!decoded.valid) throw new Error('Persisted match state failed module validation');
      const result = module.applyAction(decoded.state, viewer.actorId, command.action, {
        commandId: command.commandId,
        nowMs: Date.now(),
        random: secureRandom,
      });
      if (!result.accepted) {
        const response: CommandResponse = {
          status: 'rejected', commandId: command.commandId, code: 'game-action-rejected',
          currentRevision: match.revision, gameCode: result.rejection.code,
        };
        await this.#insertReceipt(client, match.id, viewer.actorId, command.commandId, payloadHash, response, match.revision);
        await this.identities.assertSessionCurrent(client, session.sessionId);
        return response;
      }
      if (result.scheduled.length) throw new Error('Scheduled actions are not supported in Phase B');
      const valid = module.validateState(result.state);
      if (!valid.valid) throw new Error('Game module returned invalid state');
      const canonical = module.serializeState(valid.state);
      const outcome = module.getOutcome(valid.state);
      const revision = match.revision + 1;
      const lifecycle = outcome.status === 'completed' ? 'completed' : 'active';
      await client.query(
        `UPDATE matches
            SET canonical_state = $2::jsonb, revision = $3, outcome = $4::jsonb, lifecycle = $5::varchar,
                completed_at = CASE WHEN $5::varchar = 'completed' THEN clock_timestamp() ELSE NULL END
          WHERE id = $1`,
        [match.id, JSON.stringify(canonical), revision, JSON.stringify(outcome), lifecycle],
      );

      const projectedEvents: ProjectedEvent[] = [];
      for (const [ordinal, event] of result.events.entries()) {
        await client.query(
          `INSERT INTO match_events (match_id, revision, ordinal, event_kind, canonical_event)
           VALUES ($1, $2, $3, 'module', $4::jsonb)`,
          [match.id, revision, ordinal, JSON.stringify(event)],
        );
        const projected = module.projectEvent(event, viewer);
        if (projected !== null) projectedEvents.push({ revision, ordinal, event: projected });
      }
      const response: CommandResponse = {
        status: 'accepted', commandId: command.commandId, revision, events: projectedEvents,
      };
      await this.#insertReceipt(client, match.id, viewer.actorId, command.commandId, payloadHash, response, revision);
      await this.identities.assertSessionCurrent(client, session.sessionId);
      return response;
    });
  }

  async getMatchView(sessionToken: string, matchId: string, sinceRevision = 0): Promise<MatchView> {
    if (!Number.isSafeInteger(sinceRevision) || sinceRevision < 0) throw new DomainError('invalid-revision', 400);
    return transaction(this.pool, async client => {
      const session = await this.identities.lockSession(client, sessionToken);
      const match = await this.#readMatch(client, matchId);
      if (sinceRevision > match.revision) throw new DomainError('invalid-revision', 409);
      const viewer = await this.#authorizeViewer(client, match, session, false);
      const module = this.#moduleForMatch(match);
      const decoded = module.deserializeState(match.canonical_state);
      if (!decoded.valid) throw new Error('Persisted match state failed module validation');
      const projectedState = module.projectState(decoded.state, viewer);
      const phase = module.getPhase(decoded.state);
      const eventWindow = await this.#projectEvents(client, module, viewer, match.id, sinceRevision);
      await this.identities.assertSessionCurrent(client, session.sessionId);
      return {
        matchId: match.id,
        gameId: match.game_id,
        revision: match.revision,
        lifecycle: match.lifecycle,
        viewer,
        state: projectedState,
        phase: {
          id: phase.id,
          eligibleActors: [...phase.eligibleActors],
          pendingActors: [...phase.pendingActors],
        },
        availableActions: viewer.kind === 'actor' ? module.availableActions(decoded.state, viewer.actorId) : [],
        outcome: match.outcome,
        events: eventWindow.complete ? eventWindow.events : [],
        reconciliation: {
          requestedRevision: sinceRevision,
          currentRevision: match.revision,
          completeEventWindow: eventWindow.complete,
        },
      };
    });
  }

  async listResumableMatches(sessionToken: string): Promise<readonly ResumableMatch[]> {
    return transaction(this.pool, async client => {
      const session = await this.identities.lockSession(client, sessionToken);
      const result = await client.query<{
        match_id: string; room_id: string; game_id: string; revision: number;
        lifecycle: MatchView['lifecycle']; actor_id: string; created_at: Date;
      }>(
        `SELECT m.id AS match_id, m.room_id, m.game_id, m.revision, m.lifecycle,
                ms.actor_id, m.created_at
           FROM match_seats ms JOIN matches m ON m.id = ms.match_id
          WHERE ms.player_id = $1 AND ms.revoked_at IS NULL
          ORDER BY m.created_at DESC
          LIMIT 100
          FOR SHARE OF m, ms`,
        [session.playerId],
      );
      await this.identities.assertSessionCurrent(client, session.sessionId);
      return result.rows.map(row => ({
        matchId: row.match_id,
        roomId: row.room_id,
        gameId: row.game_id,
        revision: row.revision,
        lifecycle: row.lifecycle,
        actorId: row.actor_id,
        createdAt: row.created_at.toISOString(),
      }));
    });
  }

  async #lockMatch(client: PoolClient, matchId: string): Promise<LockedMatch> {
    const result = await client.query<LockedMatch>(
      `SELECT id, room_id, game_id, module_version, rules_version, state_schema_version,
              canonical_state, revision, lifecycle, outcome
         FROM matches WHERE id = $1 FOR UPDATE`,
      [matchId],
    );
    const match = result.rows[0];
    if (!match) throw new DomainError('match-not-found', 404);
    return match;
  }

  async #readMatch(client: PoolClient, matchId: string): Promise<LockedMatch> {
    const result = await client.query<LockedMatch>(
      `SELECT id, room_id, game_id, module_version, rules_version, state_schema_version,
              canonical_state, revision, lifecycle, outcome
         FROM matches WHERE id = $1 FOR SHARE`,
      [matchId],
    );
    const match = result.rows[0];
    if (!match) throw new DomainError('match-not-found', 404);
    return match;
  }

  #moduleForMatch(match: LockedMatch): RegisteredGameModule {
    const module = this.registry.get(match.game_id);
    if (module.manifest.moduleVersion !== match.module_version
      || module.manifest.rulesVersion !== match.rules_version
      || module.manifest.stateSchemaVersion !== match.state_schema_version) {
      throw new Error('Pinned match module version is unavailable');
    }
    return module;
  }

  async #authorizeViewer(
    client: PoolClient,
    match: LockedMatch,
    session: AuthenticatedSession,
    requireActor: boolean,
  ): Promise<GameViewer> {
    const seat = await client.query<{ actor_id: string; revoked_at: Date | null }>(
      `SELECT actor_id, revoked_at FROM match_seats
        WHERE match_id = $1 AND player_id = $2 FOR SHARE`,
      [match.id, session.playerId],
    );
    const seatRow = seat.rows[0];
    if (seatRow) {
      if (seatRow.revoked_at) throw new DomainError('match-membership-revoked', 403);
      return { kind: 'actor', actorId: seatRow.actor_id };
    }
    if (requireActor) throw new DomainError('match-membership-required', 403);
    const roomMember = await client.query<{ active: boolean }>(
      `SELECT active FROM room_members WHERE room_id = $1 AND player_id = $2 FOR SHARE`,
      [match.room_id, session.playerId],
    );
    if (!roomMember.rows[0]?.active) throw new DomainError('match-membership-required', 403);
    const module = this.#moduleForMatch(match);
    if (module.manifest.spectatorPolicy !== 'allowed') throw new DomainError('spectating-forbidden', 403);
    return { kind: 'spectator' };
  }

  async #projectEvents(
    client: PoolClient,
    module: RegisteredGameModule,
    viewer: GameViewer,
    matchId: string,
    sinceRevision: number,
  ): Promise<{ readonly complete: boolean; readonly events: ProjectedEvent[] }> {
    const result = await client.query<{
      revision: number; ordinal: number; event_kind: 'module' | 'system'; canonical_event: unknown;
    }>(
      `SELECT revision, ordinal, event_kind, canonical_event
         FROM match_events WHERE match_id = $1 AND revision > $2
        ORDER BY revision, ordinal LIMIT $3`,
      [matchId, sinceRevision, MAX_RECONCILE_EVENTS + 1],
    );
    if (result.rows.length > MAX_RECONCILE_EVENTS) return { complete: false, events: [] };
    const projected: ProjectedEvent[] = [];
    for (const row of result.rows) {
      const event = row.event_kind === 'system'
        ? row.canonical_event as JsonValue
        : module.projectEvent(row.canonical_event, viewer);
      if (event !== null) projected.push({ revision: row.revision, ordinal: row.ordinal, event });
    }
    return { complete: true, events: projected };
  }

  async #insertReceipt(
    client: PoolClient,
    matchId: string,
    actorId: string,
    commandId: string,
    payloadHash: string,
    response: CommandResponse,
    revision: number,
  ): Promise<void> {
    await client.query(
      `INSERT INTO command_receipts
        (match_id, actor_id, command_id, payload_hash, response, resulting_revision)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
      [matchId, actorId, commandId, payloadHash, JSON.stringify(response), revision],
    );
  }
}
