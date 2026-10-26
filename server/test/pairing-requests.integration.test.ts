import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { LoopbackTlsTransport } from '../src/transport.js';
import { createServices, httpsJson, resetDatabase, tlsMaterial, type Services } from './helpers.js';

// Run only with the isolated repository PostgreSQL/TLS harness when permitted.
// Source/unit tests are not evidence that these database/network races passed.
let services: Services;
before(async () => { services = await createServices(); });
beforeEach(async () => { await resetDatabase(services.pool); });
after(async () => { if (services) await services.pool.end(); });

async function create(source = '192.168.1.2', displayName = 'Alex') {
  return services.identities.pairingRequests.create(source, displayName, 'Tablet');
}
function snapshot(value: Awaited<ReturnType<typeof create>>) {
  const { requestProof: _proof, status: _status, ...expected } = value; return expected;
}
async function identityCount() {
  return Number((await services.pool.query<{ count: string }>('SELECT count(*) AS count FROM devices')).rows[0]!.count);
}

test('PostgreSQL refuses preapproval/wrong proof/substituted snapshot and creates one identity after concurrent claims', async () => {
  const requests = services.identities.pairingRequests, pending = await create();
  assert.equal(await identityCount(), 0);
  await assert.rejects(requests.complete(pending.requestId, pending.requestProof), { code: 'pairing-request-not-approved' });
  await assert.rejects(requests.complete(pending.requestId, `req_${'Z'.repeat(43)}`), { code: 'invalid-pairing-request' });
  await assert.rejects(requests.decide({ ...snapshot(pending), comparisonCode: pending.comparisonCode === '000000' ? '000001' : '000000' }, 'approve'), { code: 'invalid-pairing-request' });
  await requests.decide(snapshot(pending), 'approve'); assert.equal(await identityCount(), 0);
  const claims = await Promise.allSettled([requests.complete(pending.requestId, pending.requestProof), requests.complete(pending.requestId, pending.requestProof)]);
  assert.equal(claims.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(claims.filter(result => result.status === 'rejected' && result.reason.code === 'pairing-request-completed').length, 1);
  assert.equal(await identityCount(), 1);
});

test('PostgreSQL binds identical names to distinct proofs and comparison codes', async () => {
  const requests = services.identities.pairingRequests, [one, two] = await Promise.all([create(), create()]);
  assert.notEqual(one.comparisonCode, two.comparisonCode);
  await requests.decide(snapshot(one), 'approve');
  await assert.rejects(requests.complete(one.requestId, two.requestProof), { code: 'invalid-pairing-request' });
  await assert.rejects(requests.complete(two.requestId, one.requestProof), { code: 'invalid-pairing-request' });
  await assert.rejects(requests.complete(two.requestId, two.requestProof), { code: 'pairing-request-not-approved' });
  assert.equal(await identityCount(), 0);
});

test('PostgreSQL serializes per-source and global storage budgets across concurrent creates', async () => {
  const attempts = await Promise.allSettled(Array.from({ length: 12 }, () => create()));
  assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 4);
  assert.equal(attempts.filter(result => result.status === 'rejected' && result.reason.code === 'rate-limited').length, 8);
  await services.pool.query('TRUNCATE pairing_requests');
  const many = await Promise.allSettled(Array.from({ length: 70 }, (_, index) => create(`192.168.1.${index + 2}`)));
  assert.equal(many.filter(result => result.status === 'fulfilled').length, 64);
  assert.equal(Number((await services.pool.query('SELECT count(*) AS count FROM pairing_requests')).rows[0].count), 64);
  assert.equal(await identityCount(), 0);
});

test('PostgreSQL cancellation wins either order of concurrent completion and revokes the issued device', async () => {
  const requests = services.identities.pairingRequests, pending = await create();
  await requests.decide(snapshot(pending), 'approve');
  const results = await Promise.allSettled([requests.complete(pending.requestId, pending.requestProof), requests.cancel(pending.requestId, pending.requestProof)]);
  assert.equal(results[1]!.status, 'fulfilled');
  assert.equal((await requests.status(pending.requestId, pending.requestProof)).status, 'cancelled');
  const complete = results[0]!;
  if (complete.status === 'fulfilled' && 'sessionToken' in complete.value) {
    await assert.rejects(services.identities.validateSession(complete.value.sessionToken), { code: 'session-revoked' });
    await assert.rejects(services.identities.resumeDevice(complete.value.deviceCredential), { code: 'device-revoked' });
  }
  assert.equal(Number((await services.pool.query('SELECT count(*) AS count FROM devices WHERE revoked_at IS NULL')).rows[0].count), 0);
});

