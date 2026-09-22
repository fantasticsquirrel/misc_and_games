import type React from 'react';
import type { SessionRegistrar } from './session';
import type { Data, GameStore } from '../storage/store';
export interface GameProps {
  store: GameStore;
  data: Data;
  onExit?: () => void;
  registerSession?: SessionRegistrar;
  systemBackSignal?: number;
}
export interface GameModule {
  id: string;
  title: string;
  accent: string;
  Screen: React.ComponentType<GameProps>;
  Preview: React.ComponentType;
  immersive?: boolean;
  description?: string;
  showBest?: boolean;
}
