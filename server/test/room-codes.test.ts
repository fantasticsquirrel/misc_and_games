import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { Pool, PoolClient } from 'pg';
import { DomainError } from '../src/errors.js';
import { IdentityService } from '../src/identity.js';
import { LobbyService, ROOM_CODE_ALLOCATION_ATTEMPTS, type RoomView } from '../src/lobby.js';
import { createProductionRegistry } from '../src/modules.js';
import { createCredential, createRoomCode, createSecretHasher, normalizeRoomCode, ROOM_ALPHABET, ROOM_CODE_LENGTH, validCredential, validRoomCode } from '../src/security.js';

const gameId = 'chess.casual.v1';
const hasher = createSecretHasher(Buffer.alloc(32, 7));
const ttl = 8 * 60 * 60 * 1000;
type StoredRoom = { id: string; codeHash: string; expires: Date; status: string; max_members: number; max_seats: number; game_id: string; settings: object };

/** Source-only PostgreSQL contract model: UNIQUE reservations wait for concurrent
 * transactions, DO NOTHING returns no row on a code collision, rollback releases
 * reservations. This is not a substitute for the real PostgreSQL integration gate. */
function database() {
  const rooms = new Map<string, StoredRoom>();
  const pending = new Map<string, Promise<void>>();
  const queries: { sql: string; values: unknown[] }[] = [];
  const admissions: unknown[][] = [];
  let insertionError: Error | undefined;
  const pool = { connect: async () => {
    let complete!: () => void;
    const done = new Promise<void>(resolve => { complete = resolve; });
    const staged = new Map<string, StoredRoom>();
    const members: unknown[][] = [];
    return { release() {}, async query(raw: string, values: unknown[] = []) {
      const sql = raw.replace(/\s+/g, ' ').trim(); queries.push({ sql, values });
      let rows: unknown[] = [];
      if (sql.startsWith('INSERT INTO rooms')) {
        if (insertionError) throw insertionError;
        assert.match(sql, /ON CONFLICT \(code_hash\) DO NOTHING RETURNING id$/);
        const hash = String(values[1]);
        while (pending.has(hash)) await pending.get(hash);
        if (!rooms.has(hash)) {
          pending.set(hash, done);
          const row: StoredRoom = { id: String(values[0]), codeHash: hash, expires: values[2] as Date,
            status: 'lobby', max_members: Number(values[8]), max_seats: Number(values[7]), game_id: String(values[3]), settings: JSON.parse(String(values[4])) };
          staged.set(hash, row); rows = [{ id: row.id }];
        }
      } else if (sql.startsWith('INSERT INTO room_members')) members.push(values);
      else if (sql.includes('FROM rooms WHERE code_hash')) {
        const row = rooms.get(String(values[0]));
        if (row) rows = [{ ...row, expired: row.expires.getTime() <= Date.now() }];
      } else if (sql.startsWith('SELECT count')) rows = [{ count: '1', viewers: '0' }];
      else if (sql === 'COMMIT') {
        for (const [hash, row] of staged) { rooms.set(hash, row); pending.delete(hash); }
        admissions.push(...members); complete();
      } else if (sql === 'ROLLBACK') { for (const hash of staged.keys()) pending.delete(hash); complete(); }
      return { rows, rowCount: rows.length };
    } };
  } } as unknown as Pool;
  const identities = { lockSession: async (_client: unknown, token: string) => {
    if (!token.startsWith('paired:')) throw new DomainError('authentication-required', 401);
    return { playerId: token.slice(7), sessionId: token, deviceId: 'device' };
  }, assertSessionCurrent: async () => {} } as unknown as IdentityService;
  function lobby(generate: () => string = createRoomCode) {
    const service = new LobbyService(pool, identities, createProductionRegistry(), hasher, ttl, generate);
    service.getRoom = async (_token, id) => ({ id }) as RoomView;
    return service;
  }
  function reserve(code: string, status = 'lobby', expires = new Date(Date.now() + ttl)) {
    const hash = hasher.hash('room', code);
    const row: StoredRoom = { id: `old-${code}`, codeHash: hash, status, expires, max_members: 10, max_seats: 2, game_id: gameId, settings: {} };
    rooms.set(hash, row); return row;
  }
  return { rooms, queries, admissions, identities, lobby, reserve, failInsertion: (error: Error) => { insertionError = error; } };
}
function sequence(...codes: string[]) { let index = 0; return () => { assert(index < codes.length, 'unexpected extra random draw'); return codes[index++]!; }; }

