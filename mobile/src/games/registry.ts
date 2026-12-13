import { library2048 } from './2048/library';
import { modeRecords } from './libraryResume';
import { captureUsesOverlayLayout } from './capture-globe/landscape';
import { isSnakeDifficultyScoreKey } from './snake/modes';
import { isKaleidriftScoreKey } from './kaleidrift/engine';
import { isBreakoutScoreKey } from './breakout/engine';
import Game2048, { Preview2048 } from './2048/Screen';
import SnakeScreen, { PreviewSnake } from './snake/Screen';
import BreakoutScreen, { PreviewBreakout } from './breakout/Screen';
import PolygonPanicScreen, { PreviewPolygonPanic } from './kaleidrift/Screen';
import ChessScreen, { PreviewChess } from './chess/Screen';
import CheckersScreen, { PreviewCheckers } from './checkers/Screen';
import CaptureGlobeScreen from './capture-globe/Screen';
import { PreviewCaptureGlobe } from './capture-globe/PreviewCaptureGlobe';
import type { GameModule } from './types';
import { codec2048 } from './2048/session';
import { snakeSessionCodec } from './snake/session';
import { breakoutSessionCodec } from './breakout/session';
import { kaleidriftSessionCodec } from './kaleidrift/session';
import { chessSessionCodec } from './chess/session';
import { checkersSessionCodec } from './checkers/session';
import { captureGlobeSessionCodec } from './capture-globe/session';
import BattleshipScreen, { PreviewBattleship } from './battleship/Screen';
import { battleshipSessionCodec } from './battleship/session';

const polygonRecords = modeRecords(kaleidriftSessionCodec, isKaleidriftScoreKey);

export const gameModules: readonly GameModule[] = [
  { id: '2048', session: codec2048, library: library2048, title: '2048', accent: '#f6e3cb', Screen: Game2048, Preview: Preview2048 },
  { id: 'snake', session: snakeSessionCodec, library: modeRecords(snakeSessionCodec,isSnakeDifficultyScoreKey), title: 'Snake', accent: '#dfecdc', Screen: SnakeScreen, Preview: PreviewSnake },
  { id: 'breakout', session: breakoutSessionCodec, library: modeRecords(breakoutSessionCodec,isBreakoutScoreKey), title: 'Breakout', accent: '#dce9f1', Screen: BreakoutScreen, Preview: PreviewBreakout },
  { id: 'kaleidrift', session: kaleidriftSessionCodec, layout: ()=>'immersive', title: 'Polygon Panic', accent: '#102342', Screen: PolygonPanicScreen, Preview: PreviewPolygonPanic,
    library: data => ({
      ...polygonRecords(data),
      // Armory purchases can change the bank without changing the saved Arcade world.
      matchesDurable: durable => durable.kaleidriftCampaign === data.kaleidriftCampaign,
    }),
  },
  { id: 'chess', session: chessSessionCodec, title: 'Chess', accent: '#e9eedf', description: 'Computer · 5 levels · 2 players', showBest: false, Screen: ChessScreen, Preview: PreviewChess },
  { id: 'checkers', session: checkersSessionCodec, title: 'Checkers', accent: '#f4ded1', description: 'Computer · 5 levels · 2 players', showBest: false, Screen: CheckersScreen, Preview: PreviewCheckers },
  { id: 'capture-globe', session: captureGlobeSessionCodec, layout: (w,h)=>captureUsesOverlayLayout(w,h) ? 'overlay' : 'standard', title: 'Capture the Globe', accent: '#e8dfc7', description: '2–8 players · Earth + Shattered · 5 AI levels', showBest: false, Screen: CaptureGlobeScreen, Preview: PreviewCaptureGlobe },
  { id: 'battleship', session: battleshipSessionCodec, layout: ()=>'titled', ownsRecovery: true, title: 'Battleship', accent: '#dbe8e8', description: 'Classic + Quick Fleet · computer or 2 players', showBest: false, Screen: BattleshipScreen, Preview: PreviewBattleship },
];
