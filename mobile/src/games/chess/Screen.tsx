import React, { useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Board, type BoardCell } from '../../components/board-games/Board';
import { BoardGameLayout } from '../../components/board-games/BoardGameLayout';
import { BoardGameDialog } from '../../components/board-games/BoardGameDialog';
import { Button, Copy } from '../../components/ui';
import type { GameProps } from '../types';
import { analyzeChess, createChess, moveChess, undoChess, type ChessMove, type ChessState } from './engine';

const names = {p:'pawn',n:'knight',b:'bishop',r:'rook',q:'queen',k:'king'};
const glyphs = {w:{p:'♙',n:'♘',b:'♗',r:'♖',q:'♕',k:'♔'},b:{p:'♟',n:'♞',b:'♝',r:'♜',q:'♛',k:'♚'}};
const promotions = [{name:'Queen',type:'q'}, {name:'Rook',type:'r'}, {name:'Bishop',type:'b'}, {name:'Knight',type:'n'}] as const;
type Dialog = 'help' | 'new' | {from:string;to:string} | null;
type Session = {position:ChessState;selected:string|null;flipped:boolean;dialog:Dialog};

export default function ChessScreen(_props: GameProps) {
  const [session,setSession] = useState<Session>(()=>({position:createChess(),selected:null,flipped:false,dialog:null}));
  // Accepted taps update synchronously, even when React batches several events.
  const current = useRef(session);
  const update = (next:Session) => { current.current=next; setSession(next); };
  const analysis = useMemo(()=>analyzeChess(session.position),[session.position]);
  const side = analysis.turn==='w'?'White':'Black';
  const status = analysis.status==='playing' ? `${side} to move${analysis.inCheck?' · Check':''}`
    : analysis.status==='checkmate' ? `Checkmate · ${side==='White'?'Black':'White'} wins`
    : ({stalemate:'Draw · Stalemate','draw-material':'Draw · Insufficient material','draw-repetition':'Draw · Threefold repetition','draw-fifty':'Draw · Fifty-move rule'} as const)[analysis.status];

  const close = () => update({...current.current,dialog:null,selected:null});
  const play = (move:ChessMove) => {
    const s=current.current;
    update({...s,position:moveChess(s.position,move),selected:null,dialog:null});
  };
  const press = (id:string) => {
    const s=current.current;
    if(s.dialog) return;
    const a=analyzeChess(s.position);
    if(a.status!=='playing') return;
    const destinations=a.legalMoves.filter(m=>m.from===s.selected && m.to===id);
    if(destinations.length) {
      const move=destinations[0]!;
      if(move.promotion) update({...s,dialog:{from:move.from,to:move.to}});
      else play(move);
      return;
    }
    const piece=a.board.find(p=>p?.square===id);
    update({...s,selected:piece?.color===a.turn && s.selected!==id?id:null});
  };
  const board = (size:number) => {
    const cells:BoardCell[]=analysis.board.map((piece,index)=>{
      const id=`${'abcdefgh'[index%8]}${8-Math.floor(index/8)}`;
      return {id,dark:(Math.floor(index/8)+index%8)%2===1,
        label:`${id}, ${piece?`${piece.color==='w'?'White':'Black'} ${names[piece.type]}`:'empty'}`,
        selected:session.selected===id,legal:analysis.legalMoves.some(m=>m.from===session.selected && m.to===id),
        disabled:analysis.status!=='playing' || !!session.dialog,
        content:piece?<Text allowFontScaling={false} style={{fontSize:size/8*0.76,lineHeight:size/8,color:'#18332d',fontFamily:'serif'}}>{glyphs[piece.color][piece.type]}︎</Text>:null};
    });
    return <Board gameId="chess" size={size} cells={cells} flipped={session.flipped} onPress={press}/>;
  };
  return <>
    <BoardGameLayout title="Chess" status={status} board={board} canUndo={session.position.moves.length>0}
      onUndo={()=>{const s=current.current;update({...s,position:undoChess(s.position),selected:null,dialog:null});}}
      onFlip={()=>update({...current.current,flipped:!current.current.flipped})}
      onNew={()=>update({...current.current,dialog:'new'})} onHelp={()=>update({...current.current,dialog:'help'})}/>
    {session.dialog && <BoardGameDialog title={session.dialog==='help'?'How to play Chess':session.dialog==='new'?'Start a new game?':'Promote pawn'} onClose={close}>
      {session.dialog==='help'?<>
        <Copy>Two players on the same device. White moves first. Select a piece, then a marked destination. Checkmate the other king to win.</Copy>
        <Copy>Castling and en passant follow standard chess rules. At the far rank, choose Queen, Rook, Bishop or Knight.</Copy>
        <Copy>Stalemate and insufficient material draw. For casual play, threefold repetition and the fifty-move rule end the game automatically, without a tournament claim.</Copy>
        <Copy>Undo takes back one move. Flip board only changes the view. Games last while this board is open; returning to the library or closing the app discards the position.</Copy>
      </>:session.dialog==='new'?<>
        <Copy>This replaces the current position. Other games and saved scores are unchanged.</Copy>
        <Button label="Cancel" secondary onPress={close}/>
        <Button label="Start new game" onPress={()=>update({position:createChess(),selected:null,flipped:current.current.flipped,dialog:null})}/>
      </>:<>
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
