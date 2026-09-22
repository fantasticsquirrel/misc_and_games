import React, { useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Board, type BoardCell } from '../../components/board-games/Board';
import { BoardGameLayout } from '../../components/board-games/BoardGameLayout';
import { BoardGameDialog } from '../../components/board-games/BoardGameDialog';
import { Button, Copy } from '../../components/ui';
import type { GameProps } from '../types';
import { createCheckers, legalCheckersMoves, moveCheckers, undoCheckers, type CheckersPiece, type CheckersState } from './engine';

type Session = {position:CheckersState;selected:number|null;flipped:boolean;dialog:'help'|'new'|null};
const coordinate = (index:number) => `${'abcdefgh'[index%8]}${8-Math.floor(index/8)}`;

function Piece({piece,size}: {piece:CheckersPiece;size:number}) {
  return <View style={{width:size*0.73,height:size*0.73,borderRadius:size,borderWidth:2,borderColor:'#fff9e9',backgroundColor:piece.color==='black'?'#203436':'#b33c32',alignItems:'center',justifyContent:'center'}}>
    <View style={{width:'76%',height:'76%',borderRadius:size,borderWidth:piece.king?3:1,borderColor:piece.color==='black'?'#a7bab4':'#ffd1b7',alignItems:'center',justifyContent:'center'}}>
      {piece.king && <Text allowFontScaling={false} style={{fontSize:size*0.34,lineHeight:size*0.46,fontWeight:'900',color:'#fff9e9'}}>K</Text>}
    </View>
  </View>;
}

export default function CheckersScreen(_props:GameProps) {
  const [session,setSession]=useState<Session>(()=>({position:createCheckers(),selected:null,flipped:false,dialog:null}));
  const current=useRef(session);
  const update=(next:Session)=>{current.current=next;setSession(next);};
  const legal=useMemo(()=>legalCheckersMoves(session.position),[session.position]);
  const side=session.position.turn==='black'?'Black':'Red';
  const status=session.position.status==='playing'
    ? `${side} to move${session.position.forcedFrom!==null?' · Continue jumping':legal.some(m=>m.capture!==null)?' · Capture required':''}`
    : ({'black-wins':'Black wins','red-wins':'Red wins','draw-repetition':'Draw · Threefold repetition','draw-no-progress':'Draw · No progress for 40 moves each'} as const)[session.position.status];
  const close=()=>update({...current.current,dialog:null});
  const press=(id:string)=>{
    const s=current.current;
    if(s.dialog || s.position.status!=='playing') return;
    const index=(8-Number(id[1]))*8+'abcdefgh'.indexOf(id[0]!);
    const moves=legalCheckersMoves(s.position);
    const from=s.position.forcedFrom ?? s.selected;
    if(from!==null && moves.some(m=>m.from===from && m.to===index)) {
      const next=moveCheckers(s.position,from,index);
      update({...s,position:next,selected:next.forcedFrom});
    } else {
      update({...s,selected:s.position.forcedFrom ?? (s.selected!==index && moves.some(m=>m.from===index)?index:null)});
    }
  };
  const board=(size:number)=>{
    const cells:BoardCell[]=session.position.board.map((piece,index)=>({
      id:coordinate(index),dark:(Math.floor(index/8)+index%8)%2===1,
      label:`${coordinate(index)}, ${piece?`${piece.color==='black'?'Black':'Red'} ${piece.king?'king':'man'}`:'empty'}`,
      selected:session.selected===index,legal:legal.some(m=>m.from===session.selected && m.to===index),
      disabled:session.position.status!=='playing' || !!session.dialog,
      content:piece?<Piece piece={piece} size={size/8}/>:null,
    }));
    return <Board gameId="checkers" size={size} cells={cells} flipped={session.flipped} onPress={press}/>;
  };
  return <>
    <BoardGameLayout title="Checkers" status={status} board={board} canUndo={session.position.history.length>0}
      onUndo={()=>{const s=current.current;const position=undoCheckers(s.position);update({...s,position,selected:position.forcedFrom,dialog:null});}}
      onFlip={()=>update({...current.current,flipped:!current.current.flipped})}
      onNew={()=>update({...current.current,dialog:'new'})} onHelp={()=>update({...current.current,dialog:'help'})}/>
    {session.dialog && <BoardGameDialog title={session.dialog==='help'?'How to play Checkers':'Start a new game?'} onClose={close}>
      {session.dialog==='help'?<>
        <Copy>American checkers (English draughts). Two players on the same device. Black starts at the bottom and moves first; Red moves toward the bottom.</Copy>
        <Copy>Select a piece, then a marked destination. Men step and jump diagonally forward only. Kings, marked K with a double ring, also move and jump backward, one square or adjacent jump at a time.</Copy>
        <Copy>A capture is mandatory whenever available. Choose any jump, then keep jumping with that piece until no capture remains. Crowning at the far row ends the turn immediately.</Copy>
        <Copy>Win by taking every opposing piece or blocking all their moves. Draws are automatic at the third repeated turn position, or after 40 moves each with no capture or man advance.</Copy>
        <Copy>Undo restores an entire turn, including an unfinished jump chain. Flip board only changes the view. Games last while this board is open; returning to the library or closing the app discards the position.</Copy>
      </>:<>
        <Copy>This replaces the current position. Other games and saved scores are unchanged.</Copy>
        <Button label="Cancel" secondary onPress={close}/>
        <Button label="Start new game" onPress={()=>update({position:createCheckers(),selected:null,flipped:current.current.flipped,dialog:null})}/>
      </>}
    </BoardGameDialog>}
  </>;
}

export function PreviewCheckers() {
  return <View accessible={false} importantForAccessibility="no-hide-descendants" aria-hidden style={{flex:1,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:12}}>
    <Piece piece={{color:'black',king:false}} size={70}/><Piece piece={{color:'red',king:true}} size={70}/>
  </View>;
}