// The fixture checks the entire alphabet and exclusive bound without a flaky
// statistical uniqueness assertion (collisions are legal and handled below).
test('room generator makes exactly four unbiased alphabet draws; deterministic fixtures reach every character', t => {
  assert.equal(ROOM_CODE_LENGTH, 4); assert.equal(ROOM_ALPHABET.length, 32);
  assert.equal(new Set(ROOM_ALPHABET).size, 32); assert.equal(32 ** 4, 1_048_576);
  assert.doesNotMatch(ROOM_ALPHABET, /[IO01]/);
  for (let start = 0; start < 32; start += 4) {
    let calls = 0;
    assert.equal(createRoomCode(max => { assert.equal(max, 32); return start + calls++; }), ROOM_ALPHABET.slice(start, start + 4));
    assert.equal(calls, 4);
  }
  t.mock.method(Math, 'random', () => { throw new Error('noncryptographic random forbidden'); });
  for (let index = 0; index < 128; index += 1) assert.match(createRoomCode(), /^[A-HJ-NP-Z2-9]{4}$/);
});

test('pairing, device and session secrets retain 32 bytes and cannot be replaced by room codes', () => {
  for (const prefix of ['pair', 'dev', 'sess'] as const) {
    const credential = createCredential(prefix);
    assert.equal(validCredential(credential, prefix), true);
    assert.equal(Buffer.from(credential.slice(prefix.length + 1), 'base64url').length, 32);
    assert.equal(validCredential('AB23', prefix), false);
    assert.equal(validCredential(`${prefix}_AB23`, prefix), false);
    assert.equal(validRoomCode(credential), false);
  }
});

test('validation accepts only four or legacy ten ASCII characters, with safe case/outer-space normalization', () => {
  for (const value of ['AB23', 'ABCDEFGH23']) {
    assert.equal(validRoomCode(value), true);
    assert.equal(normalizeRoomCode(` \t${value.toLowerCase()}\n`), value);
    assert.equal(validRoomCode(value.toLowerCase()), false);
  }
  for (const value of ['', 'ABC', 'ABCDE', 'ABCDEFGH2', 'ABCDEFGH234', 'AB 2', 'A-B2', 'AB01', 'ABIO', 'ＡＢ２３', 'abß', 'abı2']) {
    assert.equal(validRoomCode(normalizeRoomCode(value)), false, value);
  }
});

test('new room inserts only a keyed hash and host membership; code is an admission hint', async () => {
  const h = database(), before = Date.now();
  const created = await h.lobby(sequence('AB23')).createRoom('paired:host', gameId, {});
  assert.equal(created.roomCode, 'AB23'); assert.equal(h.rooms.size, 1);
  const stored = [...h.rooms.values()][0]!;
  assert.equal(stored.id, created.room.id); assert.equal(stored.codeHash, hasher.hash('room', 'AB23'));
  assert.match(stored.codeHash, /^[a-f0-9]{64}$/);
  assert(stored.expires.getTime() >= before + ttl && stored.expires.getTime() <= Date.now() + ttl);
  assert.deepEqual(h.admissions, [[created.room.id, 'host']]);
  assert.equal(JSON.stringify(h.queries).includes('AB23'), false);
  assert.equal(JSON.stringify(created.room).includes('AB23'), false);
});