test('PostgreSQL expiry invalidates pending and approved requests and frees bounded storage', async () => {
  const requests = services.identities.pairingRequests, pending = await create();
  await requests.decide(snapshot(pending), 'approve');
  await services.pool.query("UPDATE pairing_requests SET expires_at = clock_timestamp() - interval '1 second' WHERE id = $1", [pending.requestId]);
  await assert.rejects(requests.complete(pending.requestId, pending.requestProof), { code: 'invalid-pairing-request' });
  await assert.rejects(requests.decide(snapshot(pending), 'deny'), { code: 'invalid-pairing-request' });
  assert.equal((await requests.list()).requests.length, 0);
  await create();
  assert.equal(Number((await services.pool.query('SELECT count(*) AS count FROM pairing_requests')).rows[0].count), 1);
  assert.equal(await identityCount(), 0);
});

test('PostgreSQL retains only a bounded cancellation grace for a completed request crossing expiry', async () => {
  const requests = services.identities.pairingRequests, pending = await create();
  await requests.decide(snapshot(pending), 'approve');
  const identity = await requests.complete(pending.requestId, pending.requestProof);
  await services.pool.query("UPDATE pairing_requests SET expires_at = clock_timestamp() - interval '1 second' WHERE id = $1", [pending.requestId]);
  await create('192.168.1.3'); // Cleanup must preserve the completed mapping during grace.
  await assert.rejects(requests.complete(pending.requestId, pending.requestProof), { code: 'invalid-pairing-request' });
  await requests.cancel(pending.requestId, pending.requestProof);
  await assert.rejects(services.identities.resumeDevice(identity.deviceCredential), { code: 'device-revoked' });
  await services.pool.query("UPDATE pairing_requests SET expires_at = clock_timestamp() - interval '301 seconds' WHERE id = $1", [pending.requestId]);
  await assert.rejects(requests.cancel(pending.requestId, pending.requestProof), { code: 'invalid-pairing-request' });
  await create('192.168.1.4');
  assert.equal((await services.pool.query('SELECT id FROM pairing_requests WHERE id = $1', [pending.requestId])).rowCount, 0);
});

test('HTTPS exposes only proof-bound guest operations, never host decisions or pending lists', async () => {
  const tls = await tlsMaterial();
  const logs: unknown[] = [];
  const transport = new LoopbackTlsTransport({ ...services, tls, allowedOrigin: 'https://127.0.0.1:8443', log: value => logs.push(value) });
  const address = await transport.listen();
  const origin = `https://127.0.0.1:${address.port}`;
  const request = (path: string, body?: unknown, method = 'POST') => httpsJson({ origin, ca: tls.cert, method, path, body });
  try {
    const info = await request('/v1/server', undefined, 'GET'); assert.equal((info.body as { pairingApproval: boolean }).pairingApproval, true);
    const made = await request('/v1/pairing-requests', { displayName: 'Alex', deviceLabel: 'Tablet' });
    assert.equal(made.status, 201);
    const pending = made.body as Awaited<ReturnType<typeof create>>;
    assert.equal('deviceCredential' in pending, false);
    const claim = { requestId: pending.requestId, requestProof: pending.requestProof };
    assert.equal((await request('/v1/pairing-requests/complete', claim)).status, 409);
    for (const path of ['/v1/pairing-requests/list', '/v1/pairing-requests/approve', '/v1/pairing-requests/deny']) {
      assert.notEqual((await request(path, snapshot(pending))).status, 200);
    }
    assert.notEqual((await request('/v1/pairing-requests', undefined, 'GET')).status, 200);
    assert.equal((await request('/v1/pairing-requests/status', { ...claim, requestProof: `req_${'Z'.repeat(43)}` })).status, 401);
    assert.equal((await request(`/v1/pairing-requests/status?secret=${pending.requestProof}`, claim)).status, 400);
    assert.equal((await request('/v1/pairing-requests/status', { ...claim, extra: true })).status, 400);
    await services.identities.pairingRequests.decide(snapshot(pending), 'approve');
    const completed = await request('/v1/pairing-requests/complete', claim); assert.equal(completed.status, 201);
    assert.equal((await request('/v1/pairing-requests/complete', claim)).status, 409);
    assert.equal(JSON.stringify(logs).includes(pending.requestProof), false);
  } finally { await transport.close(); }
});
