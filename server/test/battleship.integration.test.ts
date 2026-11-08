import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { rulesForPreset, type BattleshipPlacement, type BattleshipPreset } from '@little-game-hub/game-battleship';
import type { JsonValue } from '@little-game-hub/game-core';
import type { ComputerAdvanceCommand, GameActionCommand, MatchLifecycleCommand } from '@little-game-hub/protocol';
import { LobbyService, MatchCoordinator, createProductionRegistry } from '../src/index.js';
import { createServices, pair, resetDatabase, type Services } from './helpers.js';

let services: Services;
before(async () => { services = await createServices(); });
beforeEach(async () => { await resetDatabase(services.pool); });
after(async () => { await services.pool.end(); });

function authority() {
  const registry = createProductionRegistry();
  return {
    lobby: new LobbyService(services.pool, services.identities, registry, services.identities.hasher),
    coordinator: new MatchCoordinator(services.pool, services.identities, registry, services.identities.hasher),
  };
}

function fleet(preset: BattleshipPreset, rowOffset = 0): BattleshipPlacement[] {
  return rulesForPreset(preset).ships.map((ship, index) => ({
    id: ship.id,
    row: rowOffset + index,
    col: 0,
    orientation: 'horizontal',
  }));
}

function gameAction(matchId: string, commandId: string, expectedRevision: number, action: GameActionCommand['action']): GameActionCommand {
  return { protocolVersion: 3, type: 'game.action', matchId, commandId, expectedRevision, action };
}

function advance(matchId: string, commandId: string, expectedRevision: number): ComputerAdvanceCommand {
  return { protocolVersion: 3, type: 'match.computers.advance', matchId, commandId, expectedRevision };
}

function resign(matchId: string, commandId: string, expectedRevision: number): MatchLifecycleCommand {
  return { protocolVersion: 3, type: 'match.lifecycle', matchId, commandId, expectedRevision, action: { type: 'resign' } };
}

test('PostgreSQL authority keeps simultaneous setup private and receipts strict for Classic and Quick Fleet', async () => {
  for (const preset of ['classic', 'quick-fleet'] as const) {
    const { lobby, coordinator } = authority();
    const host = await pair(services, `${preset} host`);
    const guest = await pair(services, `${preset} guest`);
    const spectator = await pair(services, `${preset} spectator`);
    const created = await lobby.createRoom(host.sessionToken, 'battleship.naval.v1', { preset, rulesVersion: 'naval-1' });
    await lobby.joinRoom(guest.sessionToken, created.roomCode);
    await lobby.joinRoom(spectator.sessionToken, created.roomCode, 'viewer');
    await lobby.claimSeat(host.sessionToken, created.room.id, 0);
    await lobby.claimSeat(guest.sessionToken, created.room.id, 1);
    await lobby.setReady(host.sessionToken, created.room.id, true);
    await lobby.setReady(guest.sessionToken, created.room.id, true);
    const started = await lobby.startMatch(host.sessionToken, created.room.id);

    const hostPlace = gameAction(started.matchId, `${preset}_host_place`, 0,
      { type: 'place_fleet', ships: fleet(preset, 0) as unknown as JsonValue });
    const first = await coordinator.executeAction(host.sessionToken, hostPlace);
    assert.equal(first.status, 'accepted');
    assert.equal(first.status === 'accepted' && first.revision, 1);
    const duplicate = await coordinator.executeAction(host.sessionToken, hostPlace);
    assert.equal(duplicate.status, 'accepted');
    assert.equal(duplicate.duplicate, true);

    const [guestBefore, spectatorBefore] = await Promise.all([
      coordinator.getMatchView(guest.sessionToken, started.matchId, 0),
      coordinator.getMatchView(spectator.sessionToken, started.matchId, 0),
    ]);
    assert.equal((guestBefore.state as { ownFleet: unknown }).ownFleet, null);
    assert.equal((spectatorBefore.state as { ownFleet: unknown }).ownFleet, null);
    assert.deepEqual(guestBefore.events.map(event => event.event), [{ type: 'fleet_ready', actorId: 'seat_1' }]);
    assert.equal(JSON.stringify(guestBefore.events).includes('orientation'), false);
    assert.equal(JSON.stringify(spectatorBefore.events).includes('orientation'), false);

    const staleGuest = await coordinator.executeAction(guest.sessionToken,
        gameAction(started.matchId, `${preset}_guest_stale`, 0,
          { type: 'place_fleet', ships: fleet(preset, preset === 'classic' ? 5 : 4) as unknown as JsonValue }));
    assert.equal(staleGuest.status, 'rejected');
    if (staleGuest.status === 'rejected') assert.equal(staleGuest.code, 'revision-conflict');
    const crossActorReuse = await coordinator.executeAction(guest.sessionToken,
      gameAction(started.matchId, `${preset}_host_place`, 1,
        { type: 'place_fleet', ships: fleet(preset, preset === 'classic' ? 5 : 4) as unknown as JsonValue }));
    assert.equal(crossActorReuse.status, 'accepted', 'command IDs are independently scoped to each authoritative actor');
    await assert.rejects(
      coordinator.executeAction(guest.sessionToken,
        gameAction(started.matchId, `${preset}_host_place`, 2, { type: 'fire', row: 0, col: 0 })),
      (error: unknown) => (error as { code?: string }).code === 'command-id-reused',
    );
    const hostView = await coordinator.getMatchView(host.sessionToken, started.matchId, 0);
    const guestView = await coordinator.getMatchView(guest.sessionToken, started.matchId, 0);
    const spectatorView = await coordinator.getMatchView(spectator.sessionToken, started.matchId, 0);
    assert.equal((hostView.state as { ownFleet: unknown[] }).ownFleet.length, preset === 'classic' ? 5 : 3);
    assert.equal((guestView.state as { ownFleet: unknown[] }).ownFleet.length, preset === 'classic' ? 5 : 3);
    assert.equal((spectatorView.state as { ownFleet: unknown }).ownFleet, null);
    assert.equal(JSON.stringify(spectatorView).includes('orientation'), false, 'spectators never receive fleet geometry');

    const turnActor = (hostView.state as { turnActorId: string }).turnActorId;
    const shooter = turnActor === 'seat_1' ? host : guest;
    const shot = await coordinator.executeAction(shooter.sessionToken,
      gameAction(started.matchId, `${preset}_shot`, 2, { type: 'fire', row: 0, col: 0 }));
    assert.equal(shot.status, 'accepted');
    const other = turnActor === 'seat_1' ? guest : host;
    const terminal = await coordinator.executeAction(other.sessionToken, resign(started.matchId, `${preset}_resign`, 3));
    assert.equal(terminal.status, 'accepted');
    const terminalSpectator = await coordinator.getMatchView(spectator.sessionToken, started.matchId, 0);
    assert.equal(terminalSpectator.lifecycle, 'completed');
    assert.equal((terminalSpectator.state as { ownFleet: unknown }).ownFleet, null);
    assert.equal(JSON.stringify(terminalSpectator).includes('orientation'), false, 'terminal projections do not reveal surviving fleets');

    const stored = await services.pool.query<{ receipts: string; events: string; settings: Record<string, unknown> }>(
      `SELECT (SELECT count(*) FROM command_receipts WHERE match_id=$1)::text AS receipts,
              (SELECT count(*) FROM match_events WHERE match_id=$1)::text AS events,
              r.settings
         FROM matches m JOIN rooms r ON r.id=m.room_id WHERE m.id=$1`,
      [started.matchId],
    );
    assert.deepEqual(stored.rows[0]!.settings, { preset, rulesVersion: 'naval-1' });
    assert.equal(stored.rows[0]!.receipts, '5');
    assert(Number(stored.rows[0]!.events) >= 5);
  }
});

