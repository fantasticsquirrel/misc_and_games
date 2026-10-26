import assert from 'node:assert/strict';
import test from 'node:test';
import type { Pool } from 'pg';
import { PairingRequestService, normalizePairingRequestName, parsePairingRequestSnapshot } from '../src/pairing-requests.js';
import { parsePairingDecisionInput, parsePairingRequestArguments } from '../src/pairing-requests-cli.js';
import { createSecretHasher } from '../src/security.js';
import type { PairedIdentity } from '../src/identity.js';

const ID = '11111111-1111-4111-8111-111111111111';
const PROOF = `req_${'A'.repeat(43)}`;
const hasher = createSecretHasher(Buffer.alloc(32, 7));
const SNAPSHOT = { requestId: ID, displayName: 'Alex', deviceLabel: 'Tablet', comparisonCode: '012345', expiresAt: '2099-01-01T00:00:00.000Z' };
const identity = { sessionId: ID, deviceId: ID, playerId: ID, displayName: 'Alex', deviceCredential: `dev_${'D'.repeat(43)}`,
  sessionToken: `sess_${'S'.repeat(43)}`, sessionExpiresAt: '2099-01-01T12:00:00.000Z' } satisfies PairedIdentity;
function row(extra: Record<string, unknown> = {}) {
  return { id: ID, proof_hash: hasher.hash('pairing', `request-proof:${PROOF}`), source_hash: hasher.hash('pairing', 'request-source:192.168.1.2'),
    display_name: 'Alex', device_label: 'Tablet', comparison_code: '012345', expires_at: new Date(SNAPSHOT.expiresAt),
    status: 'pending', expired: false, cleanup_expired: false, device_id: null, ...extra };
}

/** Query-contract fixture only; real transactional/race proof lives in integration tests. */
function harness(initial = [row()]) {
  let rows = initial, issued = 0;
  const queries: { sql: string; values: unknown[] }[] = [];
  const query = async (sql: string, values: unknown[] = []) => {
    queries.push({ sql, values });
    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql) || sql.includes('pg_advisory_xact_lock')) return { rows: [] };
    if (sql.startsWith('DELETE FROM pairing_requests')) { rows = rows.filter(value => !(value.expired && !value.device_id) && !value.cleanup_expired); return { rows: [] }; }
    if (sql === 'SELECT source_hash, comparison_code FROM pairing_requests') return { rows };
    if (sql.startsWith('INSERT INTO pairing_requests')) {
      const inserted = row({ id: values[0], proof_hash: values[1], source_hash: values[2], display_name: values[3], device_label: values[4], comparison_code: values[5] });
      rows.push(inserted); return { rows: [inserted] };
    }
    if (sql.includes('FROM pairing_requests WHERE id = $1')) return { rows: rows.filter(value => value.id === values[0]) };
    if (sql.includes("WHERE status = 'pending'")) return { rows: rows.filter(value => value.status === 'pending' && !value.expired) };
    if (sql.startsWith('UPDATE pairing_requests')) {
      const target = rows.find(value => value.id === values[0]);
      if (target) {
        if (sql.includes("status = 'completed'")) { target.status = 'completed'; target.device_id = values[1] as null; }
        else if (sql.includes("status = 'cancelled'")) target.status = 'cancelled';
        else target.status = values[1] as string;
      }
      return { rows: [] };
    }
    if (sql.startsWith('UPDATE devices') || sql.startsWith('UPDATE sessions')) return { rows: [] };
    throw new Error(`Unexpected test SQL: ${sql}`);
  };
  const pool = { query, connect: async () => ({ query, release() {} }) } as unknown as Pool;
  const service = new PairingRequestService(pool, hasher, async () => { issued += 1; return identity; });
  return { service, queries, issued: () => issued, rows: () => rows };
}

test('new guest names normalize predictably and reject invisible/control strings', () => {
  assert.equal(normalizePairingRequestName('  Ａlex   Smith ', 40), 'Alex Smith');
  for (const value of ['', ' '.repeat(20), 'a\n', 'a\0', 'a\u200b', 'a\u202e', 'a\ud800', 'a'.repeat(41)]) {
    assert.throws(() => normalizePairingRequestName(value, 40), { code: 'invalid-request' });
  }
});

