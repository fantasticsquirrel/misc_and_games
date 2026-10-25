import assert from 'node:assert/strict';
import test from 'node:test';
import { Pool } from 'pg';
import { checkDatabaseReadiness, createProductionPool } from '../src/database.js';
import { applySchema, SCHEMA_MIGRATIONS } from '../src/schema.js';

interface DatabaseFixture {
  readonly database: string;
  readonly adminPool: Pool;
  openPool(): Pool;
  closePool(pool: Pool): Promise<void>;
}

let databaseSequence = 0;

function testConnection(database: string): {
  readonly host: string;
  readonly database: string;
  readonly user: string;
  readonly max: number;
} {
  const host = process.env.TEST_PG_SOCKET;
  const user = process.env.TEST_PG_USER;
  if (!host || !user) throw new Error('PostgreSQL test runner environment is required');
  return { host, database, user, max: 1 };
}

async function withDatabase(work: (fixture: DatabaseFixture) => Promise<void>): Promise<void> {
  const database = `lgh_readiness_${process.pid}_${databaseSequence++}`;
  const adminPool = new Pool(testConnection('postgres'));
  const pools = new Set<Pool>();
  let created = false;
  try {
    await adminPool.query(`CREATE DATABASE ${database}`);
    created = true;
    const fixture: DatabaseFixture = {
      database,
      adminPool,
      openPool() {
        const pool = new Pool(testConnection(database));
        pools.add(pool);
        return pool;
      },
      async closePool(pool) {
        pools.delete(pool);
        await pool.end();
      },
    };
    await work(fixture);
  } finally {
    await Promise.allSettled([...pools].map(pool => pool.end()));
    try {
      if (created) await adminPool.query(`DROP DATABASE ${database} WITH (FORCE)`);
    } finally {
      await adminPool.end();
    }
  }
}

async function installCurrentUserShadowLedger(pool: Pool): Promise<void> {
  await pool.query('CREATE SCHEMA AUTHORIZATION CURRENT_USER');
  await pool.query('SET search_path TO "$user", public');
  await pool.query(`
    CREATE TABLE server_schema_migrations
      (LIKE public.server_schema_migrations INCLUDING ALL)
  `);
  await pool.query(
    'INSERT INTO server_schema_migrations (name) SELECT unnest($1::text[])',
    [[...SCHEMA_MIGRATIONS]],
  );

  const shadow = await pool.query<{ schema: string; role: string; migrations: string[] }>(`
    SELECT
      current_schema() AS schema,
      current_user AS role,
      ARRAY(SELECT name FROM server_schema_migrations ORDER BY name) AS migrations
  `);
  const shadowRow = shadow.rows[0];
  assert.ok(shadowRow);
  assert.equal(shadowRow.schema, shadowRow.role);
  assert.deepEqual(shadowRow.migrations, [...SCHEMA_MIGRATIONS].sort());
}

test('readiness rejects a current-user shadow ledger for incomplete, extra, or missing public ledgers', async () => {
  await withDatabase(async fixture => {
    const pool = fixture.openPool();
    await applySchema(pool);
    await installCurrentUserShadowLedger(pool);

    const removedMigration = SCHEMA_MIGRATIONS[0];
    await pool.query('DELETE FROM public.server_schema_migrations WHERE name = $1', [removedMigration]);
    assert.equal(await checkDatabaseReadiness(pool), false, 'an incomplete public ledger must be refused');

    await pool.query('INSERT INTO public.server_schema_migrations (name) VALUES ($1)', [removedMigration]);
    await pool.query("INSERT INTO public.server_schema_migrations (name) VALUES ('999_unreviewed.sql')");
    assert.equal(await checkDatabaseReadiness(pool), false, 'an extra public ledger entry must be refused');

    await pool.query('DROP TABLE public.server_schema_migrations');
    assert.equal(await checkDatabaseReadiness(pool), false, 'a missing public ledger must be refused');
  });
});

test('readiness rejects a database whose default transactions are read-only', async () => {
  await withDatabase(async fixture => {
    const setupPool = fixture.openPool();
    await applySchema(setupPool);
    await fixture.closePool(setupPool);
    await fixture.adminPool.query(`ALTER DATABASE ${fixture.database} SET default_transaction_read_only = on`);

    const readOnlyPool = fixture.openPool();
    const posture = await readOnlyPool.query<{
      readonly transaction_read_only: string;
      readonly default_transaction_read_only: string;
      readonly in_recovery: boolean;
    }>(`
      SELECT
        current_setting('transaction_read_only') AS transaction_read_only,
        current_setting('default_transaction_read_only') AS default_transaction_read_only,
        pg_is_in_recovery() AS in_recovery
    `);
    assert.deepEqual(posture.rows[0], {
      transaction_read_only: 'on',
      default_transaction_read_only: 'on',
      in_recovery: false,
    });
    assert.equal(await checkDatabaseReadiness(readOnlyPool), false);
  });
});

test('production pool pins public search_path and accepts the exact schema on a writable primary', async () => {
  await withDatabase(async fixture => {
    const setupPool = fixture.openPool();
    await applySchema(setupPool);
    await setupPool.query(`
      CREATE TABLE public.readiness_search_path_probe (value text PRIMARY KEY);
      INSERT INTO public.readiness_search_path_probe (value) VALUES ('public');
    `);
    await setupPool.query('CREATE SCHEMA AUTHORIZATION CURRENT_USER');
    await setupPool.query('SET search_path TO "$user", public');
    await setupPool.query(`
      CREATE TABLE readiness_search_path_probe (value text PRIMARY KEY);
      INSERT INTO readiness_search_path_probe (value) VALUES ('shadow');
    `);
    await fixture.closePool(setupPool);

    const pool = createProductionPool({
      socketDirectory: process.env.TEST_PG_SOCKET!,
      port: 5432,
      database: fixture.database,
      user: process.env.TEST_PG_USER!,
      maxConnections: 1,
      connectTimeoutMs: 2_000,
      queryTimeoutMs: 2_000,
    });
    try {
      const path = await pool.query<{ search_path: string }>('SHOW search_path');
      assert.equal(path.rows[0]?.search_path, 'public');
      const probe = await pool.query<{ value: string }>('SELECT value FROM readiness_search_path_probe');
      assert.deepEqual(probe.rows, [{ value: 'public' }]);

      const posture = await pool.query<{
        readonly transaction_read_only: string;
        readonly default_transaction_read_only: string;
        readonly in_recovery: boolean;
      }>(`
        SELECT
          current_setting('transaction_read_only') AS transaction_read_only,
          current_setting('default_transaction_read_only') AS default_transaction_read_only,
          pg_is_in_recovery() AS in_recovery
      `);
      assert.deepEqual(posture.rows[0], {
        transaction_read_only: 'off',
        default_transaction_read_only: 'off',
        in_recovery: false,
      });
      assert.equal(await checkDatabaseReadiness(pool), true);
    } finally {
      await pool.end();
    }
  });
});
