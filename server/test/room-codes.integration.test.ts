import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { LobbyService, ROOM_CODE_ALLOCATION_ATTEMPTS } from '../src/lobby.js';
import { createServices, pair, resetDatabase, type Services } from './helpers.js';
import { TEST_GAME_ID } from './test-game.js';

// Run only through the repository's isolated PostgreSQL integration runner after
// the build hold is lifted. Never point this suite at a live household database.
let services: Services;
before(async () => { services = await createServices(); });
beforeEach(async () => { await resetDatabase(services.pool); });
after(async () => { if (services) await services.pool.end(); });
function fixed(...codes: string[]) { let draw = 0; return () => { assert(draw < codes.length); return codes[draw++]!; }; }
function lobby(generate: () => string) {
  return new LobbyService(services.pool, services.identities, services.registry, services.identities.hasher, 8 * 60 * 60 * 1000, generate);
}

test('PostgreSQL unique constraint arbitrates simultaneous four-character room reservations', async () => {
  const [one, two] = await Promise.all([pair(services, 'One'), pair(services, 'Two')]);
  const created = await Promise.all([
    lobby(fixed('AB23', 'CD45')).createRoom(one.sessionToken, TEST_GAME_ID, { target: 3 }),
    lobby(fixed('AB23', 'EF67')).createRoom(two.sessionToken, TEST_GAME_ID, { target: 3 }),
  ]);
  assert.equal(new Set(created.map(result => result.roomCode)).size, 2);
  assert.equal(new Set(created.map(result => result.room.id)).size, 2);
  const rooms = await services.pool.query('SELECT id, code_hash FROM rooms');
  assert.equal(rooms.rowCount, 2);
  for (const createdRoom of created) {
    assert.match(createdRoom.roomCode, /^[A-HJ-NP-Z2-9]{4}$/);
    assert.equal(rooms.rows.find(row => row.id === createdRoom.room.id)?.code_hash, services.identities.hasher.hash('room', createdRoom.roomCode));
  }
});

test('PostgreSQL keeps expired codes reserved, bounds failed allocation, and leaves saved rooms intact', async () => {
  const host = await pair(services, 'Host');
  const first = await lobby(fixed('AB23')).createRoom(host.sessionToken, TEST_GAME_ID, { target: 3 });
  await services.pool.query("UPDATE rooms SET code_expires_at = clock_timestamp() - interval '1 second' WHERE id = $1", [first.room.id]);
  let draws = 0;
  await assert.rejects(lobby(() => { draws++; return 'AB23'; }).createRoom(host.sessionToken, TEST_GAME_ID, { target: 3 }), { code: 'room-code-unavailable' });
  assert.equal(draws, ROOM_CODE_ALLOCATION_ATTEMPTS);
  const second = await lobby(fixed('AB23', 'CD45')).createRoom(host.sessionToken, TEST_GAME_ID, { target: 3 });
  assert.equal(second.roomCode, 'CD45');
  assert.equal((await services.pool.query('SELECT id FROM rooms')).rowCount, 2);
  assert.equal((await services.lobby.getRoom(host.sessionToken, first.room.id)).id, first.room.id);
  await assert.rejects(services.lobby.joinRoom(host.sessionToken, 'AB23'), { code: 'room-code-expired' });
});

test('persisted ten-character rooms still join with case and outer whitespace; four characters never authenticate a device', async () => {
  const host = await pair(services, 'Host'), guest = await pair(services, 'Guest');
  const created = await lobby(fixed('AB23')).createRoom(host.sessionToken, TEST_GAME_ID, { target: 3 });
  await services.pool.query('UPDATE rooms SET code_hash = $1 WHERE id = $2', [services.identities.hasher.hash('room', 'ABCDEFGH23'), created.room.id]);
  const joined = await services.lobby.joinRoom(guest.sessionToken, ' abcdefgh23\n');
  assert.equal(joined.id, created.room.id);
  assert.equal(joined.members.find(member => member.playerId === guest.playerId)?.seatIndex, null);
  await assert.rejects(services.lobby.joinRoom('AB23', 'ABCDEFGH23'), { code: 'authentication-required' });
  await assert.rejects(services.identities.redeemPairingCode('AB23', 'Unpaired'), { code: 'invalid-pairing-code' });
});
