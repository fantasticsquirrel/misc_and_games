export { LanMultiplayerClient, createMemoryVault, type ClientSnapshot } from './client.js';
export { ClientError } from './errors.js';
export { createMemoryPendingCommandStore, type PendingCommandJournalScope, type PendingCommandStore } from './pendingStore.js';
export type { LifecycleAction, LifecycleActionType, PendingCommand } from './protocol/commands.js';
export type { DiscoveryCursor, ResumableMatch, ResumableRoom } from './protocol/discovery.js';
export type { MatchView } from './protocol/match.js';
export type { CredentialVault, PairingRequestView, StoredCredentials } from './protocol/pairing.js';
export type { RoomMember, RoomSeat, RoomView } from './protocol/rooms.js';
export {
  APP_PROTOCOL_VERSION, SUPPORTED_GAMES,
  type ServerConnection, type ServerGameManifest, type ServerIdentity, type SupportedGameId,
} from './protocol/server.js';
export type { Json, RequestTransport, TransportResponse } from './protocol/wire.js';
