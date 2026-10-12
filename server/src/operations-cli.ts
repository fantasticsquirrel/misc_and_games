#!/usr/bin/env node
import {
  BACKUP_ACKNOWLEDGEMENT,
  RESTORE_ACKNOWLEDGEMENT,
  backupDatabase,
  restoreDatabase,
  type ExplicitDatabaseTarget,
} from './operations.js';
import { assertNoAmbientDatabaseConfiguration } from './production-config.js';

function parseOptions(arguments_: readonly string[]): { readonly command: string; readonly values: ReadonlyMap<string, string> } {
  const [command, ...rest] = arguments_;
  if (!command || rest.length % 2 !== 0) throw new Error('Operation and explicit option/value pairs are required');
  const values = new Map<string, string>();
  for (let index = 0; index < rest.length; index += 2) {
    const name = rest[index]!;
    const value = rest[index + 1]!;
    if (!name.startsWith('--') || values.has(name) || value.startsWith('--')) throw new Error('Invalid or duplicate operation option');
    values.set(name, value);
  }
  return { command, values };
}

function exactOptions(values: ReadonlyMap<string, string>, expected: readonly string[]): void {
  if (values.size !== expected.length || expected.some(name => !values.has(name))) {
    throw new Error(`Options must be exactly: ${expected.join(', ')}`);
  }
}

function databaseTarget(values: ReadonlyMap<string, string>): ExplicitDatabaseTarget {
  return {
    socketDirectory: values.get('--socket-directory')!,
    port: Number(values.get('--port')),
    database: values.get('--database')!,
    user: values.get('--user')!,
  };
}

try {
  assertNoAmbientDatabaseConfiguration();
  process.umask(0o077);
  const { command, values } = parseOptions(process.argv.slice(2));
  if (command === 'backup') {
    exactOptions(values, [
      '--socket-directory', '--port', '--database', '--user', '--archive', '--pg-dump', '--pg-restore',
      '--timeout-ms', '--acknowledgement',
    ]);
    if (values.get('--acknowledgement') !== BACKUP_ACKNOWLEDGEMENT) throw new Error('Exact backup acknowledgement is required');
    await backupDatabase({
      ...databaseTarget(values),
      archive: values.get('--archive')!,
      pgDump: values.get('--pg-dump')!,
      pgRestore: values.get('--pg-restore')!,
      timeoutMs: Number(values.get('--timeout-ms')),
    });
    process.stdout.write(`${JSON.stringify({ event: 'backup-complete', archive: values.get('--archive') })}\n`);
  } else if (command === 'restore') {
    exactOptions(values, [
      '--socket-directory', '--port', '--database', '--user', '--archive', '--pg-restore', '--timeout-ms',
      '--acknowledgement',
    ]);
    if (values.get('--acknowledgement') !== RESTORE_ACKNOWLEDGEMENT) throw new Error('Exact restore acknowledgement is required');
    await restoreDatabase({
      ...databaseTarget(values),
      archive: values.get('--archive')!,
      pgRestore: values.get('--pg-restore')!,
      timeoutMs: Number(values.get('--timeout-ms')),
    });
    process.stdout.write(`${JSON.stringify({ event: 'restore-complete', database: values.get('--database') })}\n`);
  } else {
    throw new Error('Operation must be exactly backup or restore');
  }
} catch (error) {
  const message = error instanceof Error ? error.message : 'Unknown operations failure';
  process.stderr.write(`Operation refused: ${message}\n`);
  process.exitCode = 1;
}
