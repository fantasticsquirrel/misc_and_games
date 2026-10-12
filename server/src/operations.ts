import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { chmod, lstat, open, realpath, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, join, normalize } from 'node:path';
import { Pool } from 'pg';
import { checkDatabaseReadiness } from './database.js';
import { assertNoAmbientDatabaseConfiguration, assertPrivateSocketDirectory } from './production-config.js';

const MAX_ARCHIVE_BYTES = 4 * 1024 * 1024 * 1024;
const MAX_TOOL_OUTPUT_BYTES = 64 * 1024;

export const BACKUP_ACKNOWLEDGEMENT = 'I_ACKNOWLEDGE_EXPLICIT_DATABASE_BACKUP';
export const RESTORE_ACKNOWLEDGEMENT = 'I_ACKNOWLEDGE_EMPTY_DATABASE_RESTORE';

export interface ExplicitDatabaseTarget {
  readonly socketDirectory: string;
  readonly port: number;
  readonly database: string;
  readonly user: string;
}

export interface BackupOptions extends ExplicitDatabaseTarget {
  readonly archive: string;
  readonly pgDump: string;
  readonly pgRestore: string;
  readonly timeoutMs: number;
}

export interface RestoreOptions extends ExplicitDatabaseTarget {
  readonly archive: string;
  readonly pgRestore: string;
  readonly timeoutMs: number;
}

function checkedIdentifier(value: string, label: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_.-]{0,62}$/.test(value)) throw new Error(`${label} is invalid`);
  return value;
}

function checkedAbsolutePath(value: string, label: string): string {
  if (!isAbsolute(value) || normalize(value) !== value || value.includes('\0')) {
    throw new Error(`${label} must be a normalized absolute path`);
  }
  return value;
}

async function assertExecutable(path: string, label: string): Promise<void> {
  checkedAbsolutePath(path, label);
  const [stat, resolved] = await Promise.all([lstat(path), realpath(path)]).catch(() => {
    throw new Error(`${label} is unavailable`);
  });
  if (resolved !== path || !stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o111) === 0) {
    throw new Error(`${label} must be an explicit canonical executable file`);
  }
}

async function assertPrivateDirectory(path: string, label: string): Promise<void> {
  const [stat, resolved] = await Promise.all([lstat(path), realpath(path)]).catch(() => {
    throw new Error(`${label} is unavailable`);
  });
  if (resolved !== path || !stat.isDirectory() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0) {
    throw new Error(`${label} must be a canonical mode-private directory`);
  }
}

async function validateTarget(target: ExplicitDatabaseTarget): Promise<void> {
  checkedAbsolutePath(target.socketDirectory, 'Database socket directory');
  checkedIdentifier(target.database, 'Database name');
  checkedIdentifier(target.user, 'Database user');
  if (!Number.isInteger(target.port) || target.port < 1 || target.port > 65535) throw new Error('Database port is invalid');
  await assertPrivateSocketDirectory(target.socketDirectory);
  const socketPath = join(target.socketDirectory, `.s.PGSQL.${target.port}`);
  const socket = await lstat(socketPath).catch(() => null);
  if (!socket?.isSocket() || socket.isSymbolicLink()) throw new Error('Exact PostgreSQL Unix socket is unavailable');
}

function cleanToolEnvironment(): NodeJS.ProcessEnv {
  return {
    HOME: '/nonexistent',
    LANG: 'C',
    LC_ALL: 'C',
    PATH: '/usr/bin:/bin',
    PGPASSFILE: '/dev/null',
    PGSERVICEFILE: '/dev/null',
    PGSYSCONFDIR: '/nonexistent',
    PGSSLMODE: 'disable',
  };
}

