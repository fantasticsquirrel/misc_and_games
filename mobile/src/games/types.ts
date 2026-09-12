import type React from 'react';
import type { Data, GameStore } from '../storage/store';
export interface GameProps { store: GameStore; data: Data }
export interface GameModule {
  id: string;
  title: string;
  description: string;
  category: string;
  accent: string;
  Screen: React.ComponentType<GameProps>;
  Preview: React.ComponentType;
}
