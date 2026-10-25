import assert from 'node:assert/strict';
import { chmod, lstat, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createConnection, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import type { Pool } from 'pg';
import {
  DEVICE_STATUS_MAX_BYTES, DeviceStatusServer, deviceStatusSnapshot, readDeviceStatus,
  type DeviceStatusSnapshot,
} from '../src/device-status.js';
import { closeProductionResources } from '../src/production.js';
import { ShutdownDeadlineError } from '../src/lifecycle.js';

const empty = (): DeviceStatusSnapshot => ({ version: 1, observedAt: new Date().toISOString(), devices: [], truncated: false });

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'lgh-devices-'));
  await chmod(directory, 0o700);
  return { directory, socketPath: join(directory, 'devices.sock') };
}

test('private devices socket exposes only one bounded fixed read and cleans up', async () => {
  const { directory, socketPath } = await fixture();
  let requests = 0;
  const server = new DeviceStatusServer(async () => { requests += 1; return empty(); }, socketPath);
  try {
    await server.listen();
    assert.equal((await lstat(socketPath)).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(await readDeviceStatus(socketPath)).devices, []);
    assert.equal(requests, 1);
    const invalid = createConnection(socketPath);
    await once(invalid, 'connect');
    invalid.write('devices\nrevoke\n');
    await once(invalid, 'close');
    assert.equal(requests, 1, 'oversized/control requests never invoke a snapshot');
    const second = new DeviceStatusServer(async () => empty(), socketPath);
    await assert.rejects(second.listen(), /already active/);
    assert.deepEqual(JSON.parse(await readDeviceStatus(socketPath)).devices, []);
  } finally { await server.close(); await server.close(); await rm(directory, { recursive: true, force: true }); }
  await assert.rejects(lstat(socketPath));
});

test('socket client and server refuse public modes, symlinks, wrong type, and unsafe ancestors', async () => {
  const { directory, socketPath } = await fixture();
  try {
    await chmod(directory, 0o755);
    await assert.rejects(new DeviceStatusServer(async () => empty(), socketPath).listen(), /0700/);
    await assert.rejects(readDeviceStatus(socketPath), /0700/);
    await chmod(directory, 0o700);
    await writeFile(socketPath, 'not a socket', { mode: 0o600 });
    await assert.rejects(new DeviceStatusServer(async () => empty(), socketPath).listen(), /socket/);
    await assert.rejects(readDeviceStatus(socketPath), /socket/);
    await rm(socketPath);
    await symlink('/dev/null', socketPath);
    await assert.rejects(new DeviceStatusServer(async () => empty(), socketPath).listen(), /socket/);
    await assert.rejects(readDeviceStatus(socketPath), /socket/);
    await rm(socketPath);
    const child = join(directory, 'child');
    await mkdir(child, { mode: 0o700 });
    await chmod(directory, 0o777);
    await assert.rejects(new DeviceStatusServer(async () => empty(), join(child, 'devices.sock')).listen(), /ancestor/);
    await chmod(directory, 0o700);
    await symlink(child, join(directory, 'alias'));
    await assert.rejects(new DeviceStatusServer(async () => empty(), join(directory, 'alias', 'devices.sock')).listen(), /canonical/);
  } finally { await chmod(directory, 0o700); await rm(directory, { recursive: true, force: true }); }
});

test('missing/stopped, failed, malformed, and oversized results fail instead of implying an empty roster', async () => {
  const { directory, socketPath } = await fixture();
  try {
    await assert.rejects(readDeviceStatus(socketPath));
    const failed = new DeviceStatusServer(async () => { throw new Error('private database details'); }, socketPath);
    await failed.listen();
    await assert.rejects(readDeviceStatus(socketPath), /Invalid|interrupted/);
    await failed.close();
    for (const response of ['{}\n', '{"version":1,"credential":"never-forward"}\n', 'not JSON\n', 'x'.repeat(DEVICE_STATUS_MAX_BYTES + 1)]) {
      const listener = createServer(socket => { socket.once('data', () => socket.end(response)); });
      listener.listen(socketPath);
      await once(listener, 'listening');
      await chmod(socketPath, 0o600);
      await assert.rejects(readDeviceStatus(socketPath), /Invalid|limit/);
      await new Promise<void>(resolve => listener.close(() => resolve()));
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('production cleanup attempts transport and database even when private socket cleanup fails', async () => {
  const calls: string[] = [];
  const failure = new Error('first cleanup failed');
  await assert.rejects(closeProductionResources({
    deviceStatus: { close: async () => { calls.push('devices'); throw failure; } },
    transport: { close: async () => { calls.push('transport'); throw new Error('second failure'); } },
    pool: { end: async () => { calls.push('pool'); } },
  }), error => error === failure);
  assert.deepEqual(calls, ['devices', 'transport', 'pool']);
});

test('a later shutdown deadline retains terminal escalation and pool cleanup is still attempted', async () => {
  const deadline = new ShutdownDeadlineError('transport', 10_000);
  let poolClosed = false;
  await assert.rejects(closeProductionResources({
    deviceStatus: { close: async () => { throw new Error('earlier nonterminal error'); } },
    transport: { close: async () => { throw deadline; } },
    pool: { end: async () => { poolClosed = true; } },
  }), error => error === deadline);
  assert.equal(poolClosed, true);
});

test('private reader has an absolute timeout and rejects widened socket modes', async () => {
  const { directory, socketPath } = await fixture();
  const sockets: import('node:net').Socket[] = [];
  const listener = createServer(socket => { sockets.push(socket); });
  try {
    listener.listen(socketPath);
    await once(listener, 'listening');
    await chmod(socketPath, 0o666);
    await assert.rejects(readDeviceStatus(socketPath), /0600/);
    await chmod(socketPath, 0o600);
    await assert.rejects(readDeviceStatus(socketPath), /timed out/);
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise<void>(resolve => listener.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  }
});

test('device snapshot is UTF-8 bounded and emits only allowlisted non-secret fields', async () => {
  const forged = '<b>Administrator</b> "name" & ${shell}';
  const pool = { query: async () => ({ rows: Array.from({ length: 201 }, (_, index) => ({
    id: String(index), label: index ? '🧩'.repeat(32) : forged, display_name: '家'.repeat(40),
    revoked: false, last_seen_at: new Date('2026-01-01T00:00:00Z'), current_sessions: [],
    credential_hash: 'secret-never-forward', token_hash: 'secret-never-forward',
  })) }) } as unknown as Pool;
  const snapshot = await deviceStatusSnapshot(pool, () => []);
  assert.equal(snapshot.truncated, true);
  assert.ok(snapshot.devices.length < 200);
  assert.equal(snapshot.devices[0]?.name, forged, 'names remain inert JSON strings');
  assert.equal(snapshot.devices[0]?.connectionStatus, 'disconnected');
  const encoded = JSON.stringify(snapshot) + '\n';
  assert.ok(Buffer.byteLength(encoded) <= DEVICE_STATUS_MAX_BYTES);
  assert.doesNotMatch(encoded, /secret-never-forward|credential|token_hash/);
  assert.deepEqual(Object.keys(snapshot.devices[0]!).sort(),
    ['connectionStatus', 'connections', 'lastRequestAt', 'lastSeenAt', 'name', 'paired', 'playerName']);
});

test('private CLI rejects caller-controlled arguments without reading or echoing them', () => {
  const command = new URL('../src/device-status-cli.js', import.meta.url);
  const result = spawnSync(process.execPath, [command.pathname, '--socket', '/secret-path'], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.doesNotMatch(result.stderr, /secret-path/);
  assert.match(result.stderr, /snapshot unavailable/);
});
