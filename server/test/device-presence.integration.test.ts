import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, beforeEach, test } from 'node:test';
import { WebSocket } from 'ws';
import { LoopbackTlsTransport } from '../src/transport.js';
import { deviceStatusSnapshot, recordDeviceActivity, type DeviceConnectionObservation } from '../src/device-status.js';
import { createServices, httpsJson, openWebSocket, pair, resetDatabase, tlsMaterial, type Services } from './helpers.js';

let services: Services;
before(async () => { services = await createServices(); });
beforeEach(async () => { await resetDatabase(services.pool); });
after(async () => { await services.pool.end(); });

test('paired credentials and valid sessions are not connections; current multiple sockets aggregate and disconnect', async () => {
  const identity = await pair(services, 'Alice');
  const other = await services.identities.resumeDevice(identity.deviceCredential);
  const material = await tlsMaterial();
  const transport = new LoopbackTlsTransport({ ...services, tls: material, allowedOrigin: 'https://app.test' });
  const snapshot = () => deviceStatusSnapshot(services.pool, () => transport.deviceConnections());
  const sockets: WebSocket[] = [];
  try {
    const listener = await transport.listen();
    assert.equal((await snapshot()).devices[0]?.connectionStatus, 'disconnected');
    sockets.push(await openWebSocket(listener.origin, material.cert, identity.sessionToken));
    sockets.push(await openWebSocket(listener.origin, material.cert, other.sessionToken));
    assert.equal((await snapshot()).devices[0]?.connections, 2);
    const closing = once(sockets[0]!, 'close'); sockets[0]!.close(); await closing;
    assert.equal((await snapshot()).devices[0]?.connections, 1);
    await services.identities.revokeSession(other.sessionToken);
    assert.equal((await snapshot()).devices[0]?.connectionStatus, 'disconnected', 'DB revocation wins before next heartbeat');
    await services.pool.query('UPDATE devices SET revoked_at = clock_timestamp() WHERE id = $1', [identity.deviceId]);
    assert.equal((await snapshot()).devices[0]?.paired, false);
  } finally { for (const socket of sockets) socket.terminate(); await transport.close(); }
});

test('fresh authenticated HTTPS polling is recent activity, never a live socket; failed and public requests cannot spoof it', async () => {
  const identity = await pair(services, 'Alice');
  const material = await tlsMaterial();
  const transport = new LoopbackTlsTransport({ ...services, tls: material, allowedOrigin: 'https://app.test',
    limits: { webSocketHeartbeatMs: 50, webSocketIdleTimeoutMs: 200 } });
  try {
    const listener = await transport.listen();
    const request = (path: string, token: string) => httpsJson({ origin: listener.origin, ca: material.cert, method: 'GET', path, token });
    assert.equal((await request('/v1/rooms', 'sess_' + 'x'.repeat(43))).status, 401);
    assert.equal((await request('/healthz', identity.sessionToken)).status, 200);
    assert.deepEqual(transport.deviceConnections(), []);
    assert.equal((await request('/v1/rooms', identity.sessionToken)).status, 200);
    for (let attempt = 0; attempt < 30 && !transport.deviceConnections().length; attempt += 1) await delay(10);
    const snapshot = await deviceStatusSnapshot(services.pool, () => transport.deviceConnections());
    assert.equal(snapshot.devices[0]?.connectionStatus, 'recently-active');
    assert.equal(snapshot.devices[0]?.connections, 0);
    assert.ok(snapshot.devices[0]?.lastRequestAt);
    await delay(80);
    const saved = await services.pool.query<{ last_seen_at: Date }>('SELECT last_seen_at FROM devices WHERE id = $1', [identity.deviceId]);
    assert.ok(saved.rows[0]!.last_seen_at.getTime() >= Date.parse(snapshot.devices[0]!.lastRequestAt!));
    const stale = transport.deviceConnections().map(observation => ({ ...observation, lastSeenAt: Date.now() - 31_000 }));
    assert.equal((await deviceStatusSnapshot(services.pool, () => stale)).devices[0]?.connectionStatus, 'disconnected');
    await services.pool.query('UPDATE sessions SET expires_at = clock_timestamp() - interval \'1 second\' WHERE id = $1', [identity.sessionId]);
    assert.equal((await deviceStatusSnapshot(services.pool, () => transport.deviceConnections())).devices[0]?.connectionStatus, 'disconnected');
  } finally { await transport.close(); }
});

test('stale nonresponding sockets lose live status and cannot masquerade as HTTP activity', async () => {
  const identity = await pair(services, 'Silent');
  const material = await tlsMaterial();
  const transport = new LoopbackTlsTransport({ ...services, tls: material, allowedOrigin: 'https://app.test',
    limits: { webSocketHeartbeatMs: 30, webSocketIdleTimeoutMs: 90 } });
  let socket: WebSocket | undefined;
  try {
    const listener = await transport.listen();
    socket = new WebSocket(listener.origin.replace('https:', 'wss:') + '/v1/live', {
      ca: material.cert, origin: 'https://app.test', autoPong: false, headers: { Authorization: `Bearer ${identity.sessionToken}` },
    });
    await once(socket, 'open');
    assert.equal((await deviceStatusSnapshot(services.pool, () => transport.deviceConnections())).devices[0]?.connectionStatus, 'connected');
    await once(socket, 'close');
    const result = await deviceStatusSnapshot(services.pool, () => transport.deviceConnections());
    assert.equal(result.devices[0]?.connectionStatus, 'disconnected');
    assert.equal(result.devices[0]?.lastRequestAt, null);
  } finally { socket?.terminate(); await transport.close(); }
});

test('activity persistence uses observed timestamps and rejects revoked or unrelated sessions', async () => {
  const identity = await pair(services, 'Alice');
  const before = new Date(Date.now() - 60_000);
  await services.pool.query('UPDATE devices SET last_seen_at = $1 WHERE id = $2', [before, identity.deviceId]);
  const activity: DeviceConnectionObservation = { kind: 'socket', deviceId: identity.deviceId, sessionId: identity.sessionId, lastSeenAt: Date.now() - 1_000 };
  await recordDeviceActivity(services.pool, [activity]);
  let result = await deviceStatusSnapshot(services.pool, () => []);
  assert.equal(result.devices[0]?.lastSeenAt, new Date(activity.lastSeenAt).toISOString());
  await services.identities.revokeSession(identity.sessionToken);
  await recordDeviceActivity(services.pool, [{ ...activity, lastSeenAt: Date.now() }]);
  result = await deviceStatusSnapshot(services.pool, () => []);
  assert.equal(result.devices[0]?.lastSeenAt, new Date(activity.lastSeenAt).toISOString());
  assert.equal(result.devices[0]?.connectionStatus, 'disconnected');
});
