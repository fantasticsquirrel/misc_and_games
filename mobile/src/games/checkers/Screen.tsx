import React, { useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Board, type BoardCell } from '../../components/board-games/Board';
import { BoardGameLayout } from '../../components/board-games/BoardGameLayout';
import { BoardGameDialog } from '../../components/board-games/BoardGameDialog';
import { BoardMatchSetup, BoardPlayOptions, DEFAULT_MATCH, difficultyName } from '../../components/board-games/BoardMatchSetup';
import { Copy } from '../../components/ui';
import type { GameProps } from '../types';
import { readSavedGame } from '../session';
import { useGameSession } from '../useGameSession';
import { checkersSessionCodec, encodeCheckersSession, restoreCheckersPosition } from './session';
import type { BoardMatchOptions } from '../board-ai/types';
import { useComputerTurn } from '../board-ai/useComputerTurn';
import { searchCheckers } from './ai';
import { createCheckers, legalCheckersMoves, moveCheckers, type CheckersMove, type CheckersPiece, type CheckersState } from './engine';
import { LocalNetworkScreen } from '../../multiplayer/LocalNetworkScreen';

type Session = {position:CheckersState;selected:number|null;flipped:boolean;dialog:'help'|'new'|'new-local'|null;options:BoardMatchOptions;held:boolean};
const coordinate = (index:number) => `${'abcdefgh'[index%8]}${8-Math.floor(index/8)}`;
const humanSide=(s:Session)=>s.options.humanFirst?'black':'red';

function Piece({piece,size}: {piece:CheckersPiece;size:number}) {
  return <View style={{width:size*0.73,height:size*0.73,borderRadius:size,borderWidth:2,borderColor:'#fff9e9',backgroundColor:piece.color==='black'?'#203436':'#b33c32',alignItems:'center',justifyContent:'center'}}>
    <View style={{width:'76%',height:'76%',borderRadius:size,borderWidth:piece.king?3:1,borderColor:piece.color==='black'?'#a7bab4':'#ffd1b7',alignItems:'center',justifyContent:'center'}}>
      {piece.king && <Text allowFontScaling={false} style={{fontSize:size*0.34,lineHeight:size*0.46,fontWeight:'900',color:'#fff9e9'}}>K</Text>}
    </View>
  </View>;
}

