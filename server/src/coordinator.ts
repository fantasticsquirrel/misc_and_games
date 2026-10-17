import type { ClientCommand, ComputerAdvanceCommand, GameActionCommand, MatchLifecycleCommand } from '@little-game-hub/protocol';
import type { GameViewer, JsonValue } from '@little-game-hub/game-core';
import type { Pool, PoolClient } from 'pg';
import { transaction } from './database.js';
import { DomainError } from './errors.js';
import { IdentityService, type AuthenticatedSession } from './identity.js';
import { authoritativeGameSettings, GameRegistry, type RegisteredGameModule } from './modules.js';
import { createRoomCode, randomId, secureRandom, stableJson, type SecretHasher } from './security.js';

const MAX_RECONCILE_EVENTS = 256;

export type CommandResponse =
  | {
      readonly status: 'accepted';
      readonly commandId: string;
      readonly revision: number;
      readonly events: readonly ProjectedEvent[];
      readonly rematchMatchId?: string;
      readonly duplicate?: true;
    }
  | {
      readonly status: 'rejected';
      readonly commandId: string;
      readonly code: 'revision-conflict' | 'game-action-rejected' | 'match-not-active' | 'lifecycle-command-rejected';
      readonly currentRevision: number;
      readonly gameCode?: string;
      readonly duplicate?: true;
    };

export type BotAdvanceResponse =
  | {
      readonly status: 'accepted';
      readonly commandId: string;
      readonly revision: number;
      readonly actions: number;
      readonly complete: boolean;
      readonly events: readonly ProjectedEvent[];
      readonly duplicate?: true;
    }
  | {
      readonly status: 'rejected';
      readonly commandId: string;
      readonly code: 'revision-conflict' | 'computer-turn-unavailable' | 'match-not-active';
      readonly currentRevision: number;
      readonly duplicate?: true;
    };

export interface ProjectedEvent {
  readonly revision: number;
  readonly ordinal: number;
  readonly event: JsonValue;
}

export interface MatchView {
  readonly matchId: string;
  readonly roomId: string;
  readonly gameId: string;
  readonly revision: number;
  readonly lifecycle: 'active' | 'completed' | 'abandoned';
  readonly viewer: GameViewer;
  readonly state: JsonValue;
  readonly phase: JsonValue;
  readonly availableActions: readonly JsonValue[];
  readonly outcome: JsonValue;
  readonly computerTurn: null | { readonly actorId: string; readonly level: 1 | 2 | 3 | 4 | 5 };
  readonly controls: {
    readonly drawOffer: null | { readonly actorId: string };
    readonly rematchOffer: null | { readonly actorId: string; readonly swapSeats: boolean };
    readonly rematchMatchId: string | null;
    readonly available: readonly MatchLifecycleCommand['action']['type'][];
  };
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
  draw_offered_by: string | null;
  rematch_offered_by: string | null;
  rematch_swap_seats: boolean;
  rematch_match_id: string | null;
}

export class MatchCoordinator {
  constructor(
    readonly pool: Pool,
    readonly identities: IdentityService,
    readonly registry: GameRegistry,
    readonly hasher: SecretHasher,
  ) {}

