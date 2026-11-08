import { LanMultiplayerClient } from '@little-game-hub/multiplayer-client';
import { createCredentialVault } from './credentials';
import { createPendingCommandStore } from './pendingStore';
import { createPlatformTransport } from './transport';

export function createAppMultiplayerClient(): LanMultiplayerClient {
  return new LanMultiplayerClient(createPlatformTransport, createCredentialVault(), undefined, undefined, createPendingCommandStore());
}

export type { ClientSnapshot, MatchView, RoomView, SupportedGameId } from '@little-game-hub/multiplayer-client';
export { LanMultiplayerClient, SUPPORTED_GAMES } from '@little-game-hub/multiplayer-client';
