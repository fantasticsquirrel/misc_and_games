import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { isAbsolute } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import type { DatabasePool, DatabaseClient, DatabaseResult } from '../database-types.js';
import { SCHEMA_MIGRATIONS } from '../schema.js';
import { SQLITE_SCHEMA, SQLITE_SCHEMA_VERSION } from './schema.js';
import { SQLITE_STATEMENTS } from './statements.js';

const JSON_COLUMNS = new Set(['settings', 'canonical_state', 'outcome', 'canonical_event', 'response', 'leave_result', 'draw_accepted_by', 'rematch_accepted_by', 'current_sessions', 'migrations', 'relations']);
const BOOLEAN_COLUMNS = new Set(['expired', 'cleanup_expired', 'ready', 'active', 'session_revoked', 'device_revoked', 'revoked', 'rematch_swap_seats', 'swap_seats', 'writable_primary']);
const DATE_COLUMNS = new Set(['created_at', 'joined_at', 'left_at', 'started_at', 'completed_at', 'expires_at', 'consumed_at', 'revoked_at', 'session_revoked_at', 'device_revoked_at', 'last_seen_at', 'code_expires_at']);
const READINESS_SQL = SQLITE_STATEMENTS.find(pair => pair.sqlite.includes(' AS writable_primary'))!.postgres;
const STRING_COLUMNS = new Set(['count', 'viewers']);

// Fixed six-digit UTC spelling keeps lexicographic cursor comparisons precise.
function canonicalTime(value: string): string {
  return value.replace(/\.(\d{3,6})Z$/, (_, fraction: string) => `.${fraction.padEnd(6, '0')}Z`);
}
function parameter(value: unknown): SQLInputValue {
  if (value === null) return null;
  if (value instanceof Date) return canonicalTime(value.toISOString());
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return JSON.stringify(value.map(item => parameter(item)));
  throw new Error('Unsupported SQLite parameter');
}
function rowValue(row: Record<string, unknown>): Record<string, unknown> {
  const decoded: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (value === null) decoded[key] = null;
    else if (JSON_COLUMNS.has(key)) decoded[key] = JSON.parse(String(value));
    else if (BOOLEAN_COLUMNS.has(key)) {
      if (value !== 0 && value !== 1) throw new Error('Invalid persisted boolean');
      decoded[key] = value === 1;
    } else if (DATE_COLUMNS.has(key)) {
      const date = new Date(String(value));
      if (!Number.isFinite(date.getTime())) throw new Error('Invalid persisted timestamp');
      decoded[key] = date;
    } else if (STRING_COLUMNS.has(key)) decoded[key] = String(value);
    else decoded[key] = value;
  }
  return decoded;
}
interface Prepared { readonly statement: StatementSync; readonly parameters: readonly string[]; readonly timestamps: readonly number[]; readonly timestampArrays: readonly number[] }

/**
 * One SQLite owner, one exclusive client lease at a time. No SQL is rewritten:
 * every admitted statement must exactly match the reviewed source allowlist.
 * WAL + FULL commit durability is required, never silently downgraded.
 */
export class SqlitePool implements DatabasePool {
  readonly #db: DatabaseSync;
  readonly #prepared = new Map<string, Prepared>();
  #tail: Promise<void> = Promise.resolve();
  #closing = false;
  #closed = false;
  #fatal: Error | undefined;
  #identityBound = false;
  #endTask: Promise<void> | undefined;

