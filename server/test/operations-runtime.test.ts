import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { test } from 'node:test';
import { closeWithin, registerShutdownSignals } from '../src/lifecycle.js';
import { httpsJson } from './helpers.js';

function waitForExit(child: ReturnType<typeof spawn>, timeoutMs: number): Promise<{
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
}> {
  return new Promise((resolve, reject) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve({ code: child.exitCode, signal: child.signalCode });
      return;
    }
    const timer = setTimeout(() => reject(new Error('Child did not exit within its deadline')), timeoutMs);
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
  });
}

async function waitForText(read: () => string, expected: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!read().includes(expected)) {
    if (Date.now() >= deadline) throw new Error(`Child did not emit ${expected}`);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

test('shutdown signal registrations dispose both listeners after signal or explicit cleanup', async () => {
  const emitter = new EventEmitter();
  const signalled = registerShutdownSignals(emitter);
  assert.equal(emitter.listenerCount('SIGINT'), 1);
  assert.equal(emitter.listenerCount('SIGTERM'), 1);
  emitter.emit('SIGTERM');
  assert.equal(await signalled.wait, 'SIGTERM');
  assert.equal(signalled.requestedSignal, 'SIGTERM');
  assert.equal(emitter.listenerCount('SIGINT'), 0);
  assert.equal(emitter.listenerCount('SIGTERM'), 0);

  const disposed = registerShutdownSignals(emitter);
  disposed.dispose();
  assert.equal(emitter.listenerCount('SIGINT'), 0);
  assert.equal(emitter.listenerCount('SIGTERM'), 0);
});

test('a completed closeWithin clears its long referenced deadline timer', { timeout: 5_000 }, async () => {
  await assert.rejects(closeWithin(Promise.resolve(), 0, 'Invalid close'), /between 1 and/);
  await assert.rejects(closeWithin(Promise.resolve(), 300_001, 'Invalid close'), /between 1 and/);
  await assert.rejects(closeWithin(Promise.resolve(), 10, ''), /label/);
  const fixture = fileURLToPath(new URL('./fixtures/close-within-resolved.js', import.meta.url));
  const child = spawn(process.execPath, [fixture], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', chunk => { stdout += Buffer.from(chunk).toString('utf8'); });
  child.stderr.on('data', chunk => { stderr += Buffer.from(chunk).toString('utf8'); });
  try {
    const result = await waitForExit(child, 2_000);
    assert.deepEqual(result, { code: 0, signal: null }, stderr);
    assert.equal(stdout, 'closed\n');
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }
});

test('SIGTERM received during awaited startup is retained, cleaned up, and never listens', { timeout: 10_000 }, async () => {
  const fixture = fileURLToPath(new URL('./fixtures/loopback-start.js', import.meta.url));
  const child = spawn(process.execPath, [fixture], {
    env: { ...process.env, TEST_STARTUP_SIGNAL_PROBE: '1', TEST_STARTUP_DELAY_MS: '30000' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', chunk => { stdout += Buffer.from(chunk).toString('utf8'); });
  child.stderr.on('data', chunk => { stderr += Buffer.from(chunk).toString('utf8'); });
  try {
    await waitForText(() => stdout, '"event":"fixture-starting"', 3_000);
    child.kill('SIGTERM');
    const result = await waitForExit(child, 5_000);
    assert.deepEqual(result, { code: 0, signal: null }, stderr);
    assert.doesNotMatch(stdout, /"event":"fixture-ready"/);
    assert.match(stdout, /"event":"fixture-signal","signal":"SIGTERM"/);
    assert.match(stdout, /"event":"fixture-closed"/);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }
});

test('CLI hard shutdown deadline forces prompt nonzero child termination', { timeout: 5_000 }, async () => {
  const fixture = fileURLToPath(new URL('./fixtures/hard-deadline-cli.js', import.meta.url));
  const child = spawn(process.execPath, [fixture], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += Buffer.from(chunk).toString('utf8'); });
  try {
    const result = await waitForExit(child, 2_000);
    assert.deepEqual(result, { code: 1, signal: null });
    assert.match(stderr, /Injected transport shutdown exceeded its shutdown deadline/);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }
});

test('actual exact-loopback startup reports bounded health/readiness and closes on SIGTERM', { timeout: 15_000 }, async () => {
  const fixture = fileURLToPath(new URL('./fixtures/loopback-start.js', import.meta.url));
  const child = spawn(process.execPath, [fixture], {
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', chunk => { stdout += Buffer.from(chunk).toString('utf8'); });
  child.stderr.on('data', chunk => { stderr += Buffer.from(chunk).toString('utf8'); });
  const pool = new Pool({
    host: process.env.TEST_PG_SOCKET,
    database: 'postgres',
    user: process.env.TEST_PG_USER,
    max: 1,
    connectionTimeoutMillis: 2_000,
    query_timeout: 2_000,
  });
  let migrationRemoved = false;
  try {
    const deadline = Date.now() + 5_000;
    while (!stdout.includes('\n')) {
      if (child.exitCode !== null) throw new Error(`startup fixture exited early: ${stderr}`);
      if (Date.now() > deadline) throw new Error('startup fixture did not report readiness');
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    const firstLine = stdout.slice(0, stdout.indexOf('\n'));
    const listener = JSON.parse(firstLine) as { event: string; host: string; port: number; origin: string };
    assert.equal(listener.event, 'fixture-ready');
    assert.equal(listener.host, '127.0.0.1');
    const cert = await readFile(process.env.TEST_TLS_CERT!);
    const healthy = await httpsJson({ origin: listener.origin, method: 'GET', path: '/healthz', ca: cert });
    assert.equal(healthy.status, 200);
    const ready = await httpsJson({ origin: listener.origin, method: 'GET', path: '/readyz', ca: cert });
    assert.equal(ready.status, 200);

    await pool.query(`DELETE FROM server_schema_migrations WHERE name = '003_operations_readiness.sql'`);
    migrationRemoved = true;
    const notReady = await httpsJson({ origin: listener.origin, method: 'GET', path: '/readyz', ca: cert });
    assert.deepEqual({ status: notReady.status, body: notReady.body }, { status: 503, body: { status: 'not-ready' } });
    await pool.query(`INSERT INTO server_schema_migrations (name) VALUES ('003_operations_readiness.sql')`);
    migrationRemoved = false;

    child.kill('SIGTERM');
    const [code, signal] = await once(child, 'exit') as [number | null, NodeJS.Signals | null];
    assert.equal(code, 0, stderr);
    assert.equal(signal, null);
    assert.match(stdout, /"event":"fixture-signal","signal":"SIGTERM"/);
    assert.match(stdout, /"event":"fixture-closed"/);
  } finally {
    if (migrationRemoved) {
      await pool.query(`INSERT INTO server_schema_migrations (name) VALUES ('003_operations_readiness.sql') ON CONFLICT DO NOTHING`);
    }
    await pool.end();
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }
});
