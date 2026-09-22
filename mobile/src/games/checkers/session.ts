import type { GameSessionCodec } from '../session';
import type { BoardMatchOptions } from '../board-ai/types';
import { decodeMatchOptions,isRecord } from '../board-ai/session';
import { legalCheckersMoves,type CheckersSnapshot,type CheckersState } from './engine';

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
function restore(saved:CheckersSavedGame):CheckersState|null {
  let counts={...saved.initialCounts};
  const history:CheckersSnapshot[]=[];
  const increment=(snapshot:PackedSnapshot)=>{
    const key=boardKey(snapshot.board,snapshot.turn);
    counts={...counts,[key]:(counts[key]??0)+1};
  };
  for(const packed of saved.history) {
    const previous=history[history.length-1];
    const snapshot=unpack(packed);
    if(!snapshot||snapshot.forcedFrom!==null||snapshot.status!=='playing'
      ||(previous&&snapshot.completedTurns!==previous.completedTurns+1))return null;
    if(previous)increment(packed);
    if(Object.values(counts).some(n=>n>3)||Object.values(counts).reduce((a,b)=>a+b,0)!==snapshot.completedTurns+1)return null;
    if((counts[boardKey(packed.board,packed.turn)]??0)<1)return null;
    history.push({...snapshot,positionCounts:counts});
  }
  const current=unpack(saved.position),last=history[history.length-1];
  if(!current)return null;
  if(last) {
    if(current.completedTurns!==last.completedTurns+(current.forcedFrom===null?1:0))return null;
    if(current.forcedFrom===null)increment(saved.position);
    else if(current.turn!==last.turn||current.noProgressTurns!==last.noProgressTurns)return null;
  } else if(current.forcedFrom!==null)return null;
  if(Object.values(counts).some(n=>n>3)||Object.values(counts).reduce((a,b)=>a+b,0)!==current.completedTurns+1)return null;
  const position:CheckersState={...current,history,positionCounts:counts};
  const legal=legalCheckersMoves({...position,status:'playing'});
  if(current.forcedFrom!==null) {
    if(current.status!=='playing'||current.board[current.forcedFrom]?.color!==current.turn||!legal.length||legal.some(m=>m.capture===null))return null;
  } else {
    const key=boardKey(saved.position.board,current.turn);
    if((counts[key]??0)<1)return null;
    const expected=!legal.length?(current.turn==='black'?'red-wins':'black-wins')
      :(counts[key]??0)>=3?'draw-repetition':current.noProgressTurns>=80?'draw-no-progress':'playing';
    if(current.status!==expected)return null;
  }
  return position;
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
