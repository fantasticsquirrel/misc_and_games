import type { GameSessionCodec } from '../session';
import type { BoardMatchOptions } from '../board-ai/types';
import { decodeMatchOptions,isRecord } from '../board-ai/session';
import { legalCheckersMoves,moveCheckers,type CheckersSnapshot,type CheckersState } from './engine';

type PackedSnapshot=Omit<CheckersSnapshot,'board'|'positionCounts'>&{board:string};
/** Counts are cumulative: storing each historical map duplicates quadratic data. */
export interface CheckersSavedGame {
  position:PackedSnapshot;
  history:PackedSnapshot[];
  initialCounts:Record<string,number>;
  options:BoardMatchOptions;
  flipped:boolean;
}
const integer=(v:unknown,max=20000):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=max;
const boardKey=(board:string,turn:string)=>`${board}:${turn}`;
function pack(snapshot:CheckersSnapshot):PackedSnapshot {
  const {board,positionCounts,...rest}=snapshot;
  return {...rest,board:board.map(p=>p?(p.king?p.color[0]!.toUpperCase():p.color[0]):'.').join('')};
}
function unpack(value:unknown):Omit<CheckersSnapshot,'positionCounts'>|null {
  if(!isRecord(value)||typeof value.board!=='string'||!/^[.brBR]{64}$/.test(value.board)
    ||(value.turn!=='black'&&value.turn!=='red')||!integer(value.completedTurns)
    ||!integer(value.noProgressTurns,80)||value.noProgressTurns>value.completedTurns
    ||!(value.forcedFrom===null||integer(value.forcedFrom,63))
    ||!['playing','black-wins','red-wins','draw-repetition','draw-no-progress'].includes(String(value.status)))return null;
  const board:CheckersSnapshot['board']=[];
  let black=0,red=0;
  for(let i=0;i<64;i++) {
    const char=value.board[i]!;
    if(char==='.') {board.push(null);continue;}
    if((Math.floor(i/8)+i%8)%2===0)return null;
    const color=char.toLowerCase()==='b'?'black':'red',king=char===char.toUpperCase();
    if(!king&&Math.floor(i/8)===(color==='black'?0:7))return null;
    if(color==='black')black++;else red++;
    board.push({color,king});
  }
  if(black>12||red>12||black+red===0||!Array.isArray(value.lastTurn)||value.lastTurn.length>12)return null;
  const lastTurn:CheckersSnapshot['lastTurn']=[];
  const captured=new Set<number>();
  for(const hop of value.lastTurn) {
    if(!isRecord(hop)||!integer(hop.from,63)||!integer(hop.to,63)
      ||!(hop.capture===null||integer(hop.capture,63)))return null;
    const distance=hop.capture===null?1:2;
    if(Math.abs(Math.floor(hop.to/8)-Math.floor(hop.from/8))!==distance||Math.abs(hop.to%8-hop.from%8)!==distance
      ||(Math.floor(hop.from/8)+hop.from%8)%2!==1)return null;
    if(hop.capture!==null&&(hop.capture!==(hop.from+hop.to)/2||captured.has(hop.capture)))return null;
    if(lastTurn.length&&(lastTurn.at(-1)!.to!==hop.from||hop.capture===null||lastTurn[0]!.capture===null))return null;
    if(hop.capture!==null)captured.add(hop.capture);
    lastTurn.push({from:hop.from,to:hop.to,capture:hop.capture as number|null});
  }
  if(value.forcedFrom!==null&&(!lastTurn.length||lastTurn.at(-1)!.to!==value.forcedFrom||lastTurn[0]!.capture===null))return null;
  return {board,turn:value.turn,forcedFrom:value.forcedFrom as number|null,lastTurn,
    status:value.status as CheckersSnapshot['status'],completedTurns:value.completedTurns,noProgressTurns:value.noProgressTurns};
}
function parseCounts(value:unknown):Record<string,number>|null {
  if(!isRecord(value))return null;
  const keys=Object.keys(value);if(!keys.length||keys.length>20001)return null;
  const result:Record<string,number>={};
  for(const key of keys) {
    if(!/^[.brBR]{64}:(black|red)$/.test(key)||!integer(value[key],3)||value[key]===0)return null;
    result[key]=value[key] as number;
  }
  return result;
}
function matchesSnapshot(state:CheckersState,packed:PackedSnapshot):boolean {
  // Compare every durable rule/feedback field; counts are derived only by the engine.
  const {history,...snapshot}=state;
  return pack(snapshot).board===packed.board&&state.turn===packed.turn
    &&state.completedTurns===packed.completedTurns&&state.noProgressTurns===packed.noProgressTurns
    &&state.forcedFrom===packed.forcedFrom&&state.status===packed.status
    &&state.lastTurn.length===packed.lastTurn.length
    &&state.lastTurn.every((hop,i)=>{
      const recorded=packed.lastTurn[i]!;
      return hop.from===recorded.from&&hop.to===recorded.to&&hop.capture===recorded.capture;
    });
}
function restore(saved:CheckersSavedGame):CheckersState|null {
  // Custom initial boards are supported, but a save must contain the entire history.
  const packedRoot=saved.history[0]??saved.position,root=unpack(packedRoot);
  if(!root||root.completedTurns!==0||root.noProgressTurns!==0
    ||root.forcedFrom!==null||root.lastTurn.length!==0)return null;
  const counts={...saved.initialCounts},rootKey=boardKey(packedRoot.board,root.turn);
  if(Object.keys(counts).length!==1||counts[rootKey]!==1)return null;
  let state:CheckersState={...root,positionCounts:counts,history:[]};
  const rootStatus=legalCheckersMoves({...state,status:'playing'}).length?'playing'
    :root.turn==='black'?'red-wins':'black-wins';
  if(root.status!==rootStatus)return null;

  for(const packed of [...saved.history.slice(1),...(saved.history.length?[saved.position]:[])]) {
    if(state.status!=='playing'||state.forcedFrom!==null)return null;
    const target=unpack(packed);
    if(!target||!target.lastTurn.length)return null;
    for(let i=0;i<target.lastTurn.length;i++) {
      // A path is exactly one turn, not multiple legal moves stitched together.
      if(i>0&&state.forcedFrom===null)return null;
      const hop=target.lastTurn[i]!,next=moveCheckers(state,hop.from,hop.to);
      if(next===state)return null;
      state=next;
    }
    if(!matchesSnapshot(state,packed))return null;
    // The engine shares immutable pieces across turns. Restore independent snapshots,
    // as before, only after their complete rule state has matched the replay.
    state={...target,positionCounts:{...state.positionCounts},history:state.history};
  }
  return state;
}
export function encodeCheckersSession(state:CheckersState,options:BoardMatchOptions,flipped:boolean):CheckersSavedGame {
  const {history,...position}=state;
  return {position:pack(position),history:history.map(pack),initialCounts:{...(history[0]?.positionCounts??position.positionCounts)},options:{...options},flipped};
}
/** Only accepts codec-validated values (the store and readSavedGame enforce that boundary). */
export function restoreCheckersPosition(saved:CheckersSavedGame):CheckersState {
  const state=restore(saved);
  if(!state)throw Error('Invalid saved Checkers game');
  return state;
}
export const checkersSessionCodec:GameSessionCodec<CheckersSavedGame>={
  id:'checkers',version:1,
  decode(value) {
    if(!isRecord(value)||typeof value.flipped!=='boolean'||!Array.isArray(value.history)||value.history.length>20000)return null;
    const options=decodeMatchOptions(value.options),initialCounts=parseCounts(value.initialCounts),position=unpack(value.position);
    if(!options||!initialCounts||!position)return null;
    const history:PackedSnapshot[]=[];
    for(const raw of value.history) {const snapshot=unpack(raw);if(!snapshot)return null;history.push(pack({...snapshot,positionCounts:{}}));}
    const saved={position:pack({...position,positionCounts:{}}),history,initialCounts,options,flipped:value.flipped};
    return restore(saved)?saved:null;
  },
};
