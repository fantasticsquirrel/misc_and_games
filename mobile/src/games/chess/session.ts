import { Chess } from 'chess.js';
import type { GameSessionCodec } from '../session';
import { decodeMatchOptions,isRecord } from '../board-ai/session';
import type { BoardMatchOptions } from '../board-ai/types';
import type { ChessMove,ChessState } from './engine';

export interface ChessSavedGame { position:ChessState; options:BoardMatchOptions; flipped:boolean }
const square=(s:unknown):s is string=>typeof s==='string'&&/^[a-h][1-8]$/.test(s);
export const chessSessionCodec:GameSessionCodec<ChessSavedGame>={
  id:'chess',version:1,
  decode(value) {
    if(!isRecord(value)||typeof value.flipped!=='boolean'||!isRecord(value.position))return null;
    const options=decodeMatchOptions(value.options),raw=value.position;
    if(!options||typeof raw.initialFen!=='string'||raw.initialFen.length>256
      ||!Array.isArray(raw.moves)||raw.moves.length>20000)return null;
    try {
      const board=new Chess(raw.initialFen),moves:ChessMove[]=[];
      for(const m of raw.moves) {
        if(!isRecord(m)||!square(m.from)||!square(m.to)
          ||(m.promotion!==undefined&&!['q','r','b','n'].includes(String(m.promotion)))||board.isGameOver())return null;
        const move:ChessMove={from:m.from,to:m.to,...(m.promotion?{promotion:m.promotion as ChessMove['promotion']}:{})};
        const applied=board.move(move);
        if(applied.promotion!==move.promotion)return null;
        moves.push(move);
      }
      return {position:{initialFen:raw.initialFen,moves},options,flipped:value.flipped};
    } catch { return null; }
  },
};
