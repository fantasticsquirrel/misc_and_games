import { LanMultiplayerClient } from '@little-game-hub/multiplayer-client';
import { createCredentialVault } from './credentials';
import { createPlatformTransport } from './transport';

export function createAppMultiplayerClient(): LanMultiplayerClient {
  return new LanMultiplayerClient(createPlatformTransport, createCredentialVault());
}

export type { ClientSnapshot, MatchView, RoomView, SupportedGameId } from '@little-game-hub/multiplayer-client';
export { LanMultiplayerClient, SUPPORTED_GAMES } from '@little-game-hub/multiplayer-client';