async function runBounded(binary: string, arguments_: readonly string[], timeoutMs: number): Promise<void> {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 30 * 60_000) {
    throw new Error('Database tool timeout must be between 1 second and 30 minutes');
  }
  await new Promise<void>((resolve, reject) => {
    const child = spawn(binary, [...arguments_], {
      env: cleanToolEnvironment(),
      stdio: ['ignore', 'ignore', 'pipe'],
      shell: false,
    });
    let stderr = '';
    let terminated = false;
    let hardKill: NodeJS.Timeout | undefined;
    const terminate = () => {
      if (terminated) return;
      terminated = true;
      child.kill('SIGTERM');
      hardKill = setTimeout(() => child.kill('SIGKILL'), 1_000);
      hardKill.unref();
    };
    const timeout = setTimeout(terminate, timeoutMs);
    timeout.unref();
    child.stderr.on('data', chunk => {
      stderr += Buffer.from(chunk).toString('utf8');
      if (Buffer.byteLength(stderr, 'utf8') > MAX_TOOL_OUTPUT_BYTES) {
        stderr = stderr.slice(-MAX_TOOL_OUTPUT_BYTES);
        terminate();
      }
    });
    child.once('error', error => {
      clearTimeout(timeout);
      if (hardKill) clearTimeout(hardKill);
      reject(new Error(`Database tool could not start: ${error.message}`));
    });
    child.once('close', (code, signal) => {
      clearTimeout(timeout);
      if (hardKill) clearTimeout(hardKill);
      if (code === 0 && !terminated) resolve();
      else reject(new Error(`Database tool failed (${terminated ? 'bounded termination' : signal ?? code}): ${stderr.trim()}`));
    });
  });
}

function toolConnectionArguments(target: ExplicitDatabaseTarget): string[] {
  return [
    `--host=${target.socketDirectory}`,
    `--port=${target.port}`,
    `--username=${target.user}`,
    `--dbname=${target.database}`,
    '--no-password',
  ];
}

async function archiveIdentity(path: string): Promise<{ readonly dev: number; readonly ino: number }> {
  const stat = await lstat(path);
  return { dev: stat.dev, ino: stat.ino };
}

async function removeOwnedArchive(path: string, identity: { readonly dev: number; readonly ino: number }): Promise<void> {
  const current = await lstat(path).catch(() => null);
  if (current && current.dev === identity.dev && current.ino === identity.ino && current.isFile()) {
    await unlink(path).catch(() => undefined);
  }
}

async function assertCustomArchive(path: string, privateMode: boolean): Promise<void> {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW).catch(() => {
    throw new Error('Backup archive cannot be opened without following symlinks');
  });
  try {
    const [stat, resolved] = await Promise.all([handle.stat(), realpath(path)]);
    if (resolved !== path || !stat.isFile() || stat.nlink !== 1 || stat.size < 5 || stat.size > MAX_ARCHIVE_BYTES) {
      throw new Error('Backup archive must be one bounded canonical regular file');
    }
    if (privateMode && (stat.mode & 0o077) !== 0) throw new Error('Backup archive permissions must be 0600 or stricter');
    const effectiveUid = process.geteuid?.();
    if (privateMode && effectiveUid !== undefined && stat.uid !== effectiveUid) {
      throw new Error('Backup archive must be owned by the operations user');
    }
    const signature = Buffer.alloc(5);
    await handle.read(signature, 0, signature.length, 0);
    if (signature.toString('ascii') !== 'PGDMP') throw new Error('Backup archive is not PostgreSQL custom format');
  } finally {
    await handle.close();
  }
}

