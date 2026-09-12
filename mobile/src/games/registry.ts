import Game2048, { Preview2048 } from './2048/Screen';
import SnakeScreen, { PreviewSnake } from './snake/Screen';
import type { GameModule } from './types';

export const gameModules: readonly GameModule[] = [
  { id: '2048', title: '2048', category: 'THINK & CONNECT', description: 'Little numbers. Big possibilities.', accent: '#f6e3cb', Screen: Game2048, Preview: Preview2048 },
  { id: 'snake', title: 'Snake', category: 'MOVE & GROW', description: 'An apple a turn. A longer little friend.', accent: '#dfecdc', Screen: SnakeScreen, Preview: PreviewSnake },
];