export default function CheckersScreen({store,data,registerSession,multiplayer}:GameProps) {
  const [remote,setRemote]=useState(false);
  const [networkIntent,setNetworkIntent]=useState<'host'|'join'>('join');
  const [session,setSession]=useState<Session>(()=>{
    const saved=readSavedGame(data.sessions,checkersSessionCodec);
    return {position:saved?restoreCheckersPosition(saved):createCheckers(),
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
  const legal=useMemo(()=>legalCheckersMoves(session.position),[session.position]);
  const computerMode=session.options.opponent==='computer';
  const computerTurn=computerMode && session.position.status==='playing' && session.position.turn!==humanSide(session);
  const computer=useComputerTurn<CheckersMove[]>({enabled:computerMode,active:computerTurn && !session.dialog && !session.held,jobKey:session.position,
    create:()=>searchCheckers(session.position,session.options.level),
    onResult:moves=>{
      const s=current.current;
      if(s.held || s.position!==session.position || s.dialog || s.options.opponent!=='computer' || s.position.turn===humanSide(s)) return;
      if(!moves?.length) throw new Error('No computer turn available');
      let position=s.position;
      for(const move of moves) {
        if(position.turn!==s.position.turn) throw new Error('Computer crossed a turn boundary');
        const next=moveCheckers(position,move.from,move.to);
        if(next===position) throw new Error('Invalid computer move');
        position=next;
      }
      if(position.forcedFrom!==null || position.turn===s.position.turn) throw new Error('Incomplete computer jump chain');
      change({...s,position,selected:null});
    },
  });
  const paused=session.held || computer.paused;
  const {checkpoint}=useGameSession({store,codec:checkersSessionCodec,registerSession,intervalMs:0,
    handleBack:()=>{if(remote||!current.current.dialog)return false;back();return true;},
    getSnapshot:()=>{
      const s=current.current;
      return encodeCheckersSession(s.position,s.options,s.flipped);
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
  function change(next:Session) { computer.cancel();update(next); }
  const humanInput=session.position.status==='playing' && !session.dialog && !computerTurn && !(computerMode && paused);
  const required=humanInput?legal.filter(move=>move.capture!==null):[];
  const lastTurn=session.position.lastTurn;
  const winner=session.position.status==='black-wins'?'Black wins':session.position.status==='red-wins'?'Red wins':undefined;
  const side=session.position.turn==='black'?'Black':'Red';
  const result=session.position.status==='playing'
    ? `${side} to move${!humanInput?'':session.position.forcedFrom!==null?' · Continue jumping':required.length?' · Capture required':''}`
    : ({'black-wins':'Black wins','red-wins':'Red wins','draw-repetition':'Draw · Threefold repetition','draw-no-progress':'Draw · No progress for 40 moves each'} as const)[session.position.status];
  const status=computerMode
    ? `${session.position.status==='playing' && paused?`${result} · Computer paused`:computerTurn?`Computer thinking · ${side}`:`${result} · vs Computer`} · ${session.options.level} ${difficultyName(session.options.level)}`
    : result;
  const close=()=>{if(current.current!==session)return;change({...session,dialog:null,selected:null});};
  const back=()=>{if(current.current!==session)return;if(session.dialog==='new-local')change({...session,dialog:'new'});else close();};
  const openNew=()=>{if(current.current!==session)return;const value=current.current;setSetupDraft({...value.options});change({...value,dialog:'new'});};
  const press=(id:string)=>{
    const s=current.current;
    if(s.dialog || s.position.status!=='playing' || (s.options.opponent==='computer' && (s.held || paused || s.position.turn!==humanSide(s)))) return;
    const index=(8-Number(id[1]))*8+'abcdefgh'.indexOf(id[0]!);
    const moves=legalCheckersMoves(s.position);
    const from=s.position.forcedFrom ?? s.selected;
    if(from!==null && moves.some(m=>m.from===from && m.to===index)) {
      const next=moveCheckers(s.position,from,index);
      change({...s,position:next,selected:next.forcedFrom});
    } else update({...s,selected:s.position.forcedFrom ?? (s.selected!==index && moves.some(m=>m.from===index)?index:null)});
  };
  const board=(size:number)=>{
    const cells:BoardCell[]=session.position.board.map((piece,index)=>({
      id:coordinate(index),dark:(Math.floor(index/8)+index%8)%2===1,
      label:`${coordinate(index)}, ${piece?`${piece.color==='black'?'Black':'Red'} ${piece.king?'king':'man'}`:'empty'}`,
      selected:(session.position.forcedFrom ?? session.selected)===index,legal:humanInput && legal.some(m=>m.from===(session.position.forcedFrom ?? session.selected) && m.to===index),
      lastMove:[...(lastTurn[0]?.from===index?['from' as const]:[]),
        ...(lastTurn[lastTurn.length-1]?.to===index?['to' as const]:[]),
        ...(lastTurn.slice(0,-1).some(move=>move.to===index)?['path' as const]:[])],
      forcedOrigin:required.some(move=>move.from===index),forcedDestination:required.some(move=>move.to===index),
      disabled:session.position.status!=='playing' || !!session.dialog || computerTurn || (computerMode && paused),
      content:piece?<Piece piece={piece} size={size/8}/>:null,
    }));
    return <Board gameId="checkers" size={size} cells={cells} flipped={session.flipped} winner={winner} onPress={press}/>;
  };
  if(remote&&multiplayer)return <LocalNetworkScreen initialIntent={networkIntent} client={multiplayer} gameId="checkers.american.v1" closeLabel="Back to play options" onClose={fromMatch=>{setRemote(false);change({...current.current,dialog:fromMatch?null:'new'});}}/>;
  return <>
    <BoardGameLayout title="Checkers" status={status} board={board}
      onResume={computerMode && paused?resume:undefined}
      onFlip={()=>update({...current.current,flipped:!current.current.flipped})}
      onNew={openNew} onHelp={()=>change({...current.current,dialog:'help'})}/>
    {session.dialog && <BoardGameDialog title={session.dialog==='help'?'How to play Checkers':session.dialog==='new'?'New game':'Single device setup'} onClose={close} onBack={back}>
      {session.dialog==='help'?<>
        <Copy>American checkers (English draughts). Two players on the same device, or an offline computer with five difficulties. New game lets you choose the opponent and your side. Black moves first. Men move toward the opposing home row; Flip board changes only the view.</Copy>
        <Copy>Select a piece, then a marked destination. Men step and jump diagonally forward only. Kings, marked K with a double ring, also move and jump backward, one square or adjacent jump at a time.</Copy>
        <Copy>A capture is mandatory whenever available. Choose any jump, then keep jumping with that piece until no capture remains. Crowning at the far row ends the turn immediately.</Copy>
        <Copy>Win by taking every opposing piece or blocking all their moves. Draws are automatic at the third repeated turn position, or after 40 moves each with no capture or man advance.</Copy>
        <Copy>Moves cannot be undone in either mode, including unfinished jumps. Flip board changes only the view. Backgrounding pauses the computer until Resume computer. The position, unfinished jumps and options are saved when returning to the library or closing the app. Restored computer games wait for Resume computer.</Copy>
      </>:session.dialog==='new'?<BoardPlayOptions onCancel={close}
        onSingleDevice={()=>{if(current.current===session)change({...session,dialog:'new-local'});}}
        onLocalNetwork={multiplayer?intent=>{if(current.current!==session)return;computer.cancel();update({...session,held:computerMode,selected:null,dialog:'new'});setNetworkIntent(intent);setRemote(true);}:undefined}/>
      :<BoardMatchSetup options={setupDraft} onChange={setSetupDraft} onBack={back} sides={['Black','Red']} onCancel={close}
        onStart={options=>{
        if(current.current!==session||session.dialog!=='new-local') return;
        change({position:createCheckers(),selected:null,flipped:options.opponent==='computer'?!options.humanFirst:current.current.flipped,dialog:null,options,held:false});
      }}/>}
    </BoardGameDialog>}
  </>;
}

export function PreviewCheckers() {
  return <View accessible={false} importantForAccessibility="no-hide-descendants" aria-hidden style={{flex:1,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:12}}>
    <Piece piece={{color:'black',king:false}} size={70}/><Piece piece={{color:'red',king:true}} size={70}/>
  </View>;
}
