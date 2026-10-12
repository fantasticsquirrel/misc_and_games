import { createSecretHasher } from './security.js';
import { createProductionPool, checkDatabaseReadiness } from './database.js';
import { IdentityService } from './identity.js';
import { LobbyService } from './lobby.js';
import { MatchCoordinator } from './coordinator.js';
import { createProductionRegistry } from './modules.js';
import {
  assertNoAmbientDatabaseConfiguration,
  loadProductionConfig,
  PRODUCTION_ACKNOWLEDGEMENT,
} from './production-config.js';
import { closeWithin, registerShutdownSignals, type ShutdownSignal } from './lifecycle.js';
import { ProductionLanTlsTransport } from './transport.js';

export interface ProductionStartArguments {
  readonly configPath: string;
  readonly acknowledgement: typeof PRODUCTION_ACKNOWLEDGEMENT;
}

function singleOption(arguments_: readonly string[], name: string): string {
  const indexes = arguments_.flatMap((value, index) => value === name ? [index] : []);
  if (indexes.length !== 1 || indexes[0] === arguments_.length - 1) throw new Error(`Exactly one ${name} option is required`);
  return arguments_[indexes[0]! + 1]!;
}

export function parseProductionStartArguments(arguments_: readonly string[]): ProductionStartArguments {
  if (arguments_.length !== 5 || arguments_[0] !== 'start') {
    throw new Error('Usage: start --config ABSOLUTE_PATH --acknowledgement I_ACKNOWLEDGE_PRIVATE_LAN_LISTENING');
  }
  const configPath = singleOption(arguments_, '--config');
  const acknowledgement = singleOption(arguments_, '--acknowledgement');
  if (acknowledgement !== PRODUCTION_ACKNOWLEDGEMENT) throw new Error('Exact production LAN acknowledgement is required');
  const optionNames = [arguments_[1], arguments_[3]].sort();
  if (JSON.stringify(optionNames) !== JSON.stringify(['--acknowledgement', '--config'])) {
    throw new Error('Unknown, duplicate, or positional production option');
  }
  return { configPath, acknowledgement };
}

export async function startProductionServer(arguments_: ProductionStartArguments): Promise<void> {
  if (arguments_.acknowledgement !== PRODUCTION_ACKNOWLEDGEMENT) {
    throw new Error('Exact production LAN acknowledgement is required');
  }
  if (process.geteuid?.() === 0) throw new Error('Production server refuses to run as root');
  assertNoAmbientDatabaseConfiguration();
  process.umask(0o077);
  const shutdownSignal = registerShutdownSignals();
  let loaded: Awaited<ReturnType<typeof loadProductionConfig>> | undefined;
  let pool: ReturnType<typeof createProductionPool> | undefined;
  let transport: ProductionLanTlsTransport | undefined;
  let shutdownTask: Promise<void> | undefined;
  let shutdownAnnounced = false;

  const announceShutdown = (signal: ShutdownSignal) => {
    if (shutdownAnnounced) return;
    shutdownAnnounced = true;
    process.stdout.write(`${JSON.stringify({ event: 'shutdown-requested', signal })}\n`);
  };
  const closeResources = (): Promise<void> => {
    shutdownTask ??= (async () => {
      // The transport waits for admitted application work before resolving;
      // only then is it safe to end the database pool.
      if (transport) await closeWithin(transport.close(), 10_000, 'Transport shutdown');
      if (pool) await closeWithin(pool.end(), 5_000, 'Database pool shutdown');
    })();
    return shutdownTask;
  };

  try {
    loaded = await loadProductionConfig(arguments_.configPath);
    if (shutdownSignal.requestedSignal) {
      announceShutdown(shutdownSignal.requestedSignal);
      await closeResources();
      process.stdout.write(`${JSON.stringify({ event: 'shutdown-complete' })}\n`);
      return;
    }
    pool = createProductionPool(loaded.config.database);
    const productionPool = pool;
    if (!await checkDatabaseReadiness(productionPool)) throw new Error('Database/schema is not ready; startup refused');
    if (shutdownSignal.requestedSignal) {
      announceShutdown(shutdownSignal.requestedSignal);
      await closeResources();
      process.stdout.write(`${JSON.stringify({ event: 'shutdown-complete' })}\n`);
      return;
    }
    const hasher = createSecretHasher(loaded.credentialHashKey);
    loaded.credentialHashKey.fill(0);
    const registry = createProductionRegistry();
    const identities = new IdentityService(productionPool, hasher);
    const lobby = new LobbyService(productionPool, identities, registry, hasher);
    const coordinator = new MatchCoordinator(productionPool, identities, registry, hasher);
    transport = new ProductionLanTlsTransport({
      tls: loaded.tls,
      allowedOrigin: loaded.config.network.allowedOrigin,
      networkPolicy: loaded.networkPolicy,
      port: loaded.config.network.port,
      serverName: loaded.config.serverName,
      identities,
      lobby,
      coordinator,
      readiness: () => checkDatabaseReadiness(productionPool),
      log: record => process.stdout.write(`${JSON.stringify(record)}\n`),
    });
    const listener = await transport.listen();
    if (!shutdownSignal.requestedSignal) {
      process.stdout.write(`${JSON.stringify({
        event: 'production-ready',
        interface: loaded.config.network.interfaceName,
        bindAddress: listener.host,
        port: listener.port,
        allowedSubnet: loaded.config.network.allowedSubnet,
      })}\n`);
    }
    const signal = shutdownSignal.requestedSignal ?? await shutdownSignal.wait;
    announceShutdown(signal);
    await closeResources();
    process.stdout.write(`${JSON.stringify({ event: 'shutdown-complete' })}\n`);
  } catch (error) {
    try {
      await closeResources();
    } catch (shutdownError) {
      throw shutdownError;
    }
    throw error;
  } finally {
    loaded?.credentialHashKey.fill(0);
    shutdownSignal.dispose();
  }
}
