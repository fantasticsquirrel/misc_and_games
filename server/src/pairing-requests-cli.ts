#!/usr/bin/env node
import { isAbsolute, normalize } from 'node:path';
import { checkDatabaseReadiness, createProductionPool } from './database.js';
import { IdentityService } from './identity.js';
import { parsePairingRequestSnapshot, type PairingRequestSnapshot } from './pairing-requests.js';
import { assertNoAmbientDatabaseConfiguration, loadProductionConfig } from './production-config.js';
import { createSecretHasher } from './security.js';

export const LOCAL_PAIRING_APPROVAL_ACKNOWLEDGEMENT = 'I_ACKNOWLEDGE_LOCAL_PAIRING_APPROVAL';
const USAGE = 'Usage: list|approve|deny --config ABSOLUTE_PATH --acknowledgement I_ACKNOWLEDGE_LOCAL_PAIRING_APPROVAL';
const MAX_INPUT_BYTES = 4096;
export interface PairingRequestArguments {
  readonly operation: 'list' | 'approve' | 'deny';
  readonly configPath: string;
}

export function parsePairingRequestArguments(arguments_: readonly string[]): PairingRequestArguments {
  const [operation, configOption, configPath, acknowledgementOption, acknowledgement] = arguments_;
  if (arguments_.length !== 5 || !['list', 'approve', 'deny'].includes(operation ?? '')
    || configOption !== '--config' || !configPath || !isAbsolute(configPath) || normalize(configPath) !== configPath || configPath.includes('\0')
    || acknowledgementOption !== '--acknowledgement' || acknowledgement !== LOCAL_PAIRING_APPROVAL_ACKNOWLEDGEMENT) throw new Error(USAGE);
  return { operation: operation as PairingRequestArguments['operation'], configPath };
}

export function parsePairingDecisionInput(raw: string): PairingRequestSnapshot {
  if (Buffer.byteLength(raw, 'utf8') > MAX_INPUT_BYTES) throw new Error('Pairing decision input is too large');
  try { return parsePairingRequestSnapshot(JSON.parse(raw)); }
  catch { throw new Error('Pairing decision requires the exact reviewed request snapshot'); }
}

async function readDecisionInput(): Promise<PairingRequestSnapshot> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > MAX_INPUT_BYTES) throw new Error('Pairing decision input is too large');
    chunks.push(bytes);
  }
  return parsePairingDecisionInput(Buffer.concat(chunks).toString('utf8'));
}

export async function runPairingRequestsCli(arguments_: readonly string[]): Promise<void> {
  try {
    assertNoAmbientDatabaseConfiguration();
    const options = parsePairingRequestArguments(arguments_);
    if (process.geteuid?.() === 0) throw new Error('Local pairing approval refuses to run as root');
    process.umask(0o077);
    const expected = options.operation === 'list' ? undefined : await readDecisionInput();
    const loaded = await loadProductionConfig(options.configPath);
    const pool = createProductionPool(loaded.config.database);
    try {
      if (!await checkDatabaseReadiness(pool)) throw new Error('Database/schema is not ready; pairing approval refused');
      const hasher = createSecretHasher(loaded.credentialHashKey);
      loaded.credentialHashKey.fill(0);
      const requests = new IdentityService(pool, hasher).pairingRequests;
      const result = options.operation === 'list' ? await requests.list() : await requests.decide(expected, options.operation);
      process.stdout.write(`${JSON.stringify(result)}\n`);
    } finally {
      loaded.credentialHashKey.fill(0);
      await pool.end();
    }
  } catch {
    // Request data, proof tokens, paths and raw database failures never reach
    // privileged helper logs; operators can refresh the bounded pending list.
    process.stderr.write('Pairing approval refused. Refresh pending requests and review the exact unexpired request.\n');
    process.exitCode = 1;
  }
}

if (import.meta.main) await runPairingRequestsCli(process.argv.slice(2));
