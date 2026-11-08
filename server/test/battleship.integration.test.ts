import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type { WebSocket } from 'ws';
import { rulesForPreset, type BattleshipPlacement, type BattleshipPreset } from '@little-game-hub/game-battleship';
import type { JsonValue } from '@little-game-hub/game-core';
import type { ComputerAdvanceCommand, GameActionCommand, MatchLifecycleCommand } from '@little-game-hub/protocol';
import { LobbyService, LoopbackTlsTransport, MatchCoordinator, createProductionRegistry } from '../src/index.js';
import { createServices, httpsJson, openWebSocket, pair, resetDatabase, tlsMaterial, type Services } from './helpers.js';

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

async function waitForSocket(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('Expected Battleship socket update did not arrive');
    await delay(10);
  }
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

test('PostgreSQL actual HTTP fire reaches actor and spectator WSS projections and revoked observers get no future update', async () => {
  const { lobby, coordinator } = authority();
  const host = await pair(services, 'HTTP Battleship host');
  const guest = await pair(services, 'HTTP Battleship guest');
  const spectator = await pair(services, 'HTTP Battleship spectator');
  const created = await lobby.createRoom(host.sessionToken, 'battleship.naval.v1', { preset: 'quick-fleet', rulesVersion: 'naval-1' });
  await lobby.joinRoom(guest.sessionToken, created.roomCode);
  await lobby.joinRoom(spectator.sessionToken, created.roomCode, 'viewer');
  await lobby.claimSeat(host.sessionToken, created.room.id, 0);
  await lobby.claimSeat(guest.sessionToken, created.room.id, 1);
  await lobby.setReady(host.sessionToken, created.room.id, true);
  await lobby.setReady(guest.sessionToken, created.room.id, true);
  const started = await lobby.startMatch(host.sessionToken, created.room.id);
  const hostFleet = fleet('quick-fleet', 0), guestFleet = fleet('quick-fleet', 4);
  await coordinator.executeAction(host.sessionToken, gameAction(started.matchId, 'http_pg_host_fleet', 0,
    { type: 'place_fleet', ships: hostFleet as unknown as JsonValue }));
  await coordinator.executeAction(guest.sessionToken, gameAction(started.matchId, 'http_pg_guest_fleet', 1,
    { type: 'place_fleet', ships: guestFleet as unknown as JsonValue }));
  const current = await coordinator.getMatchView(host.sessionToken, started.matchId, 0);
  const turnActorId = (current.state as { turnActorId: string }).turnActorId;
  const shooter = turnActorId === 'seat_1' ? host : guest;
  const observer = turnActorId === 'seat_1' ? guest : host;
  const observerFleet = turnActorId === 'seat_1' ? guestFleet : hostFleet;
  const target = turnActorId === 'seat_1' ? { row: 4, col: 0 } : { row: 0, col: 0 };
  const tls = await tlsMaterial();
  const transport = new LoopbackTlsTransport({
    tls, allowedOrigin: 'https://app.test', identities: services.identities, lobby, coordinator,
    limits: { rateLimitPerMinute: 10_000 },
  });
  const originalGetMatchView = coordinator.getMatchView;
  const listener = await transport.listen();
  let actorSocket: WebSocket | undefined, spectatorSocket: WebSocket | undefined;
  const actorMessages: Record<string, any>[] = [], spectatorMessages: Record<string, any>[] = [];
  let revokedActorFanoutRead: ReturnType<MatchCoordinator['getMatchView']> | undefined;
  try {
    actorSocket = await openWebSocket(listener.origin, tls.cert, observer.sessionToken);
    spectatorSocket = await openWebSocket(listener.origin, tls.cert, spectator.sessionToken);
    actorSocket.on('message', raw => actorMessages.push(JSON.parse(raw.toString())));
    spectatorSocket.on('message', raw => spectatorMessages.push(JSON.parse(raw.toString())));
    for (const socket of [actorSocket, spectatorSocket]) socket.send(JSON.stringify({
      protocolVersion: 3, type: 'match.reconcile', matchId: started.matchId, knownRevision: 2,
    }));
    await waitForSocket(() => actorMessages.length === 1 && spectatorMessages.length === 1);

    const fired = await httpsJson({
      origin: listener.origin, method: 'POST', path: `/v1/matches/${started.matchId}/actions`, ca: tls.cert,
      token: shooter.sessionToken,
      body: gameAction(started.matchId, 'http_pg_fire', 2, { type: 'fire', ...target }),
    });
    assert.equal(fired.status, 200);
    assert.equal((fired.body as { revision: number }).revision, 3);
    await waitForSocket(() => actorMessages.length === 2 && spectatorMessages.length === 2);
    const actorUpdate = actorMessages[1]!, spectatorUpdate = spectatorMessages[1]!;
    assert.equal(actorUpdate.type, 'match.update');assert.equal(actorUpdate.revision, 3);
    assert.deepEqual(actorUpdate.state.ownFleet, observerFleet);
    assert.equal(actorUpdate.state.players.some((player: Record<string, unknown>) => 'fleet' in player || 'ownFleet' in player), false);
    assert.equal(spectatorUpdate.type, 'match.update');assert.equal(spectatorUpdate.revision, 3);
    assert.equal(spectatorUpdate.state.ownFleet, null);
    assert.equal(JSON.stringify(spectatorUpdate).includes('orientation'), false);
    assert.equal(JSON.stringify(spectatorUpdate).includes('privateReceipt'), false);
    const socketEvent = spectatorUpdate.events.find((event: any) => event.event.type === 'shot_resolved');
    assert.deepEqual(socketEvent.event, { type: 'shot_resolved', actorId: turnActorId,
      targetActorId: turnActorId === 'seat_1' ? 'seat_2' : 'seat_1', ...target, result: 'hit', sunkShip: null });
    const polled = await httpsJson({ origin: listener.origin, method: 'GET',
      path: `/v1/matches/${started.matchId}?sinceRevision=2`, ca: tls.cert, token: spectator.sessionToken });
    assert.equal(polled.status, 200);
    assert.equal((polled.body as any).revision, spectatorUpdate.revision);
    assert.deepEqual((polled.body as any).state, spectatorUpdate.state);
    assert.deepEqual((polled.body as any).events, spectatorUpdate.events);

    const revoked = await httpsJson({ origin: listener.origin, method: 'POST', path: '/v1/sessions/revoke',
      ca: tls.cert, token: observer.sessionToken });
    assert.equal(revoked.status, 200);
    coordinator.getMatchView = (...args: Parameters<MatchCoordinator['getMatchView']>) => {
      const read = originalGetMatchView.apply(coordinator, args);
      if (args[0] === observer.sessionToken && args[1] === started.matchId && args[2] === 3
        && revokedActorFanoutRead === undefined) {
        revokedActorFanoutRead = read;
        void read.catch(() => {});
      }
      return read;
    };
    const offered = await httpsJson({ origin: listener.origin, method: 'POST', path: `/v1/matches/${started.matchId}/commands`,
      ca: tls.cert, token: shooter.sessionToken,
      body: { protocolVersion: 3, type: 'match.lifecycle', matchId: started.matchId, commandId: 'http_pg_after_revoke',
        expectedRevision: 3, action: { type: 'draw.offer' } } });
    assert.equal(offered.status, 200);
    await waitForSocket(() => revokedActorFanoutRead !== undefined);
    await assert.rejects(revokedActorFanoutRead!, { code: 'session-revoked' });
    await waitForSocket(() => spectatorMessages.some(message => message.revision === 4));
    assert.equal(actorMessages.length, 2, 'revoked actor session receives no future committed fanout');
    assert.equal((await httpsJson({ origin: listener.origin, method: 'GET', path: `/v1/matches/${started.matchId}`,
      ca: tls.cert, token: observer.sessionToken })).status, 401);
  } finally {
    coordinator.getMatchView = originalGetMatchView;
    actorSocket?.close();spectatorSocket?.close();await transport.close();
  }
});