test('local decision schema binds the exact bounded immutable snapshot', () => {
  assert.deepEqual(parsePairingRequestSnapshot(SNAPSHOT), SNAPSHOT);
  for (const value of [null, [], {}, { ...SNAPSHOT, extra: true }, { ...SNAPSHOT, requestId: 'bad' },
    { ...SNAPSHOT, comparisonCode: '12345' }, { ...SNAPSHOT, expiresAt: '2099-02-30T00:00:00.000Z' },
    { ...SNAPSHOT, displayName: ' Alex' }, { ...SNAPSHOT, deviceLabel: 'a\u200b' }]) {
    assert.throws(() => parsePairingRequestSnapshot(value), { code: 'invalid-request' });
  }
});

test('local CLI only accepts fixed operations, explicit config and acknowledgement', () => {
  const suffix = ['--config', '/etc/little-game-hub/server.json', '--acknowledgement', 'I_ACKNOWLEDGE_LOCAL_PAIRING_APPROVAL'];
  for (const operation of ['list', 'approve', 'deny']) assert.equal(parsePairingRequestArguments([operation, ...suffix]).operation, operation);
  for (const args of [[], ['approve', ...suffix, 'extra'], ['issue', ...suffix], ['approve', '--config', '../file', ...suffix.slice(2)], ['list', ...suffix.slice(0, -1), 'yes']]) {
    assert.throws(() => parsePairingRequestArguments(args), /Usage/);
  }
  assert.deepEqual(parsePairingDecisionInput(JSON.stringify(SNAPSHOT)), SNAPSHOT);
  assert.throws(() => parsePairingDecisionInput('x'.repeat(4097)), /too large/);
  assert.throws(() => parsePairingDecisionInput('{bad'), /exact reviewed/);
});

test('request creation returns only an ephemeral proof and public comparison, never identity credentials', async () => {
  const h = harness([]), created = await h.service.create('192.168.1.2', ' Alex ', 'Tablet');
  assert.equal(h.issued(), 0); assert.equal(created.status, 'pending'); assert.match(created.requestProof, /^req_[A-Za-z0-9_-]{43}$/);
  assert.match(created.comparisonCode, /^[0-9]{6}$/); assert.equal(created.displayName, 'Alex');
  assert.equal('deviceCredential' in created, false); assert.equal('sessionToken' in created, false);
  const insert = h.queries.find(value => value.sql.startsWith('INSERT INTO pairing_requests'))!;
  assert.equal(insert.values.includes(created.requestProof), false);
  assert.equal(insert.values[1], hasher.hash('pairing', `request-proof:${created.requestProof}`));
  assert(h.queries.some(value => value.sql === 'SELECT pg_advisory_xact_lock(1279742034, 1)'));
});

test('storage/source budgets count terminal requests too and do not mint credentials', async () => {
  for (const [count, source] of [[4, '192.168.1.2'], [64, '192.168.1.3']] as const) {
    const h = harness(Array.from({ length: count }, (_, index) => row({ comparison_code: String(index).padStart(6, '0'), status: 'cancelled' })));
    await assert.rejects(h.service.create(source, 'Alex', 'Tablet'), { code: 'rate-limited' });
    assert.equal(h.issued(), 0);
    assert.equal(h.queries.some(value => value.sql.startsWith('INSERT')), false);
  }
});

test('proof is required for every guest operation; request IDs and codes are not authentication', async () => {
  for (const operation of ['status', 'complete', 'cancel'] as const) {
    for (const proof of ['', '012345', `req_${'B'.repeat(43)}`]) {
      const h = harness(); await assert.rejects(h.service[operation](ID, proof), { code: 'invalid-pairing-request' });
      assert.equal(h.issued(), 0);
      assert.equal(h.queries.some(value => value.sql.startsWith('UPDATE')), false);
    }
  }
});

test('unknown, malformed and expired request identities fail generically', async () => {
  await assert.rejects(harness([]).service.status(ID, PROOF), { code: 'invalid-pairing-request' });
  await assert.rejects(harness().service.status('invalid', PROOF), { code: 'invalid-pairing-request' });
  await assert.rejects(harness([row({ expired: true })]).service.status(ID, PROOF), { code: 'invalid-pairing-request' });
});

