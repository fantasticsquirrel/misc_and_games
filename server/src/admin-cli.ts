#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { checkDatabaseReadiness, createProductionPool } from './database.js';
import { IdentityService, type IssuedPairing } from './identity.js';
import { assertNoAmbientDatabaseConfiguration, loadProductionConfig } from './production-config.js';
import { createSecretHasher } from './security.js';

export const LOCAL_PAIRING_ACKNOWLEDGEMENT = 'I_ACKNOWLEDGE_LOCAL_PAIRING_CODE';

export interface LocalPairingArguments {
  readonly configPath: string;
  readonly displayName: string;
  readonly acknowledgement: typeof LOCAL_PAIRING_ACKNOWLEDGEMENT;
}

function exactOptionPairs(arguments_: readonly string[]): ReadonlyMap<string, string> {
  if (arguments_.length !== 7 || arguments_[0] !== 'pair') {
    throw new Error(
      'Usage: pair --config ABSOLUTE_PATH --display-name NAME '
      + '--acknowledgement I_ACKNOWLEDGE_LOCAL_PAIRING_CODE',
    );
  }
  const values = new Map<string, string>();
  for (let index = 1; index < arguments_.length; index += 2) {
    const option = arguments_[index]!;
    const value = arguments_[index + 1]!;
    if (!option.startsWith('--') || values.has(option)) throw new Error('Unknown or duplicate local-admin option');
    values.set(option, value);
  }
  const expected = ['--acknowledgement', '--config', '--display-name'];
  if (values.size !== expected.length || expected.some(option => !values.has(option))) {
    throw new Error('Unknown or missing local-admin option');
  }
  return values;
}

export function parseLocalPairingArguments(arguments_: readonly string[]): LocalPairingArguments {
  const values = exactOptionPairs(arguments_);
  const acknowledgement = values.get('--acknowledgement');
  if (acknowledgement !== LOCAL_PAIRING_ACKNOWLEDGEMENT) {
    throw new Error('Exact local pairing acknowledgement is required');
  }
  return {
    configPath: values.get('--config')!,
    displayName: values.get('--display-name')!,
    acknowledgement,
  };
}

export async function issueLocalPairing(arguments_: LocalPairingArguments): Promise<IssuedPairing> {
  if (arguments_.acknowledgement !== LOCAL_PAIRING_ACKNOWLEDGEMENT) {
    throw new Error('Exact local pairing acknowledgement is required');
  }
  if (process.geteuid?.() === 0) throw new Error('Local pairing refuses to run as root');
  assertNoAmbientDatabaseConfiguration();
  process.umask(0o077);
  const loaded = await loadProductionConfig(arguments_.configPath);
  const pool = createProductionPool(loaded.config.database);
  try {
    if (!await checkDatabaseReadiness(pool)) throw new Error('Database/schema is not ready; pairing refused');
    const hasher = createSecretHasher(loaded.credentialHashKey);
    loaded.credentialHashKey.fill(0);
    return await new IdentityService(pool, hasher).issuePairingCode(arguments_.displayName);
  } finally {
    loaded.credentialHashKey.fill(0);
    await pool.end();
  }
}

export async function runLocalAdminCli(arguments_: readonly string[]): Promise<void> {
  try {
    assertNoAmbientDatabaseConfiguration();
    const pairing = await issueLocalPairing(parseLocalPairingArguments(arguments_));
    process.stdout.write(`${JSON.stringify({ event: 'pairing-issued', ...pairing })}\n`);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown local-admin failure';
    process.stderr.write(`Local admin action refused: ${message}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  await runLocalAdminCli(process.argv.slice(2));
}
