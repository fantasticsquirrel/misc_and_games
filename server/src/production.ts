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
import { closeWithin, registerShutdownSignals, ShutdownDeadlineError, type ShutdownSignal } from './lifecycle.js';
import { ProductionLanTlsTransport } from './transport.js';
import { DeviceStatusServer, deviceStatusSnapshot } from './device-status.js';

export interface ProductionStartArguments {
  readonly configPath: string;
  readonly acknowledgement: typeof PRODUCTION_ACKNOWLEDGEMENT;
}

/** Attempt every bounded cleanup even if an earlier local listener fails. */
export async function closeProductionResources(resources: {
  readonly deviceStatus?: Pick<DeviceStatusServer, 'close'>;
  readonly transport?: Pick<ProductionLanTlsTransport, 'close'>;
  readonly pool?: Pick<ReturnType<typeof createProductionPool>, 'end'>;
}): Promise<void> {
  // Close both admission boundaries concurrently before ending their shared
  // pool. Maximum remains 10s + 5s, leaving margin under systemd's 20s stop.
  const listeners = await Promise.allSettled([
    Promise.resolve().then(() => resources.deviceStatus ? closeWithin(resources.deviceStatus.close(), 5_000, 'Devices reader shutdown') : undefined),
    Promise.resolve().then(() => resources.transport ? closeWithin(resources.transport.close(), 10_000, 'Transport shutdown') : undefined),
  ]);
  const failures: unknown[] = listeners.flatMap(result => result.status === 'rejected' ? [result.reason] : []);
  try {
    if (resources.pool) await closeWithin(resources.pool.end(), 5_000, 'Database pool shutdown');
  } catch (error) { failures.push(error); }
  // A deadline must retain the CLI's terminal process-exit behavior even if an
  // earlier independent cleanup returned a different error.
  if (failures.length) throw failures.find(error => error instanceof ShutdownDeadlineError) ?? failures[0];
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
  let deviceStatus: DeviceStatusServer | undefined;
  let shutdownTask: Promise<void> | undefined;
  let shutdownAnnounced = false;

  const announceShutdown = (signal: ShutdownSignal) => {
    if (shutdownAnnounced) return;
    shutdownAnnounced = true;
    process.stdout.write(`${JSON.stringify({ event: 'shutdown-requested', signal })}\n`);
  };
  const closeResources = (): Promise<void> => {
    // The transport waits for admitted application work before resolving;
    // only then is it safe to end the database pool.
    shutdownTask ??= closeProductionResources({ deviceStatus, transport, pool });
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
    const runningTransport = transport;
    deviceStatus = new DeviceStatusServer(() => deviceStatusSnapshot(productionPool, () => runningTransport.deviceConnections()));
    // A private-reader failure must occur before HTTPS readiness is exposed;
    // otherwise an installer could observe ready=yes just before startup exits.
    await deviceStatus.listen();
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
