import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chmod, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import {
  IdentityService,
  LobbyService,
  LoopbackTlsTransport,
  MatchCoordinator,
  backupDatabase,
  checkDatabaseReadiness,
  createSecretHasher,
  restoreDatabase,
} from '../src/index.js';
import { GameRegistry } from '../src/modules.js';
import {
  action,
  createServices,
  httpsJson,
  resetDatabase,
  setupMatch,
  tlsMaterial,
} from './helpers.js';
import { testCounterModule } from './test-game.js';

test('real custom-format backup restores sessions, match/events/receipts, and exact-loopback replay', { timeout: 45_000 }, async () => {
  const socketDirectory = process.env.TEST_PG_SOCKET!;
  assert.match(socketDirectory, /\/lgh-phase-b-pg-[^/]+\/socket$/);
  const pgBin = process.env.TEST_PG_BIN!;
  const database = 'lgh_restore_proof';
  const services = await createServices();
  await resetDatabase(services.pool);
  const match = await setupMatch(services, false);
  const original = action(match.matchId, 'restore_replay', 0);
  const accepted = await services.coordinator.executeAction(match.host.sessionToken, original);
  assert.equal(accepted.status, 'accepted');

  const archiveDirectory = await mkdtemp(join(tmpdir(), 'lgh-backup-proof-'));
  await chmod(archiveDirectory, 0o700);
  const archive = join(archiveDirectory, 'server.dump');
  const common = {
    socketDirectory,
    port: 5432,
    user: process.env.TEST_PG_USER!,
    archive,
    pgRestore: join(pgBin, 'pg_restore'),
    timeoutMs: 20_000,
  };
  let restoredPool: Pool | undefined;
  let restoredTransport: LoopbackTlsTransport | undefined;
  let dirtyTargetPool: Pool | undefined;
  try {
    await backupDatabase({ ...common, database: 'postgres', pgDump: join(pgBin, 'pg_dump') });
    assert.equal((await stat(archive)).mode & 0o777, 0o600);
    await assert.rejects(
      backupDatabase({ ...common, database: 'postgres', pgDump: join(pgBin, 'pg_dump') }),
      /overwrite/,
    );

    await services.pool.query(`CREATE DATABASE ${database} TEMPLATE template0`);
    dirtyTargetPool = new Pool({
      host: socketDirectory,
      port: 5432,
      database,
      user: process.env.TEST_PG_USER,
      max: 1,
      connectionTimeoutMillis: 2_000,
      query_timeout: 2_000,
    });
    await dirtyTargetPool.query(`CREATE FUNCTION public.preexisting_restore_function()
      RETURNS integer LANGUAGE sql IMMUTABLE AS 'SELECT 1'`);
    await assert.rejects(restoreDatabase({ ...common, database }), /nonempty/);
    await dirtyTargetPool.query(`DROP FUNCTION public.preexisting_restore_function()`);
    await dirtyTargetPool.end();
    dirtyTargetPool = undefined;
    await restoreDatabase({ ...common, database });
    await assert.rejects(restoreDatabase({ ...common, database }), /nonempty/);

    restoredPool = new Pool({
      host: socketDirectory,
      port: 5432,
      database,
      user: process.env.TEST_PG_USER,
      max: 8,
      connectionTimeoutMillis: 2_000,
      query_timeout: 2_000,
    });
    assert.equal(await checkDatabaseReadiness(restoredPool), true);
    const hashKey = Buffer.from(process.env.TEST_HASH_KEY_B64!, 'base64');
    const hasher = createSecretHasher(hashKey);
    hashKey.fill(0);
    const identities = new IdentityService(restoredPool, hasher);
    const registry = new GameRegistry([testCounterModule]);
    const lobby = new LobbyService(restoredPool, identities, registry, hasher);
    const coordinator = new MatchCoordinator(restoredPool, identities, registry, hasher);
    const restoredSession = await identities.validateSession(match.host.sessionToken);
    assert.equal(restoredSession.playerId, match.host.playerId);
    const restoredView = await coordinator.getMatchView(match.host.sessionToken, match.matchId, 0);
    assert.equal(restoredView.revision, 1);
    const counts = await restoredPool.query<{ events: string; receipts: string }>(`
      SELECT
        (SELECT count(*) FROM match_events WHERE match_id = $1)::text AS events,
        (SELECT count(*) FROM command_receipts WHERE match_id = $1)::text AS receipts
    `, [match.matchId]);
    assert.deepEqual(counts.rows[0], { events: '2', receipts: '1' });

    const wrongIdentities = new IdentityService(restoredPool, createSecretHasher(randomBytes(32)));
    await assert.rejects(wrongIdentities.validateSession(match.host.sessionToken));

    const tls = await tlsMaterial();
    restoredTransport = new LoopbackTlsTransport({
      tls,
      allowedOrigin: 'https://app.test',
      identities,
      lobby,
      coordinator,
      readiness: () => checkDatabaseReadiness(restoredPool!),
    });
    const listener = await restoredTransport.listen();
    assert.equal(listener.host, '127.0.0.1');
    const replay = await httpsJson({
      origin: listener.origin,
      method: 'POST',
      path: `/v1/matches/${match.matchId}/actions`,
      ca: tls.cert,
      token: match.host.sessionToken,
      body: original,
    });
    assert.equal(replay.status, 200);
    assert.equal((replay.body as { duplicate: boolean }).duplicate, true);
    const continued = await httpsJson({
      origin: listener.origin,
      method: 'POST',
      path: `/v1/matches/${match.matchId}/actions`,
      ca: tls.cert,
      token: match.guest.sessionToken,
      body: action(match.matchId, 'after_restore', 1),
    });
    assert.equal(continued.status, 200);
    assert.equal((continued.body as { revision: number }).revision, 2);
    const finalView = await coordinator.getMatchView(match.host.sessionToken, match.matchId, 0);
    assert.equal(finalView.revision, 2);
  } finally {
    try {
      try {
        await restoredTransport?.close();
      } finally {
        const closed = await Promise.allSettled([restoredPool?.end(), dirtyTargetPool?.end()]);
        for (const result of closed) {
          if (result.status === 'rejected') throw result.reason;
        }
      }
      // pg-pool may resolve end() before its sockets finish closing. A forced
      // DROP races that shutdown and can emit an unhandled idle-client error.
      // Prove every target connection drained instead of killing or ignoring it.
      const deadline = Date.now() + 5_000;
      while (true) {
        const sessions = await services.pool.query<{ pid: number; state: string | null; application_name: string }>(
          'SELECT pid, state, application_name FROM pg_stat_activity WHERE datname = $1 ORDER BY pid',
          [database],
        );
        if (sessions.rows.length === 0) break;
        assert.ok(Date.now() < deadline,
          `Restore test leaked database connections after pool shutdown: ${JSON.stringify(sessions.rows)}`);
        await delay(25);
      }
      await services.pool.query(`DROP DATABASE IF EXISTS ${database}`);
    } finally {
      try {
        await services.pool.end();
      } finally {
        await rm(archiveDirectory, { recursive: true, force: true });
      }
    }
  }
});
