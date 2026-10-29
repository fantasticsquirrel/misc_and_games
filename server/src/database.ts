import type { DatabasePool as Pool, DatabaseClient as PoolClient } from './database-types.js';
import { Pool as PgPool } from 'pg';
import { DomainError } from './errors.js';
import { assertNoAmbientDatabaseConfiguration, type ProductionDatabaseConfig } from './production-config.js';
import { SCHEMA_MIGRATIONS } from './schema.js';

export type TransactionIsolation = 'READ COMMITTED' | 'SERIALIZABLE';

export async function transaction<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
  isolation: TransactionIsolation = 'READ COMMITTED',
): Promise<T> {
  const client = await pool.connect().catch(() => {
    throw new DomainError('database-unavailable', 503);
  });
  let begun = false;
  let commitAttempted = false;
  let discard = false;
  try {
    await client.query(`BEGIN ISOLATION LEVEL ${isolation}`);
    begun = true;
    const result = await work(client);
    commitAttempted = true;
    await client.query('COMMIT');
    return result;
  } catch (error) {
    // A failed COMMIT has an uncertain outcome from this process's perspective.
    // Never reuse that connection and never report that the commit could not have succeeded.
    if (commitAttempted) discard = true;
    if (begun) {
      try {
        await client.query('ROLLBACK');
      } catch {
        discard = true;
      }
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

export function createProductionPool(config: ProductionDatabaseConfig): PgPool {
  assertNoAmbientDatabaseConfiguration();
  return new PgPool({
    host: config.socketDirectory,
    port: config.port,
    database: config.database,
    user: config.user,
    // A truthy password callback prevents node-postgres from consulting
    // ~/.pgpass. Peer authentication over the selected Unix socket is the
    // only supported production mode; a password challenge receives an empty
    // value and therefore fails closed.
    password: () => '',
    ssl: false,
    application_name: 'little-game-hub-server',
    // Exclude the implicit "$user" schema so every unqualified application
    // relation resolves to the canonical production schema.
    options: '-c search_path=public',
    max: config.maxConnections,
    min: 0,
    connectionTimeoutMillis: config.connectTimeoutMs,
    query_timeout: config.queryTimeoutMs,
    statement_timeout: config.queryTimeoutMs,
    lock_timeout: config.queryTimeoutMs,
    idle_in_transaction_session_timeout: config.queryTimeoutMs,
    idleTimeoutMillis: 30_000,
    allowExitOnIdle: true,
  });
}

const REQUIRED_RELATIONS = [
  'players', 'devices', 'pairing_codes', 'pairing_requests', 'sessions', 'rooms', 'room_members', 'room_seats', 'matches', 'match_seats',
  'match_events', 'command_receipts', 'room_departure_receipts', 'rematch_links',
  'bot_advance_receipts',
  'server_schema_migrations',
] as const;

export async function checkDatabaseReadiness(pool: Pool): Promise<boolean> {
  try {
    const result = await pool.query<{ migrations: string[]; relations: string[]; writable_primary: boolean }>(`
      SELECT
        NOT pg_is_in_recovery()
          AND current_setting('transaction_read_only') = 'off'
          AND current_setting('default_transaction_read_only') = 'off' AS writable_primary,
        ARRAY(SELECT name FROM public.server_schema_migrations ORDER BY name) AS migrations,
        ARRAY(
          SELECT relation FROM unnest($1::text[]) relation
          WHERE to_regclass('public.' || relation) IS NOT NULL
          ORDER BY relation
        ) AS relations
    `, [REQUIRED_RELATIONS]);
    const row = result.rows[0];
    return !!row
      && row.writable_primary === true
      && JSON.stringify(row.migrations) === JSON.stringify([...SCHEMA_MIGRATIONS].sort())
      && JSON.stringify(row.relations) === JSON.stringify([...REQUIRED_RELATIONS].sort());
  } catch {
    return false;
  }
}