test('active, expired and closed codes stay reserved; bounded retries neither reset nor recycle rooms', async () => {
  const h = database();
  const old = [h.reserve('AAAA'), h.reserve('BBBB', 'started', new Date(0)), h.reserve('CCCC', 'closed')];
  const before = JSON.stringify(old);
  const created = await h.lobby(sequence('AAAA', 'BBBB', 'CCCC', 'DDDD')).createRoom('paired:host', gameId, {});
  assert.equal(created.roomCode, 'DDDD'); assert.equal(h.rooms.size, 4); assert.equal(JSON.stringify(old), before);
  assert.equal(h.queries.filter(query => query.sql.startsWith('INSERT INTO rooms')).length, 4);
  assert.equal(h.admissions.length, 1);
  assert.equal(h.queries.some(query => /^(UPDATE|DELETE)/.test(query.sql)), false);
});

test('concurrent creators racing for the same code each get a distinct authoritative reservation', async () => {
  const h = database();
  const created = await Promise.all([
    h.lobby(sequence('AB23', 'CD45')).createRoom('paired:one', gameId, {}),
    h.lobby(sequence('AB23', 'EF67')).createRoom('paired:two', gameId, {}),
  ]);
  assert.equal(new Set(created.map(value => value.roomCode)).size, 2);
  assert.equal(new Set(created.map(value => value.room.id)).size, 2);
  assert.equal(h.rooms.size, 2); assert.equal(h.admissions.length, 2);
  assert.equal(h.queries.filter(query => query.sql.startsWith('INSERT INTO rooms')).length, 3);
  assert.equal(h.queries.filter(query => query.sql.includes('SELECT') && query.sql.includes('code_hash')).length, 0);
});

test('persistent collisions fail after the fixed attempt budget with no orphan room or membership', async () => {
  const h = database(); h.reserve('AB23'); let draws = 0;
  await assert.rejects(h.lobby(() => { draws++; return 'AB23'; }).createRoom('paired:host', gameId, {}), { code: 'room-code-unavailable', status: 503 });
  assert.equal(draws, ROOM_CODE_ALLOCATION_ATTEMPTS); assert.equal(draws, 32);
  assert.equal(h.rooms.size, 1); assert.equal(h.admissions.length, 0);
  assert.equal(h.queries.at(-1)!.sql, 'ROLLBACK');
});

test('unrelated database errors are not swallowed as a collision or retried', async () => {
  const h = database(), failure = Object.assign(new Error('other unique constraint'), { code: '23505', constraint: 'rooms_pkey' });
  h.failInsertion(failure); let draws = 0;
  await assert.rejects(h.lobby(() => { draws++; return 'AB23'; }).createRoom('paired:host', gameId, {}), error => error === failure);
  assert.equal(draws, 1); assert.equal(h.rooms.size, 0); assert.equal(h.admissions.length, 0);
});

test('failed final session recheck rolls back the code and membership together', async () => {
  const h = database();
  h.identities.assertSessionCurrent = async () => { throw new DomainError('session-revoked', 401); };
  await assert.rejects(h.lobby(sequence('AB23')).createRoom('paired:host', gameId, {}), { code: 'session-revoked' });
  assert.equal(h.rooms.size, 0); assert.equal(h.admissions.length, 0);
});

test('codes are scoped to this host database, not a global service', async () => {
  const one = database(), two = database();
  const created = await Promise.all([one, two].map(h => h.lobby(sequence('AB23')).createRoom('paired:host', gameId, {})));
  assert.deepEqual(created.map(value => value.roomCode), ['AB23', 'AB23']);
});

