import Game2048, { Preview2048 } from './2048/Screen';
import SnakeScreen, { PreviewSnake } from './snake/Screen';
import BreakoutScreen, { PreviewBreakout } from './breakout/Screen';
import PolygonPanicScreen, { PreviewPolygonPanic } from './kaleidrift/Screen';
import ChessScreen, { PreviewChess } from './chess/Screen';
import CheckersScreen, { PreviewCheckers } from './checkers/Screen';
import type { GameModule } from './types';

export const gameModules: readonly GameModule[] = [
  { id: '2048', title: '2048', accent: '#f6e3cb', Screen: Game2048, Preview: Preview2048 },
  { id: 'snake', title: 'Snake', accent: '#dfecdc', Screen: SnakeScreen, Preview: PreviewSnake },
  { id: 'breakout', title: 'Breakout', accent: '#dce9f1', Screen: BreakoutScreen, Preview: PreviewBreakout },
  { id: 'kaleidrift', title: 'Polygon Panic', accent: '#102342', immersive: true, Screen: PolygonPanicScreen, Preview: PreviewPolygonPanic },
  { id: 'chess', title: 'Chess', accent: '#e9eedf', description: 'Computer · 5 levels · 2 players', showBest: false, Screen: ChessScreen, Preview: PreviewChess },
  { id: 'checkers', title: 'Checkers', accent: '#f4ded1', description: 'Computer · 5 levels · 2 players', showBest: false, Screen: CheckersScreen, Preview: PreviewCheckers },
];
