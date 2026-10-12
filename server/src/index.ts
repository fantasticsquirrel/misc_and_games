export { applySchema } from './schema.js';
export { MatchCoordinator } from './coordinator.js';
export type { CommandResponse, MatchView, ProjectedEvent, ResumableMatch } from './coordinator.js';
export { DomainError, isDomainError } from './errors.js';
export { IdentityService } from './identity.js';
export type { AuthenticatedSession, IssuedPairing, PairedIdentity } from './identity.js';
export { LobbyService } from './lobby.js';
export type { CreatedRoom, LeaveRoomResult, RoomView } from './lobby.js';
export { createProductionRegistry, GameRegistry, registerGameModule } from './modules.js';
export type { RegisteredGameModule } from './modules.js';
export { createSecretHasher } from './security.js';
export { LoopbackTlsTransport } from './transport.js';
export type { LoopbackTransportOptions, SecurityLogRecord, ServerIdentityView, TransportLimits } from './transport.js';

/**
 * There is intentionally no production `listen` entry point in Phase B.
 * Live LAN binding, interface/subnet enforcement, certificates, firewall checks,
 * and installed-Android trust remain gated work. Tests can only create the
 * exact-loopback TLS transport exported above.
 */