  constructor(path: string) {
    if (!isAbsolute(path)) throw new Error('SQLite database requires an absolute app-private path');
    this.#db = new DatabaseSync(path, { enableForeignKeyConstraints: true, enableDoubleQuotedStringLiterals: false });
    try {
      this.#db.function('clock_timestamp', () => canonicalTime(new Date().toISOString()));
      this.#db.function('add_seconds', (value, seconds) => {
        const date = new Date(String(value));
        return canonicalTime(new Date(date.getTime() + Number(seconds) * 1_000).toISOString());
      });
      this.#db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;');
      const pragma = (name: string) => Object.values(this.#db.prepare(`PRAGMA ${name}`).get()!)[0];
      if (pragma('journal_mode') !== 'wal' || pragma('synchronous') !== 2 || pragma('foreign_keys') !== 1) throw new Error('SQLite durability configuration unavailable');
      this.#db.exec('BEGIN IMMEDIATE');
      try {
        const version = pragma('user_version');
        if (version === 0) {
          // Never adopt an unknown database merely because its version is zero.
          if (this.#db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().length) throw new Error('Unrecognized SQLite database');
          this.#db.exec(SQLITE_SCHEMA);
          const insert = this.#db.prepare('INSERT INTO server_schema_migrations(name) VALUES (?)');
          for (const name of SCHEMA_MIGRATIONS) insert.run(name);
          this.#db.exec(`PRAGMA user_version = ${SQLITE_SCHEMA_VERSION}`);
        } else if (version !== SQLITE_SCHEMA_VERSION) throw new Error('Unsupported SQLite schema version');
        this.#db.exec('COMMIT');
      } catch (error) { this.#db.exec('ROLLBACK'); throw error; }
      for (const pair of SQLITE_STATEMENTS) {
        if (this.#prepared.has(pair.postgres)) throw new Error('Duplicate SQLite statement mapping');
        this.#prepared.set(pair.postgres, {
          statement: this.#db.prepare(pair.sqlite),
          parameters: [...new Set(pair.sqlite.match(/\$\d+/g) ?? [])],
          timestamps: pair.timestampParameters, timestampArrays: pair.timestampArrayParameters,
        });
      }
    } catch (error) { this.#db.close(); throw error; }
  }

  /** Local host bootstrap only; never exposed as a LAN operation. */
  async bindIdentity(fingerprint: string): Promise<void> {
    if (!/^[a-f0-9]{64}$/.test(fingerprint)) throw new Error('Invalid host identity fingerprint');
    const client = await this.connect();
    try {
      this.#db.exec('BEGIN IMMEDIATE');
      const stored = this.#db.prepare('SELECT fingerprint FROM host_identity WHERE singleton = 1').get();
      if (stored) {
        const value = String(stored.fingerprint);
        if (!/^[a-f0-9]{64}$/.test(value) || !timingSafeEqual(Buffer.from(value, 'hex'), Buffer.from(fingerprint, 'hex'))) {
          throw new Error('Host identity does not match its saved database');
        }
      } else {
        const occupied = this.#db.prepare('SELECT EXISTS(SELECT 1 FROM players) OR EXISTS(SELECT 1 FROM matches) AS occupied').get();
        if (occupied?.occupied !== 0) throw new Error('Host identity is missing from a populated database');
        this.#db.prepare('INSERT INTO host_identity(singleton, fingerprint) VALUES (1, ?)').run(fingerprint);
      }
      this.#db.exec('COMMIT');
      this.#identityBound = true;
    } catch (error) {
      this.#identityBound = false;
      if (this.#db.isTransaction) this.#db.exec('ROLLBACK');
      throw error;
    } finally { client.release(); }
  }

  async connect(): Promise<DatabaseClient> {
    if (this.#closing || this.#closed || this.#fatal) throw this.#fatal ?? new Error('SQLite store is closed');
    const previous = this.#tail;
    let unlock!: () => void;
    this.#tail = new Promise(resolve => { unlock = resolve; });
    await previous;
    if (this.#closed || this.#fatal) { unlock(); throw this.#fatal ?? new Error('SQLite store is closed'); }
    let released = false;
    const client: DatabaseClient = {
      query: async <Row>(sql: string, values: any[] = []) => {
        if (released) throw new Error('SQLite client has been released');
        if (this.#fatal) throw this.#fatal;
        return this.#query<Row>(sql, values);
      },
      release: (discard?: Error | boolean) => {
        if (released) return;
        released = true;
        try {
          if (this.#db.isTransaction) this.#db.exec('ROLLBACK');
          if (discard) this.#fatal = new Error('SQLite transaction outcome is uncertain; restart required');
        } catch { this.#fatal = new Error('SQLite rollback failed; restart required'); }
        finally { unlock(); }
      },
    };
    return client;
  }

  async query<Row = any>(sql: string, values: any[] = []): Promise<DatabaseResult<Row>> {
    const client = await this.connect();
    try { return await client.query<Row>(sql, values); }
    finally { client.release(); }
  }

  #query<Row>(sql: string, values: any[]): DatabaseResult<Row> {
    if (!this.#identityBound && sql !== READINESS_SQL) throw new Error('Host identity must be bound before database access');
    const entry = this.#prepared.get(sql);
    if (!entry) throw new Error('SQL statement is not approved for the Android store');
    const bindings: Record<string, SQLInputValue> = {};
    const expected = Math.max(0, ...entry.parameters.map(name => Number(name.slice(1))));
    if (values.length !== expected) throw new Error('SQLite parameter count mismatch');
    for (const name of entry.parameters) {
      const index = Number(name.slice(1));
      const value = values[index - 1];
      if (entry.timestamps.includes(index) && value !== null) {
        if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3,6}Z$/.test(value)) throw new Error('Invalid timestamp parameter');
        bindings[name] = canonicalTime(value);
      } else if (entry.timestampArrays.includes(index)) {
        if (!Array.isArray(value) || value.some(item => typeof item !== 'string' || !Number.isFinite(Date.parse(item)))) throw new Error('Invalid timestamp array');
        bindings[name] = JSON.stringify(value.map(item => canonicalTime(item)));
      } else bindings[name] = parameter(value);
    }
    try {
      if (entry.statement.columns().length) {
        const rows = entry.statement.all(bindings).map(row => {
          const decoded = rowValue(row);
          if (sql === READINESS_SQL && !this.#identityBound) decoded.writable_primary = false;
          return decoded;
        }) as Row[];
        return { rows, rowCount: rows.length };
      }
      const result = entry.statement.run(bindings);
      return { rows: [], rowCount: Number(result.changes) };
    } catch (error) {
      // IO errors are not an ordinary command rejection. Stop accepting work.
      const code = (error as { errcode?: number }).errcode;
      if (typeof code === 'number' && [10, 11, 13, 14, 26].includes(code & 255)) this.#fatal = new Error('SQLite storage failed; restart required');
      throw error;
    }
  }

  end(): Promise<void> {
    this.#closing = true;
    this.#endTask ??= this.#tail.then(() => {
      if (!this.#closed) { this.#db.close(); this.#closed = true; }
    });
    return this.#endTask;
  }
}