export async function backupDatabase(options: BackupOptions): Promise<void> {
  assertNoAmbientDatabaseConfiguration();
  await validateTarget(options);
  checkedAbsolutePath(options.archive, 'Backup archive');
  await assertPrivateDirectory(dirname(options.archive), 'Backup archive directory');
  await Promise.all([
    assertExecutable(options.pgDump, 'pg_dump'),
    assertExecutable(options.pgRestore, 'pg_restore'),
  ]);
  const sourcePool = adminPool(options);
  try {
    if (!await checkDatabaseReadiness(sourcePool)) throw new Error('Refusing to back up a database without the exact ready schema');
  } finally {
    await sourcePool.end();
  }
  const handle = await open(options.archive, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600).catch(error => {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error('Refusing to overwrite an existing backup archive');
    throw error;
  });
  const stat = await handle.stat();
  const identity = { dev: stat.dev, ino: stat.ino };
  await handle.close();
  try {
    await runBounded(options.pgDump, [
      ...toolConnectionArguments(options),
      '--format=custom',
      '--compress=6',
      '--no-owner',
      '--no-privileges',
      '--serializable-deferrable',
      `--file=${options.archive}`,
    ], options.timeoutMs);
    const current = await archiveIdentity(options.archive);
    if (current.dev !== identity.dev || current.ino !== identity.ino) throw new Error('Backup archive identity changed during creation');
    await chmod(options.archive, 0o600);
    await assertCustomArchive(options.archive, true);
    await runBounded(options.pgRestore, ['--list', options.archive], options.timeoutMs);
  } catch (error) {
    await removeOwnedArchive(options.archive, identity);
    throw error;
  }
}

function adminPool(target: ExplicitDatabaseTarget): Pool {
  return new Pool({
    host: target.socketDirectory,
    port: target.port,
    database: target.database,
    user: target.user,
    // Prevent node-postgres from reading ~/.pgpass. Restore supports only
    // peer-authenticated access on the explicit Unix socket.
    password: () => '',
    ssl: false,
    application_name: 'little-game-hub-restore',
    max: 2,
    connectionTimeoutMillis: 5_000,
    query_timeout: 5_000,
    statement_timeout: 5_000,
    lock_timeout: 5_000,
    idle_in_transaction_session_timeout: 5_000,
    allowExitOnIdle: true,
  });
}

export async function restoreDatabase(options: RestoreOptions): Promise<void> {
  assertNoAmbientDatabaseConfiguration();
  await validateTarget(options);
  checkedAbsolutePath(options.archive, 'Backup archive');
  await assertExecutable(options.pgRestore, 'pg_restore');
  await assertCustomArchive(options.archive, true);
  const pool = adminPool(options);
  try {
    const guard = await pool.connect();
    try {
      const lock = await guard.query<{ locked: boolean }>(
        `SELECT pg_try_advisory_lock(hashtext('little-game-hub-exclusive-restore')) AS locked`,
      );
      if (!lock.rows[0]?.locked) throw new Error('Another restore operation holds the database guard');
      const existing = await guard.query<{ dirty: boolean }>(`
        SELECT
          EXISTS (
            SELECT 1 FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
              AND n.nspname !~ '^pg_toast'
              AND n.nspname !~ '^pg_temp_'
          )
          OR EXISTS (
            SELECT 1 FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
              AND n.nspname !~ '^pg_toast'
              AND n.nspname !~ '^pg_temp_'
          )
          OR EXISTS (
            SELECT 1 FROM pg_type t
            JOIN pg_namespace n ON n.oid = t.typnamespace
            WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
              AND n.nspname !~ '^pg_toast'
              AND n.nspname !~ '^pg_temp_'
          )
          OR EXISTS (
            SELECT 1 FROM pg_extension WHERE extname <> 'plpgsql'
          )
          OR EXISTS (
            SELECT 1 FROM pg_namespace
            WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'public')
              AND nspname !~ '^pg_toast'
              AND nspname !~ '^pg_temp_'
          ) AS dirty
      `);
      if (existing.rows[0]?.dirty !== false) throw new Error('Refusing to restore into a nonempty database');
      await runBounded(options.pgRestore, [
        ...toolConnectionArguments(options),
        '--exit-on-error',
        '--single-transaction',
        '--no-owner',
        '--no-privileges',
        options.archive,
      ], options.timeoutMs);
    } finally {
      await guard.query(`SELECT pg_advisory_unlock(hashtext('little-game-hub-exclusive-restore'))`).catch(() => undefined);
      guard.release();
    }
    if (!await checkDatabaseReadiness(pool)) throw new Error('Restored database schema failed readiness validation');
  } finally {
    await pool.end();
  }
}
