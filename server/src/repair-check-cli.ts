#!/usr/bin/env node
/** Trusted incoming-runtime validation only; never creates identities or starts services. */
import { createHash, X509Certificate } from 'node:crypto';
import { isAbsolute, normalize } from 'node:path';
import { checkDatabaseReadiness, createProductionPool } from './database.js';
import {
  assertNoAmbientDatabaseConfiguration,
  loadProductionConfig,
  loadProductionConfigMaterial,
  type LoadedProductionConfig,
} from './production-config.js';

export function parseRepairCheckArguments(arguments_: readonly string[]): { readonly mode: 'files' | 'ready'; readonly configPath: string } {
  const [mode, option, configPath] = arguments_;
  if (arguments_.length !== 3 || (mode !== 'files' && mode !== 'ready') || option !== '--config'
    || !configPath || !isAbsolute(configPath) || normalize(configPath) !== configPath || configPath.includes('\0')) {
    throw new Error('Usage: files|ready --config ABSOLUTE_PATH');
  }
  return { mode, configPath };
}

export async function runRepairCheckCli(arguments_: readonly string[]): Promise<void> {
  let loaded: LoadedProductionConfig | undefined;
  try {
    const { mode, configPath } = parseRepairCheckArguments(arguments_);
    if (process.geteuid?.() === 0) throw new Error('Repair configuration validation must run as the existing application service user');
    assertNoAmbientDatabaseConfiguration();
    loaded = mode === 'files'
      ? await loadProductionConfigMaterial(configPath)
      : await loadProductionConfig(configPath);
    if (mode === 'ready') {
      const pool = createProductionPool(loaded.config.database);
      try {
        if (!await checkDatabaseReadiness(pool)) throw new Error('Existing database/schema is not ready; repair validation refused');
      } finally {
        await pool.end();
      }
    }
    if (!Buffer.isBuffer(loaded.tls.cert)) throw new Error('Validated certificate material is unavailable');
    const certificate = new X509Certificate(loaded.tls.cert);
    const publicKey = certificate.publicKey.export({ type: 'spki', format: 'der' });
    const certificatePin = `sha256/${createHash('sha256').update(publicKey).digest('base64')}`;
    // Config contains paths/role/network metadata, never key bytes or pairing codes.
    process.stdout.write(`${JSON.stringify({ mode, config: loaded.config, certificatePin,
      databaseReady: mode === 'ready' ? true : null })}\n`);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown repair validation failure';
    process.stderr.write(`Repair validation refused: ${message}\n`);
    process.exitCode = 1;
  } finally {
    loaded?.credentialHashKey.fill(0);
    if (Buffer.isBuffer(loaded?.tls.key)) loaded.tls.key.fill(0);
  }
}

if (import.meta.main) {
  await runRepairCheckCli(process.argv.slice(2));
}
