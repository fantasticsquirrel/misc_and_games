export { applySchema } from './schema.js';
export { checkDatabaseReadiness, createProductionPool } from './database.js';
export { MatchCoordinator } from './coordinator.js';
export type { BotAdvanceResponse, CommandResponse, MatchView, ProjectedEvent, ResumableMatch } from './coordinator.js';
export { DomainError, isDomainError } from './errors.js';
export { IdentityService } from './identity.js';
export type { AuthenticatedSession, IssuedPairing, PairedIdentity } from './identity.js';
export { LobbyService } from './lobby.js';
export type { CreatedRoom, LeaveRoomResult, RoomJoinMode, RoomRole, RoomView } from './lobby.js';
export { createProductionRegistry, GameRegistry, registerGameModule } from './modules.js';
export type { RegisteredGameModule } from './modules.js';
export { createSecretHasher } from './security.js';
export { ProductionNetworkPolicy, isCanonicalRfc1918Ipv4 } from './network-policy.js';
export type { ProductionNetworkSelection } from './network-policy.js';
export {
  assertNoAmbientDatabaseConfiguration,
  assertPrivateSocketDirectory,
  loadProductionConfig,
  PRODUCTION_ACKNOWLEDGEMENT,
  validateTlsMaterial,
} from './production-config.js';
export type { LoadedProductionConfig, ProductionConfig, ProductionDatabaseConfig } from './production-config.js';
export {
  ShutdownDeadlineError,
  closeWithin,
  registerShutdownSignals,
  waitForShutdownSignal,
} from './lifecycle.js';
export type { ShutdownSignal, ShutdownSignalRegistration, SignalEmitter } from './lifecycle.js';
export {
  BACKUP_ACKNOWLEDGEMENT,
  RESTORE_ACKNOWLEDGEMENT,
  backupDatabase,
  restoreDatabase,
} from './operations.js';
export type { BackupOptions, ExplicitDatabaseTarget, RestoreOptions } from './operations.js';
export { LoopbackTlsTransport } from './transport.js';
export type { LoopbackTransportOptions, SecurityLogRecord, ServerIdentityView, TransportLimits } from './transport.js';

/**
 * The library surface intentionally exports only the exact-loopback transport.
 * Production LAN binding is reachable through the separately reviewed CLI and
 * its strict config/acknowledgement boundary; automated tests do not invoke it.
 * Host firewall and installed-device trust remain deployment gates.
 */

export type { DiscoveryCursor } from './discovery.js';