for (const code of ['AB23', 'ABCDEFGH23']) {
  test(`${code.length}-character code admits only a paired identity, with normalization and no seat grant`, async () => {
    const h = database(), old = h.reserve(code), lobby = h.lobby();
    const joined = await lobby.joinRoom('paired:guest', ` ${code.toLowerCase()}\n`);
    assert.equal(joined.id, old.id);
    assert.deepEqual(h.admissions, [[old.id, 'guest', 'member']]);
    assert.equal(h.queries.some(query => /room_seats|match_seats/.test(query.sql)), false);
    const previous = h.queries.length;
    await assert.rejects(lobby.joinRoom('unpaired', code), { code: 'authentication-required' });
    assert.equal(h.queries.slice(previous).some(query => query.sql.includes('FROM rooms')), false);
    assert.equal(h.admissions.length, 1);
  });
  test(`${code.length}-character expiry and closure reject admission without altering the old room`, async () => {
    for (const [status, expires, expected] of [['lobby', new Date(0), 'room-code-expired'], ['closed', new Date(Date.now() + ttl), 'room-not-joinable']] as const) {
      const h = database(), old = h.reserve(code, status, expires), before = JSON.stringify(old);
      await assert.rejects(h.lobby().joinRoom('paired:guest', code), { code: expected });
      assert.equal(h.admissions.length, 0); assert.equal(JSON.stringify(old), before);
    }
  });
}

test('unpaired creators never draw a code or write a room; invalid join strings never look up a room', async () => {
  const h = database();
  await assert.rejects(h.lobby(() => { throw new Error('must authenticate first'); }).createRoom('unpaired', gameId, {}), { code: 'authentication-required' });
  await assert.rejects(h.lobby().joinRoom('paired:guest', 'AB01'), { code: 'invalid-room-code' });
  assert.equal(h.queries.some(query => /INSERT|SELECT/.test(query.sql)), false);
});

test('late short-code viewers receive viewer-only membership and no seat even after start', async () => {
  const h = database(), room = h.reserve('AB23', 'started');
  await h.lobby().joinRoom('paired:viewer', 'AB23', 'viewer');
  assert.deepEqual(h.admissions, [[room.id, 'viewer', 'viewer']]);
  assert.equal(h.queries.some(query => /room_seats|match_seats/.test(query.sql)), false);
  await assert.rejects(h.lobby().joinRoom('paired:player', 'AB23'), { code: 'room-not-joinable' });
});

test('unique database constraint, private-LAN boundary, bearer gate and source rate limit remain in place', () => {
  const migration = readFileSync(new URL('../../migrations/001_phase_b.sql', import.meta.url), 'utf8');
  assert.match(migration.slice(migration.indexOf('CREATE TABLE IF NOT EXISTS rooms')), /code_hash char\(64\) NOT NULL UNIQUE/);
  const transport = readFileSync(new URL('../../src/transport.ts', import.meta.url), 'utf8');
  assert.match(transport, /rateLimitPerMinute: 120/);
  const handler = transport.slice(transport.indexOf('async #handleHttp'));
  const join = handler.indexOf("url.pathname === '/v1/rooms/join'");
  for (const guard of ['this.boundary.allowsSource(source)', 'this.#limiter.take(source)', 'const token = bearerToken(request)']) {
    assert(handler.indexOf(guard) >= 0 && handler.indexOf(guard) < join);
  }
  const coordinator = readFileSync(new URL('../../src/coordinator.ts', import.meta.url), 'utf8');
  assert.match(coordinator, /this\.hasher\.hash\('room', `rematch:\$\{roomId\}`\)/);
  assert.doesNotMatch(coordinator, /createRoomCode/);
});


for (const code of ['AB23', 'ABCDEFGH23']) test(`${code.length}-character room codes cannot pass the real identity service gates`, async () => {
  const identities = new IdentityService({} as Pool, hasher);
  const client = { query: async () => { throw new Error('must reject before credential lookup'); } } as unknown as PoolClient;
  await assert.rejects(identities.lockSession(client, code), { code: 'authentication-required' });
  await assert.rejects(identities.redeemPairingCode(code, 'Unpaired'), { code: 'invalid-pairing-code' });
  await assert.rejects(identities.resumeDevice(code), { code: 'authentication-required' });
});