  async executeAction(sessionToken: string, command: ClientCommand): Promise<CommandResponse> {
    return transaction(this.pool, async client => {
      const session = await this.identities.lockSession(client, sessionToken);
      const match = await this.#lockMatch(client, command.matchId);
      const viewer = await this.#authorizeViewer(client, match, session, true);
      if (viewer.kind !== 'actor') throw new DomainError('match-membership-required', 403);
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

      if (command.expectedRevision !== match.revision) {
        const response: CommandResponse = {
          status: 'rejected', commandId: command.commandId, code: 'revision-conflict', currentRevision: match.revision,
        };
        await this.#insertReceipt(client, match.id, viewer.actorId, command.commandId, payloadHash, response, match.revision);
        await this.identities.assertSessionCurrent(client, session.sessionId);
        return response;
      }

      if (command.type === 'match.lifecycle') {
        const result = await this.#executeLifecycle(client, match, viewer.actorId, command);
        await this.#insertReceipt(
          client, match.id, viewer.actorId, command.commandId, payloadHash,
          result.response, result.response.status === 'accepted' ? result.response.revision : result.response.currentRevision,
        );
        await this.identities.assertSessionCurrent(client, session.sessionId);
        return result.response;
      }

      if (match.lifecycle !== 'active') {
        const response: CommandResponse = {
          status: 'rejected', commandId: command.commandId, code: 'match-not-active', currentRevision: match.revision,
        };
        await this.#insertReceipt(client, match.id, viewer.actorId, command.commandId, payloadHash, response, match.revision);
        await this.identities.assertSessionCurrent(client, session.sessionId);
        return response;
      }

      const module = this.#moduleForMatch(match);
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
                completed_at = CASE WHEN $5::varchar = 'completed' THEN clock_timestamp() ELSE NULL END,
                draw_offered_by = CASE WHEN $5::varchar = 'completed' THEN NULL ELSE draw_offered_by END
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

  async advanceComputers(sessionToken: string, command: ComputerAdvanceCommand): Promise<BotAdvanceResponse> {
    return transaction(this.pool, async client => {
      const session = await this.identities.lockSession(client, sessionToken);
      const match = await this.#lockMatch(client, command.matchId);
      // Advancing a computer mutates the match. Spectators may observe the
      // projected state, but only a durable human seat may explicitly drive it.
      const viewer = await this.#authorizeViewer(client, match, session, true);
      const payloadHash = this.hasher.hash('command', stableJson(command));
      const receipt = await client.query<{ payload_hash: string; response: BotAdvanceResponse }>(
        `SELECT payload_hash, response FROM bot_advance_receipts
          WHERE match_id = $1 AND requested_by_player_id = $2 AND command_id = $3`,
        [match.id, session.playerId, command.commandId],
      );
      if (receipt.rows[0]) {
        if (receipt.rows[0].payload_hash !== payloadHash) throw new DomainError('command-id-reused', 409);
        await this.identities.assertSessionCurrent(client, session.sessionId);
        return { ...receipt.rows[0].response, duplicate: true };
      }
      const reject = async (code: Extract<BotAdvanceResponse, { status: 'rejected' }>['code']): Promise<BotAdvanceResponse> => {
        const response: BotAdvanceResponse = {
          status: 'rejected', commandId: command.commandId, code, currentRevision: match.revision,
        };
        await this.#insertBotReceipt(client, match.id, session.playerId, command.commandId, payloadHash, response, match.revision);
        await this.identities.assertSessionCurrent(client, session.sessionId);
        return response;
      };
      if (command.expectedRevision !== match.revision) return reject('revision-conflict');
      if (match.lifecycle !== 'active') return reject('match-not-active');
      const module = this.#moduleForMatch(match);
      if (!module.chooseComputerAction) return reject('computer-turn-unavailable');
      const decoded = module.deserializeState(match.canonical_state);
      if (!decoded.valid) throw new Error('Persisted match state failed module validation');
      const seats = await client.query<{ actor_id: string; seat_kind: 'human' | 'computer'; ai_level: 1 | 2 | 3 | 4 | 5 | null }>(
        `SELECT actor_id, seat_kind, ai_level FROM match_seats
          WHERE match_id = $1 AND revoked_at IS NULL ORDER BY seat_index FOR SHARE`,
        [match.id],
      );
      const byActor = new Map(seats.rows.map(seat => [seat.actor_id, seat]));
      let state = decoded.state;
      const canonicalEvents: unknown[] = [];
      const maxActorActions = 64;
      const budgetFor = (seat: typeof seats.rows[number]): number => {
        const budget = module.computerActionBudget?.(seat.ai_level!) ?? maxActorActions;
        if (!Number.isInteger(budget) || budget < 1 || budget > maxActorActions) throw new Error('Computer policy declared an invalid action budget');
        return budget;
      };
      // The client and wire contract bound one durable advancement receipt to
      // 64 actions. Actor budgets are independent within that transaction, but
      // consecutive actors must continue in a later explicit request when the
      // transaction-wide response limit is reached.
      const maxActions = maxActorActions;
      let actions = 0;
      let actionActor: string | undefined;
      let actorActions = 0;
      let actorBudget = 0;
      const advancedActors = new Set<string>();
      while (actions < maxActions) {
        const phase = module.getPhase(state);
        const actorId = phase.eligibleActors[0];
        if (!actorId) break;
        const seat = byActor.get(actorId);
        if (!seat || seat.seat_kind !== 'computer' || seat.ai_level === null) break;
        if (actionActor !== actorId) {
          if (advancedActors.has(actorId)) break;
          advancedActors.add(actorId);
          actionActor = actorId;
          actorActions = 0;
          actorBudget = budgetFor(seat);
        }
        if (actorActions >= actorBudget) break;
        const action = module.chooseComputerAction(state, actorId, seat.ai_level);
        if (action === null) throw new Error('Computer policy returned no action for an eligible computer');
        const result = module.applyAction(state, actorId, action, {
          commandId: `${command.commandId}_${actions}`,
          nowMs: Date.now(),
          random: secureRandom,
        });
        if (!result.accepted) throw new Error(`Computer policy returned rejected action: ${result.rejection.code}`);
        if (result.scheduled.length) throw new Error('Scheduled actions are not supported');
        const valid = module.validateState(result.state);
        if (!valid.valid) throw new Error('Game module returned invalid computer state');
        state = valid.state;
        canonicalEvents.push(...result.events);
        actions += 1;
        actorActions += 1;
        if (module.getOutcome(state).status === 'completed') break;
      }
      if (actions === 0) return reject('computer-turn-unavailable');
      const outcome = module.getOutcome(state);
      const revision = match.revision + 1;
      const lifecycle = outcome.status === 'completed' ? 'completed' : 'active';
      const canonical = module.serializeState(state);
      await client.query(
        `UPDATE matches
            SET canonical_state = $2::jsonb, revision = $3, outcome = $4::jsonb, lifecycle = $5::varchar,
                completed_at = CASE WHEN $5::varchar = 'completed' THEN clock_timestamp() ELSE NULL END,
                draw_offered_by = CASE WHEN $5::varchar = 'completed' THEN NULL ELSE draw_offered_by END
          WHERE id = $1`,
        [match.id, JSON.stringify(canonical), revision, JSON.stringify(outcome), lifecycle],
      );
      const projectedEvents: ProjectedEvent[] = [];
      for (const [ordinal, event] of canonicalEvents.entries()) {
        await client.query(
          `INSERT INTO match_events (match_id, revision, ordinal, event_kind, canonical_event)
           VALUES ($1, $2, $3, 'module', $4::jsonb)`,
          [match.id, revision, ordinal, JSON.stringify(event)],
        );
        const projected = module.projectEvent(event, viewer);
        if (projected !== null) projectedEvents.push({ revision, ordinal, event: projected });
      }
      const nextActor = module.getPhase(state).eligibleActors[0];
      const complete = outcome.status === 'completed' || !nextActor || byActor.get(nextActor)?.seat_kind !== 'computer';
      const response: BotAdvanceResponse = {
        status: 'accepted', commandId: command.commandId, revision, actions, complete, events: projectedEvents,
      };
      await this.#insertBotReceipt(client, match.id, session.playerId, command.commandId, payloadHash, response, revision);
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
        roomId: match.room_id,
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
        availableActions: viewer.kind === 'actor' && match.lifecycle === 'active'
          ? module.availableActions(decoded.state, viewer.actorId) : [],
        outcome: match.outcome,
        computerTurn: await this.#computerTurn(client, match.id, phase.eligibleActors[0]),
        controls: await this.#controlsFor(client, match, viewer),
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

  async #executeLifecycle(
    client: PoolClient,
    match: LockedMatch,
    actorId: string,
    command: MatchLifecycleCommand,
  ): Promise<{ readonly response: CommandResponse }> {
    const reject = (gameCode: string): { readonly response: CommandResponse } => ({
      response: {
        status: 'rejected', commandId: command.commandId, code: 'lifecycle-command-rejected',
        currentRevision: match.revision, gameCode,
      },
    });
    const accept = async (event: JsonValue, rematchMatchId?: string): Promise<{ readonly response: CommandResponse }> => {
      const revision = match.revision + 1;
      await client.query(
        `INSERT INTO match_events (match_id, revision, ordinal, event_kind, canonical_event)
         VALUES ($1, $2, 0, 'system', $3::jsonb)`,
        [match.id, revision, JSON.stringify(event)],
      );
      return {
        response: {
          status: 'accepted', commandId: command.commandId, revision,
          events: [{ revision, ordinal: 0, event }],
          ...(rematchMatchId === undefined ? {} : { rematchMatchId }),
        },
      };
    };
    const action = command.action;
    const lifecycleSeats = await this.#activeSeats(client, match.id);

    if (action.type === 'resign') {
      if (match.lifecycle !== 'active') return reject('match-not-active');
      const module = this.#moduleForMatch(match);
      if (module.applyResignation) {
        const decoded = module.deserializeState(match.canonical_state);
        if (!decoded.valid) throw new Error('Persisted match state failed module validation');
        const result = module.applyResignation(decoded.state, actorId, {
          commandId: command.commandId, nowMs: Date.now(), random: secureRandom,
        });
        if (!result.accepted) return reject(result.rejection.code);
        if (result.scheduled.length) throw new Error('Scheduled resignation actions are not supported');
        const valid = module.validateState(result.state);
        if (!valid.valid) throw new Error('Game module returned invalid resignation state');
        const outcome = module.getOutcome(valid.state);
        const revision = match.revision + 1;
        const lifecycle = outcome.status === 'completed' ? 'completed' : 'active';
        await client.query(
          `UPDATE matches SET canonical_state = $2::jsonb, revision = $3, lifecycle = $4::varchar,
              outcome = $5::jsonb, completed_at = CASE WHEN $4::varchar = 'completed' THEN clock_timestamp() ELSE NULL END,
              draw_offered_by = CASE WHEN $4::varchar = 'completed' THEN NULL ELSE draw_offered_by END
            WHERE id = $1`,
          [match.id, JSON.stringify(module.serializeState(valid.state)), revision, lifecycle, JSON.stringify(outcome)],
        );
        const projected: ProjectedEvent[] = [];
        for (const [ordinal, event] of result.events.entries()) {
          await client.query(
            `INSERT INTO match_events (match_id, revision, ordinal, event_kind, canonical_event)
             VALUES ($1, $2, $3, 'module', $4::jsonb)`,
            [match.id, revision, ordinal, JSON.stringify(event)],
          );
          const eventView = module.projectEvent(event, { kind: 'actor', actorId });
          if (eventView !== null) projected.push({ revision, ordinal, event: eventView });
        }
        return { response: { status: 'accepted', commandId: command.commandId, revision, events: projected } };
      }
      if (lifecycleSeats.length !== 2 || lifecycleSeats.some(seat => seat.seat_kind !== 'human')) {
        return reject('two-human-player-lifecycle-required');
      }
      const winners = lifecycleSeats.map(seat => seat.actor_id).filter(candidate => candidate !== actorId);
      if (!winners.length) return reject('opponent-unavailable');
      const outcome: JsonValue = {
        status: 'completed', result: 'win', winners, losers: [actorId], eliminatedActors: [actorId],
      };
      const revision = match.revision + 1;
      await client.query(
        `UPDATE matches SET revision = $2, lifecycle = 'completed', outcome = $3::jsonb,
            completed_at = clock_timestamp(), draw_offered_by = NULL
          WHERE id = $1`,
        [match.id, revision, JSON.stringify(outcome)],
      );
      return accept({ type: 'match.resigned', actorId, outcome });
    }

    if (lifecycleSeats.length !== 2 || lifecycleSeats.some(seat => seat.seat_kind !== 'human')) {
      return reject('two-human-player-lifecycle-required');
    }

    if (action.type.startsWith('draw.')) {
      if (match.lifecycle !== 'active') return reject('match-not-active');
      if (action.type === 'draw.offer') {
        if (match.draw_offered_by !== null) return reject('draw-offer-pending');
        await client.query(
          'UPDATE matches SET revision = $2, draw_offered_by = $3 WHERE id = $1',
          [match.id, match.revision + 1, actorId],
        );
        return accept({ type: 'draw.offered', actorId });
      }
      if (match.draw_offered_by === null) return reject('draw-offer-missing');
      if (match.draw_offered_by === actorId) return reject('offer-owner-cannot-respond');
      if (action.type === 'draw.accept') {
        const outcome: JsonValue = {
          status: 'completed', result: 'draw', winners: [], losers: [],
          eliminatedActors: [],
        };
        await client.query(
          `UPDATE matches SET revision = $2, lifecycle = 'completed', outcome = $3::jsonb,
              completed_at = clock_timestamp(), draw_offered_by = NULL
            WHERE id = $1`,
          [match.id, match.revision + 1, JSON.stringify(outcome)],
        );
        return accept({
          type: 'draw.accepted', actorId, offeredBy: match.draw_offered_by,
          participants: lifecycleSeats.map(seat => seat.actor_id), outcome,
        });
      }
      await client.query(
        'UPDATE matches SET revision = $2, draw_offered_by = NULL WHERE id = $1',
        [match.id, match.revision + 1],
      );
      return accept({ type: 'draw.declined', actorId, offeredBy: match.draw_offered_by });
    }

    if (match.lifecycle === 'active') return reject('match-still-active');
    if (match.rematch_match_id !== null) return reject('rematch-already-created');
    const participants = await this.#rematchParticipants(client, match);
    if (!participants.valid) return reject(participants.code);
    if (action.type === 'rematch.offer') {
      if (match.rematch_offered_by !== null) return reject('rematch-offer-pending');
      if (action.swapSeats && participants.seats.length !== 2) return reject('seat-swap-requires-two-players');
      await client.query(
        `UPDATE matches SET revision = $2, rematch_offered_by = $3, rematch_swap_seats = $4
          WHERE id = $1`,
        [match.id, match.revision + 1, actorId, action.swapSeats],
      );
      return accept({ type: 'rematch.offered', actorId, swapSeats: action.swapSeats });
    }
    if (match.rematch_offered_by === null) return reject('rematch-offer-missing');
    if (match.rematch_offered_by === actorId) return reject('offer-owner-cannot-respond');
    if (action.type === 'rematch.decline') {
      await client.query(
        `UPDATE matches SET revision = $2, rematch_offered_by = NULL, rematch_swap_seats = false
          WHERE id = $1`,
        [match.id, match.revision + 1],
      );
      return accept({
        type: 'rematch.declined', actorId, offeredBy: match.rematch_offered_by,
        swapSeats: match.rematch_swap_seats,
      });
    }
    const rematchMatchId = await this.#createRematch(client, match, participants, match.rematch_swap_seats);
    await client.query(
      `UPDATE matches SET revision = $2, rematch_offered_by = NULL, rematch_swap_seats = false
        WHERE id = $1`,
      [match.id, match.revision + 1],
    );
    return accept({
      type: 'rematch.accepted', actorId, offeredBy: match.rematch_offered_by,
      swapSeats: match.rematch_swap_seats, rematchMatchId,
    }, rematchMatchId);
  }

  async #activeSeats(client: PoolClient, matchId: string): Promise<Array<{
    actor_id: string; player_id: string | null; seat_index: number; seat_kind: 'human' | 'computer';
  }>> {
    const result = await client.query<{ actor_id: string; player_id: string | null; seat_index: number; seat_kind: 'human' | 'computer' }>(
      `SELECT actor_id, player_id, seat_index, seat_kind FROM match_seats
        WHERE match_id = $1 AND revoked_at IS NULL ORDER BY seat_index FOR SHARE`,
      [matchId],
    );
    return result.rows;
  }

  async #rematchParticipants(client: PoolClient, match: LockedMatch): Promise<
    | { readonly valid: true; readonly seats: Array<{ actor_id: string; player_id: string; seat_index: number; joined_at: Date }> }
    | { readonly valid: false; readonly code: string }
  > {
    const result = await client.query<{
      actor_id: string; player_id: string; seat_index: number; revoked_at: Date | null;
      active: boolean; joined_at: Date;
    }>(
      `SELECT ms.actor_id, ms.player_id, ms.seat_index, ms.revoked_at, rm.active, rm.joined_at
         FROM match_seats ms
         JOIN room_members rm ON rm.room_id = $2 AND rm.player_id = ms.player_id
        WHERE ms.match_id = $1 ORDER BY ms.seat_index`,
      [match.id, match.room_id],
    );
    if (result.rows.length !== 2 || result.rows.some(row => row.revoked_at !== null || !row.active)) {
      return { valid: false, code: 'opponent-unavailable' };
    }
    return { valid: true, seats: result.rows };
  }

  async #createRematch(
    client: PoolClient,
    original: LockedMatch,
    participants: { readonly valid: true; readonly seats: Array<{ actor_id: string; player_id: string; seat_index: number; joined_at: Date }> },
    swapSeats: boolean,
  ): Promise<string> {
    const roomResult = await client.query<{
      settings: JsonValue; host_player_id: string; min_seats: number; max_seats: number; max_members: number;
    }>(
      `SELECT settings, host_player_id, min_seats, max_seats, max_members
         FROM rooms WHERE id = $1`,
      [original.room_id],
    );
    const originalRoom = roomResult.rows[0];
    if (!originalRoom) throw new Error('Persisted match room is unavailable');
    const seats = [...participants.seats].sort((left, right) => left.seat_index - right.seat_index);
    const assignedPlayers = swapSeats ? [...seats].reverse().map(seat => seat.player_id) : seats.map(seat => seat.player_id);
    const module = this.#moduleForMatch(original);
    let state: unknown;
    try {
      state = module.createGame(
        authoritativeGameSettings(module, originalRoom.settings),
        seats.map(seat => seat.actor_id),
        { random: secureRandom },
      );
    } catch {
      throw new DomainError('invalid-game-settings', 400);
    }
    const valid = module.validateState(state);
    if (!valid.valid) throw new Error('Game module returned invalid rematch state');
    const outcome = module.getOutcome(valid.state);
    if (outcome.status !== 'ongoing') throw new Error('Game module returned terminal rematch state');
    const roomId = randomId();
    const matchId = randomId();
    const code = createRoomCode();
    const playersByJoin = [...seats].sort((left, right) =>
      left.joined_at.getTime() - right.joined_at.getTime() || left.player_id.localeCompare(right.player_id));
    const seatedPlayers = new Set(assignedPlayers);
    const hostPlayerId = seatedPlayers.has(originalRoom.host_player_id)
      ? originalRoom.host_player_id : playersByJoin[0]!.player_id;
    await client.query(
      `INSERT INTO rooms
        (id, code_hash, code_expires_at, game_id, settings, status, host_player_id,
         min_seats, max_seats, max_members, started_at)
       VALUES ($1, $2, clock_timestamp(), $3, $4::jsonb, 'started', $5, $6, $7, $8, clock_timestamp())`,
      [roomId, this.hasher.hash('room', code), original.game_id, JSON.stringify(originalRoom.settings),
        hostPlayerId, originalRoom.min_seats, originalRoom.max_seats, originalRoom.max_members],
    );
    for (const playerId of new Set(assignedPlayers)) {
      await client.query(
        `INSERT INTO room_members (room_id, player_id, role, ready)
         VALUES ($1, $2, $3, true)`,
        [roomId, playerId, playerId === hostPlayerId ? 'host' : 'member'],
      );
    }
    for (const [index, seat] of seats.entries()) {
      await client.query(
        `INSERT INTO room_seats (room_id, seat_index, actor_id, player_id)
         VALUES ($1, $2, $3, $4)`,
        [roomId, seat.seat_index, seat.actor_id, assignedPlayers[index]],
      );
    }
    const canonical = module.serializeState(valid.state);
    await client.query(
      `INSERT INTO matches
        (id, room_id, game_id, module_version, rules_version, state_schema_version,
         canonical_state, revision, lifecycle, outcome)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 0, 'active', $8::jsonb)`,
      [matchId, roomId, original.game_id, original.module_version, original.rules_version,
        original.state_schema_version, JSON.stringify(canonical), JSON.stringify(outcome)],
    );
    for (const [index, seat] of seats.entries()) {
      await client.query(
        `INSERT INTO match_seats (match_id, seat_index, actor_id, player_id)
         VALUES ($1, $2, $3, $4)`,
        [matchId, seat.seat_index, seat.actor_id, assignedPlayers[index]],
      );
    }
    await client.query(
      `INSERT INTO match_events (match_id, revision, ordinal, event_kind, canonical_event)
       VALUES ($1, 0, 0, 'system', $2::jsonb)`,
      [matchId, JSON.stringify({ type: 'match.started', rematchOf: original.id, swapSeats })],
    );
    await client.query(
      `INSERT INTO rematch_links (original_match_id, rematch_match_id, swap_seats)
       VALUES ($1, $2, $3)`,
      [original.id, matchId, swapSeats],
    );
    return matchId;
  }

  async #lockMatch(client: PoolClient, matchId: string): Promise<LockedMatch> {
    const result = await client.query<LockedMatch>(
      `SELECT m.id, m.room_id, m.game_id, m.module_version, m.rules_version, m.state_schema_version,
              m.canonical_state, m.revision, m.lifecycle, m.outcome, m.draw_offered_by,
              m.rematch_offered_by, m.rematch_swap_seats, rl.rematch_match_id
         FROM matches m LEFT JOIN rematch_links rl ON rl.original_match_id = m.id
        WHERE m.id = $1 FOR UPDATE OF m`,
      [matchId],
    );
    const match = result.rows[0];
    if (!match) throw new DomainError('match-not-found', 404);
    return match;
  }

  async #readMatch(client: PoolClient, matchId: string): Promise<LockedMatch> {
    const result = await client.query<LockedMatch>(
      `SELECT m.id, m.room_id, m.game_id, m.module_version, m.rules_version, m.state_schema_version,
              m.canonical_state, m.revision, m.lifecycle, m.outcome, m.draw_offered_by,
              m.rematch_offered_by, m.rematch_swap_seats, rl.rematch_match_id
         FROM matches m LEFT JOIN rematch_links rl ON rl.original_match_id = m.id
        WHERE m.id = $1 FOR SHARE OF m`,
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

  async #controlsFor(client: PoolClient, match: LockedMatch, viewer: GameViewer): Promise<MatchView['controls']> {
    const available: MatchLifecycleCommand['action']['type'][] = [];
    const seats = await client.query<{ seat_kind: 'human' | 'computer' }>(
      'SELECT seat_kind FROM match_seats WHERE match_id = $1 AND revoked_at IS NULL ORDER BY seat_index',
      [match.id],
    );
    const twoHumans = seats.rows.length === 2 && seats.rows.every(seat => seat.seat_kind === 'human');
    const moduleResignation = this.#moduleForMatch(match).applyResignation !== undefined;
    if (viewer.kind === 'actor') {
      if (match.lifecycle === 'active') {
        if (moduleResignation || twoHumans) available.push('resign');
        if (twoHumans && match.draw_offered_by === null) available.push('draw.offer');
        else if (twoHumans && match.draw_offered_by !== viewer.actorId) available.push('draw.accept', 'draw.decline');
      } else if (twoHumans && match.rematch_match_id === null) {
        if (match.rematch_offered_by === null) available.push('rematch.offer');
        else if (match.rematch_offered_by !== viewer.actorId) available.push('rematch.accept', 'rematch.decline');
      }
    }
    return {
      drawOffer: match.draw_offered_by === null ? null : { actorId: match.draw_offered_by },
      rematchOffer: match.rematch_offered_by === null ? null : {
        actorId: match.rematch_offered_by,
        swapSeats: match.rematch_swap_seats,
      },
      rematchMatchId: match.rematch_match_id,
      available,
    };
  }

  async #computerTurn(client: PoolClient, matchId: string, actorId: string | undefined): Promise<MatchView['computerTurn']> {
    if (!actorId) return null;
    const result = await client.query<{ ai_level: 1 | 2 | 3 | 4 | 5 }>(
      `SELECT ai_level FROM match_seats
        WHERE match_id = $1 AND actor_id = $2 AND revoked_at IS NULL AND seat_kind = 'computer'
        FOR SHARE`,
      [matchId, actorId],
    );
    return result.rows[0] ? { actorId, level: result.rows[0].ai_level } : null;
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

  async #insertBotReceipt(
    client: PoolClient,
    matchId: string,
    playerId: string,
    commandId: string,
    payloadHash: string,
    response: BotAdvanceResponse,
    revision: number,
  ): Promise<void> {
    await client.query(
      `INSERT INTO bot_advance_receipts
        (match_id, requested_by_player_id, command_id, payload_hash, response, resulting_revision)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
      [matchId, playerId, commandId, payloadHash, JSON.stringify(response), revision],
    );
  }
}
