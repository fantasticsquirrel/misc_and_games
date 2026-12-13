import type React from 'react';
import type { GameSessionCodec, SessionRead, SessionRegistrar } from './session';
import type { Data, GameStore } from '../storage/store';
import type { LanMultiplayerClient } from '@little-game-hub/multiplayer-client';
export interface GameProps {
  store: GameStore;
  data: Data;
  onExit?: () => void;
  registerSession?: SessionRegistrar;
  systemBackSignal?: number;
  multiplayer?: LanMultiplayerClient;
}
export interface LibrarySummary {
  status: SessionRead<unknown>['status'];
  best?: number;
  mode?: string;
  /** Primary slot to recover, plus other slots necessary to resume this mode. */
  slot?: GameSessionCodec<unknown>;
  relatedSlots?: readonly string[];
  /** Also check separately stored progress, such as a Campaign bank or legacy board. */
  matchesDurable?: (durable:Data)=>boolean;
}
export interface GameModule {
  id: string;
  title: string;
  accent: string;
  Screen: React.ComponentType<GameProps>;
  Preview: React.ComponentType;
  session: GameSessionCodec<unknown>;
  library?: (data: Data) => LibrarySummary;
  immersive?: boolean;
  layout?: (width:number, height:number) => 'standard' | 'titled' | 'overlay' | 'immersive';
  /** Only for games with their own guarded replacement flow. */
  ownsRecovery?: boolean;
  description?: string;
  showBest?: boolean;
}