test('PostgreSQL bot advancement finds the eligible Battleship computer in either seat order', async () => {
  for (const computerSeat of [0, 1] as const) {
    const { lobby, coordinator } = authority();
    const host = await pair(services, `bot-order-${computerSeat}`);
    const created = await lobby.createRoom(host.sessionToken, 'battleship.naval.v1', { preset: 'quick-fleet', rulesVersion: 'naval-1' });
    await lobby.setComputerSeat(host.sessionToken, created.room.id, computerSeat, 3);
    await lobby.claimSeat(host.sessionToken, created.room.id, computerSeat === 0 ? 1 : 0);
    await lobby.setReady(host.sessionToken, created.room.id, true);
    const started = await lobby.startMatch(host.sessionToken, created.room.id);
    const before = await coordinator.getMatchView(host.sessionToken, started.matchId, 0);
    assert.equal(before.computerTurn?.actorId, `seat_${computerSeat + 1}`);
    const command = advance(started.matchId, `bot_setup_${computerSeat}`, 0);
    const result = await coordinator.advanceComputers(host.sessionToken, command);
    assert.equal(result.status, 'accepted');
    if (result.status !== 'accepted') continue;
    assert.equal(result.actions, 1);
    assert.equal(result.complete, true);
    const duplicate = await coordinator.advanceComputers(host.sessionToken, command);
    assert.equal(duplicate.duplicate, true);
    const after = await coordinator.getMatchView(host.sessionToken, started.matchId, 0);
    const phase = after.phase as { id: string; eligibleActors: string[] };
    assert.equal(phase.id, 'setup');
    assert.deepEqual(phase.eligibleActors, [`seat_${computerSeat === 0 ? 2 : 1}`]);
    assert.equal(after.computerTurn, null);
  }
});

test('Battleship room settings reject unsupported variants before persistence', async () => {
  const { lobby } = authority();
  const host = await pair(services, 'invalid-settings-host');
  const invalidSettings: unknown[] = [
    {},
    { preset: 'salvo', rulesVersion: 'naval-1' },
    { preset: 'classic', rulesVersion: 'naval-2' },
    { preset: 'classic', rulesVersion: 'naval-1', sonar: true },
  ];
  for (const settings of invalidSettings) {
    await assert.rejects(
      lobby.createRoom(host.sessionToken, 'battleship.naval.v1', settings as JsonValue),
      (error: unknown) => (error as { code?: string }).code === 'invalid-game-settings',
    );
  }
  assert.equal((await lobby.listRooms(host.sessionToken)).rooms.length, 0);
});