test('host pending list excludes terminal requests and all proof material', async () => {
  const h = harness([row(), row({ status: 'denied' }), row({ expired: true }),
    row({ expires_at: new Date('2000-01-01T00:00:00.000Z') })]);
  const list = await h.service.list(); assert.deepEqual(list.requests, [SNAPSHOT]);
  assert.equal(JSON.stringify(list).includes(PROOF), false); assert.equal(JSON.stringify(list).includes('proof_hash'), false);
});

test('approval needs exact displayed name, device, code, expiry and request ID', async () => {
  for (const field of ['displayName', 'deviceLabel', 'comparisonCode', 'expiresAt', 'requestId'] as const) {
    const h = harness();
    const replacement = field === 'comparisonCode' ? '999999' : field === 'expiresAt' ? '2099-01-02T00:00:00.000Z'
      : field === 'requestId' ? '22222222-2222-4222-8222-222222222222' : 'Someone else';
    await assert.rejects(h.service.decide({ ...SNAPSHOT, [field]: replacement }, 'approve'), { code: 'invalid-pairing-request' });
    assert.equal(h.issued(), 0); assert.equal(h.rows()[0]!.status, 'pending');
  }
});

test('stale, cancelled, completed and expired approvals cannot be accepted', async () => {
  for (const extra of [{ status: 'approved' }, { status: 'denied' }, { status: 'cancelled' }, { status: 'completed' }, { expired: true }]) {
    const h = harness([row(extra)]);
    await assert.rejects(h.service.decide(SNAPSHOT, 'approve'), { code: 'invalid-pairing-request' }); assert.equal(h.issued(), 0);
  }
});

test('approval marks the request but creates no identity; owner completion is one-use', async () => {
  const h = harness();
  await assert.rejects(h.service.complete(ID, PROOF), { code: 'pairing-request-not-approved' });
  assert.deepEqual(await h.service.decide(SNAPSHOT, 'approve'), { requestId: ID, status: 'approved' }); assert.equal(h.issued(), 0);
  assert.equal((await h.service.status(ID, PROOF)).status, 'approved');
  assert.deepEqual(await h.service.complete(ID, PROOF), identity); assert.equal(h.issued(), 1);
  await assert.rejects(h.service.complete(ID, PROOF), { code: 'pairing-request-completed' }); assert.equal(h.issued(), 1);
});

test('denial and cancellation cannot be completed, and cancellation is idempotent', async () => {
  const h = harness(); await h.service.decide(SNAPSHOT, 'deny');
  await assert.rejects(h.service.complete(ID, PROOF), { code: 'pairing-request-not-approved' });
  assert.deepEqual(await h.service.cancel(ID, PROOF), { cancelled: true });
  assert.deepEqual(await h.service.cancel(ID, PROOF), { cancelled: true });
  await assert.rejects(h.service.complete(ID, PROOF), { code: 'pairing-request-not-approved' }); assert.equal(h.issued(), 0);
});

test('cancel after completion revokes only that request device and its sessions', async () => {
  const h = harness(); await h.service.decide(SNAPSHOT, 'approve'); await h.service.complete(ID, PROOF);
  await h.service.cancel(ID, PROOF);
  const revocations = h.queries.filter(value => value.sql.startsWith('UPDATE devices') || value.sql.startsWith('UPDATE sessions'));
  assert.equal(revocations.length, 2); assert(revocations.every(value => value.values.length === 1 && value.values[0] === identity.deviceId));
  assert.equal(h.rows()[0]!.status, 'cancelled');
});

test('bounded cancellation grace retains completed mappings but never permits expired claims', async () => {
  const h = harness([row({ status: 'completed', device_id: ID, expired: true })]);
  await assert.rejects(h.service.complete(ID, PROOF), { code: 'invalid-pairing-request' });
  await assert.rejects(h.service.status(ID, PROOF), { code: 'invalid-pairing-request' });
  assert.deepEqual(await h.service.cancel(ID, PROOF), { cancelled: true });
  assert.equal(h.queries.filter(value => value.sql.startsWith('UPDATE devices')).length, 1);
  await assert.rejects(harness([row({ status: 'completed', device_id: ID, expired: true, cleanup_expired: true })]).service.cancel(ID, PROOF), { code: 'invalid-pairing-request' });
  await assert.rejects(harness([row({ status: 'approved', expired: true })]).service.cancel(ID, PROOF), { code: 'invalid-pairing-request' });
});
