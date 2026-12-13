import React, { useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Board, type BoardCell } from '../../components/board-games/Board';
import { BoardGameLayout } from '../../components/board-games/BoardGameLayout';
import { BoardGameDialog } from '../../components/board-games/BoardGameDialog';
import { BoardMatchSetup, BoardPlayOptions, DEFAULT_MATCH, difficultyName } from '../../components/board-games/BoardMatchSetup';
import { Button, Copy } from '../../components/ui';
import type { GameProps } from '../types';
import { readSavedGame } from '../session';
import { useGameSession } from '../useGameSession';
import { chessSessionCodec } from './session';
import type { BoardMatchOptions } from '../board-ai/types';
import { useComputerTurn } from '../board-ai/useComputerTurn';
import { searchChess } from './ai';
import { analyzeChess, createChess, moveChess, type ChessMove, type ChessState } from './engine';
import { LocalNetworkScreen } from '../../multiplayer/LocalNetworkScreen';

const names = {p:'pawn',n:'knight',b:'bishop',r:'rook',q:'queen',k:'king'};
const glyphs = {w:{p:'♙',n:'♘',b:'♗',r:'♖',q:'♕',k:'♔'},b:{p:'♟',n:'♞',b:'♝',r:'♜',q:'♛',k:'♚'}};
const promotions = [{name:'Queen',type:'q'}, {name:'Rook',type:'r'}, {name:'Bishop',type:'b'}, {name:'Knight',type:'n'}] as const;
type Dialog = 'help' | 'new' | 'new-local' | {from:string;to:string} | null;
type Session = {position:ChessState;selected:string|null;flipped:boolean;dialog:Dialog;options:BoardMatchOptions;held:boolean};
const humanSide=(s:Session)=>s.options.humanFirst?'w':'b';

export default function ChessScreen({store,data,registerSession,multiplayer}:GameProps) {
  const [remote,setRemote]=useState(false);
  const [networkIntent,setNetworkIntent]=useState<'host'|'join'>('join');
  const [session,setSession]=useState<Session>(()=>{
    const saved=readSavedGame(data.sessions,chessSessionCodec);
    return {position:saved?saved.position:createChess(),
      options:saved?.options??{...DEFAULT_MATCH},flipped:saved?.flipped??false,
      selected:null,dialog:null,held:saved?.options.opponent==='computer'};
  });
  const [setupDraft,setSetupDraft]=useState(()=>({...session.options}));
  const current=useRef(session);
  const update=(next:Session)=>{
    const previous=current.current;
    current.current=next;setSession(next);
    if(next.position!==previous.position || next.options!==previous.options || next.flipped!==previous.flipped) checkpoint();
  };
  const analysis = useMemo(()=>analyzeChess(session.position),[session.position]);
  const computerMode=session.options.opponent==='computer';
  const computerTurn=computerMode && analysis.status==='playing' && analysis.turn!==humanSide(session);
  const computer=useComputerTurn<ChessMove>({enabled:computerMode,active:computerTurn && !session.dialog && !session.held,jobKey:session.position,
    create:()=>searchChess(session.position,session.options.level,Math.random,analysis.legalMoves),
    onResult:move=>{
      const s=current.current;
      if(s.held || s.position!==session.position || s.dialog || s.options.opponent!=='computer' || analyzeChess(s.position).turn===humanSide(s)) return;
      if(!move) throw new Error('No computer move available');
      const position=moveChess(s.position,move);
      if(position===s.position) throw new Error('Invalid computer move');
      change({...s,position,selected:null});
    },
  });
  const paused=session.held || computer.paused;
  const {checkpoint}=useGameSession({store,codec:chessSessionCodec,registerSession,intervalMs:0,
    handleBack:()=>{if(remote||!current.current.dialog)return false;back();return true;},
    getSnapshot:()=>{
      const s=current.current;
      return {position:s.position,options:s.options,flipped:s.flipped};
    },
    suspend:()=>{
      const s=current.current;
      // Hold the live ref before cancellation so reentrant results cannot commit.
      update({...s,held:s.options.opponent==='computer',selected:null,dialog:null});
      computer.cancel();
    },
  });
  const resume=()=>{
    update({...current.current,held:false});
    computer.resume();
  };
  // Ref updates and cancellation precede React renders, including batched taps.
  function change(next:Session) { computer.cancel(); update(next); }
  const side = analysis.turn==='w'?'White':'Black';
  const result = analysis.status==='playing' ? `${side} to move${analysis.inCheck?' · Check':''}`
    : analysis.status==='checkmate' ? `Checkmate · ${side==='White'?'Black':'White'} wins`
    : ({stalemate:'Draw · Stalemate','draw-material':'Draw · Insufficient material','draw-repetition':'Draw · Threefold repetition','draw-fifty':'Draw · Fifty-move rule'} as const)[analysis.status];
  const status=computerMode
    ? `${analysis.status==='playing' && paused?`${result} · Computer paused`:computerTurn?`Computer thinking · ${side}`:`${result} · vs Computer`} · ${session.options.level} ${difficultyName(session.options.level)}`
    : result;
  const close=()=>{if(current.current!==session)return;change({...session,dialog:null,selected:null});};
  const back=()=>{if(current.current!==session)return;if(session.dialog==='new-local')change({...session,dialog:'new'});else close();};
  const openNew=()=>{if(current.current!==session)return;const value=current.current;setSetupDraft({...value.options});change({...value,dialog:'new'});};
  const play = (move:ChessMove) => {
    const s=current.current;
    if(s.options.opponent==='computer' && (s.held || paused || analyzeChess(s.position).turn!==humanSide(s))) return;
    const position=moveChess(s.position,move);
    if(position===s.position) return;
    change({...s,position,selected:null,dialog:null});
  };
  const press = (id:string) => {
    const s=current.current;
    if(s.dialog || (s.options.opponent==='computer' && (s.held || paused))) return;
    const a=analyzeChess(s.position);
    if(a.status!=='playing' || (s.options.opponent==='computer' && a.turn!==humanSide(s))) return;
    const destinations=a.legalMoves.filter(m=>m.from===s.selected && m.to===id);
    if(destinations.length) {
      const move=destinations[0]!;
      if(move.promotion) change({...s,dialog:{from:move.from,to:move.to}});
      else play(move);
      return;
    }
    const piece=a.board.find(p=>p?.square===id);
    update({...s,selected:piece?.color===a.turn && s.selected!==id?id:null});
  };
  const lastMove=session.position.moves[session.position.moves.length-1];
  const fromSquares=lastMove?[lastMove.from]:[];
  const toSquares=lastMove?[lastMove.to]:[];
  // Castling moves two pieces; derive the rook endpoints from the accepted king move.
  if(lastMove && analysis.board.some(piece=>piece?.square===lastMove.to && piece.type==='k') &&
    Math.abs(lastMove.from.charCodeAt(0)-lastMove.to.charCodeAt(0))===2) {
    fromSquares.push(`${lastMove.to[0]==='g'?'h':'a'}${lastMove.to[1]}`);
    toSquares.push(`${lastMove.to[0]==='g'?'f':'d'}${lastMove.to[1]}`);
  }
  const winner=analysis.status==='checkmate'?`${analysis.turn==='w'?'Black':'White'} wins`:undefined;
  const board = (size:number) => {
    const cells:BoardCell[]=analysis.board.map((piece,index)=>{
      const id=`${'abcdefgh'[index%8]}${8-Math.floor(index/8)}`;
      return {id,dark:(Math.floor(index/8)+index%8)%2===1,
        label:`${id}, ${piece?`${piece.color==='w'?'White':'Black'} ${names[piece.type]}`:'empty'}`,
        selected:session.selected===id,legal:!session.dialog && !computerTurn && !(computerMode && paused) && analysis.legalMoves.some(m=>m.from===session.selected && m.to===id),
        lastMove:[...(fromSquares.includes(id)?['from' as const]:[]),...(toSquares.includes(id)?['to' as const]:[])],
        disabled:analysis.status!=='playing' || !!session.dialog || computerTurn || (computerMode && paused),
        content:piece?<Text allowFontScaling={false} style={{fontSize:size/8*0.76,lineHeight:size/8,color:'#18332d',fontFamily:'serif'}}>{glyphs[piece.color][piece.type]}︎</Text>:null};
    });
    return <Board gameId="chess" size={size} cells={cells} flipped={session.flipped} winner={winner} onPress={press}/>;
  };
  if(remote&&multiplayer)return <LocalNetworkScreen initialIntent={networkIntent} client={multiplayer} gameId="chess.casual.v1" closeLabel="Back to play options" onClose={fromMatch=>{setRemote(false);change({...current.current,dialog:fromMatch?null:'new'});}}/>;
  return <>
    <BoardGameLayout title="Chess" status={status} board={board}
      onResume={computerMode && paused?resume:undefined}
      onFlip={()=>update({...current.current,flipped:!current.current.flipped})}
      onNew={openNew} onHelp={()=>change({...current.current,dialog:'help'})}/>
    {session.dialog && <BoardGameDialog title={session.dialog==='help'?'How to play Chess':session.dialog==='new'?'New game':session.dialog==='new-local'?'Single device setup':'Promote pawn'} onClose={close} onBack={back}>
      {session.dialog==='help'?<>
        <Copy>Two players on the same device, or play an offline computer. New game lets you choose five difficulties and your side. White moves first. Select a piece, then a marked destination. Checkmate the other king to win.</Copy>
        <Copy>Castling and en passant follow standard chess rules. At the far rank, choose Queen, Rook, Bishop or Knight.</Copy>
        <Copy>Stalemate and insufficient material draw. For casual play, threefold repetition and the fifty-move rule end the game automatically, without a tournament claim.</Copy>
        <Copy>Moves cannot be undone in either mode. Flip board changes the view only. Backgrounding pauses the computer until Resume computer. The position and options are saved when returning to the library or closing the app. Restored computer games wait for Resume computer.</Copy>
      </>:session.dialog==='new'?<BoardPlayOptions onCancel={close}
        onSingleDevice={()=>{if(current.current===session)change({...session,dialog:'new-local'});}}
        onLocalNetwork={multiplayer?intent=>{if(current.current!==session)return;computer.cancel();update({...session,held:computerMode,selected:null,dialog:'new'});setNetworkIntent(intent);setRemote(true);}:undefined}/>
      :session.dialog==='new-local'?<BoardMatchSetup options={setupDraft} onChange={setSetupDraft} onBack={back} sides={['White','Black']} onCancel={close}
        onStart={options=>{
        if(current.current!==session||session.dialog!=='new-local') return;
        change({position:createChess(),selected:null,flipped:options.opponent==='computer'?!options.humanFirst:current.current.flipped,dialog:null,options,held:false});
      }}/>:<>
        <Copy>Choose the piece your pawn becomes.</Copy>
        {promotions.map(p=><Button key={p.type} label={p.name} onPress={()=>{
          const d=current.current.dialog;
          if(d && typeof d==='object') play({...d,promotion:p.type});
        }}/>) }
        <Button label="Cancel" secondary onPress={close}/>
      </>}
    </BoardGameDialog>}
  </>;
}

export function PreviewChess() {
  return <View accessible={false} importantForAccessibility="no-hide-descendants" aria-hidden style={{flexDirection:'row',alignItems:'center',justifyContent:'center',flex:1}}>
    {['♜','♞','♔','♙'].map((piece,index)=><View key={index} style={{width:48,height:54,alignItems:'center',justifyContent:'center',backgroundColor:index%2?'#7d9b91':'#e9eedf'}}>
      <Text allowFontScaling={false} style={{fontSize:40,lineHeight:50,color:'#18332d',fontFamily:'serif'}}>{piece}︎</Text>
    </View>)}
  </View>;
}
