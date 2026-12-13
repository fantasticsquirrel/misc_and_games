import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Json, LanMultiplayerClient, LifecycleActionType, MatchView, PendingCommand } from '@little-game-hub/multiplayer-client';
import { Board, type BoardCell } from '../components/board-games/Board';
import { BoardGameDialog } from '../components/board-games/BoardGameDialog';
import { Button, Copy, GameStage } from '../components/ui';
import { Text, View } from 'react-native';
import { useCaptureLandscape } from '../games/capture-globe/landscape';
import { RemoteCaptureMatch } from './RemoteCaptureMatch';
import { RemoteBattleshipMatch } from './RemoteBattleshipMatch';

type ChessPiece = { square: string; type: 'p'|'n'|'b'|'r'|'q'|'k'; color: 'w'|'b' };
type ChessAction = { from: string; to: string; promotion?: 'q'|'r'|'b'|'n' };
type CheckersPiece = { color: 'black'|'red'; king: boolean };
type CheckersAction = { from: number; to: number; capture: number|null };
const names = {p:'pawn',n:'knight',b:'bishop',r:'rook',q:'queen',k:'king'};
const glyphs = {w:{p:'♙',n:'♘',b:'♗',r:'♖',q:'♕',k:'♔'},b:{p:'♟',n:'♞',b:'♝',r:'♜',q:'♛',k:'♚'}};
const promotionNames = {q:'Queen',r:'Rook',b:'Bishop',n:'Knight'};
const coordinate = (index:number) => `${'abcdefgh'[index%8]}${8-Math.floor(index/8)}`;

function CheckersToken({piece,size}:{piece:CheckersPiece;size:number}) {
  return <View style={{width:size*0.73,height:size*0.73,borderRadius:size,borderWidth:2,borderColor:'#fff9e9',backgroundColor:piece.color==='black'?'#203436':'#b33c32',alignItems:'center',justifyContent:'center'}}>
    <View style={{width:'76%',height:'76%',borderRadius:size,borderWidth:piece.king?3:1,borderColor:piece.color==='black'?'#a7bab4':'#ffd1b7',alignItems:'center',justifyContent:'center'}}>
      {piece.king && <Text allowFontScaling={false} style={{fontSize:size*0.34,lineHeight:size*0.46,fontWeight:'900',color:'#fff9e9'}}>K</Text>}
    </View>
  </View>;
}

export function RemoteMatch(props:{match:MatchView;pending:PendingCommand|null;connectivity:string;client:LanMultiplayerClient;onLeave:()=>void;onExit?:()=>void;onHostControls?:()=>void;viewerMembership?:boolean;roomCode?:string|null;error?:string|null;notice?:string|null}) {
  const [showCode,setShowCode]=useState(false);
  const fullMap=useCaptureLandscape()&&props.match.gameId==='capture-globe.conquest.v1';
  useEffect(()=>setShowCode(false),[props.match.matchId,props.roomCode]);
  return <View style={{flex:1,minHeight:0,gap:fullMap?0:4}}>
    {!fullMap&&props.onHostControls&&props.match.gameId!=='capture-globe.conquest.v1'&&<Button label="Android host controls" secondary onPress={props.onHostControls}/>}
    {!fullMap&&props.roomCode&&!props.viewerMembership&&<Button label="Share room code" secondary onPress={()=>setShowCode(true)}/>}
    {!fullMap&&props.match.viewer.kind==='spectator'&&<Copy testID="remote-view-mode" style={{fontSize:14,lineHeight:19,fontWeight:'800'}}>View mode · Read-only</Copy>}
    {!['capture-globe.conquest.v1','battleship.naval.v1'].includes(props.match.gameId)&&props.error&&<Copy testID="remote-match-error" accessibilityRole="alert" accessibilityLiveRegion="assertive" style={{fontSize:14,lineHeight:18,color:'#8a2e22'}}>{props.error}</Copy>}
    {!['capture-globe.conquest.v1','battleship.naval.v1'].includes(props.match.gameId)&&props.notice&&<Copy testID="remote-match-notice" accessibilityLiveRegion="polite" style={{fontSize:14,lineHeight:18}}>{props.notice}</Copy>}
    {props.match.gameId==='capture-globe.conquest.v1'
      ?<RemoteCaptureMatch {...props} externalDialogOpen={showCode} onShareCode={props.roomCode&&!props.viewerMembership?()=>setShowCode(true):undefined}/>
      :props.match.gameId==='battleship.naval.v1'
        ?<RemoteBattleshipMatch {...props}/>
        :<SquareRemoteMatch {...props}/>}
    {showCode&&props.roomCode&&!props.viewerMembership&&<BoardGameDialog closeIcon={props.match.gameId==='capture-globe.conquest.v1'} title="Room code" onClose={()=>setShowCode(false)}><Copy selectable style={{fontSize:24,lineHeight:32,fontWeight:'900',letterSpacing:2}}>{props.roomCode}</Copy><Copy>Another device paired with this server can enter this code and choose Watch room, even after the match starts.</Copy><Copy>Room codes normally expire eight hours after creation. Save this code before leaving this screen; the server keeps only a hashed copy and cannot show it again.</Copy></BoardGameDialog>}
  </View>;
}

function SquareRemoteMatch({match,pending,connectivity,client,onLeave,viewerMembership=false}:{
  match:MatchView;pending:PendingCommand|null;connectivity:string;client:LanMultiplayerClient;onLeave:()=>void;viewerMembership?:boolean;
}) {
  const [selected,setSelected]=useState<string|number|null>(null);
  const [inspected,setInspected]=useState<string|null>(null);
  const [flipped,setFlipped]=useState(match.viewer.kind==='actor' && match.viewer.actorId==='seat_2');
  const [promotion,setPromotion]=useState<{from:string;to:string;choices:ChessAction[]}|null>(null);
  const [dialog,setDialog]=useState<'resign'|'leave-room'|null>(null);
  const [operation,setOperation]=useState<'open-rematch'|'leave-room'|null>(null);
  const [operationError,setOperationError]=useState<{kind:'open-rematch'|'leave-room';message:string}|null>(null);
  const matchIdRef=useRef(match.matchId);matchIdRef.current=match.matchId;
  const state=match.state as Record<string,Json>;
  const actor=match.viewer.kind==='actor'?match.viewer.actorId:null;
  const watching=actor===null&&viewerMembership;
  const turn=typeof state.turnActorId==='string'?state.turnActorId:'';
  const canAct=actor!==null && match.lifecycle==='active' && actor===turn && !pending && connectivity==='connected';
  const actions=match.availableActions as unknown[];
  const controls=match.controls,controlAvailable=(type:LifecycleActionType)=>actor!==null&&controls.available.includes(type);
  const canControl=actor!==null&&connectivity==='connected'&&!pending;
  const sendLifecycle=(type:LifecycleActionType,extra:Record<string,Json>={})=>{if(!canControl||!controlAvailable(type))return;void client.sendLifecycle(type==='rematch.offer'?{type,swapSeats:extra.swapSeats===true}:{type});};
  const sideName=(id:Json|undefined)=>id==='seat_1'?(match.gameId==='chess.casual.v1'?'White':'Black'):id==='seat_2'?(match.gameId==='chess.casual.v1'?'Black':'Red'):'Player';
  useEffect(()=>{setSelected(null);setPromotion(null);},[match.matchId,match.revision]);
  useEffect(()=>{
    setFlipped(match.viewer.kind==='actor'&&match.viewer.actorId==='seat_2');
    setInspected(null);setDialog(null);setOperation(null);setOperationError(null);
  },[match.matchId,actor]);
  const status=useMemo(()=>{
    if(match.lifecycle!=='active') {
      const outcome=match.outcome&&typeof match.outcome==='object'&&!Array.isArray(match.outcome)?match.outcome as Record<string,Json>:{},winners=Array.isArray(outcome.winners)?outcome.winners:[];
      if(outcome.result==='draw'||String(state.status).startsWith('draw')||state.status==='stalemate') return state.status==='stalemate'?'Draw · Stalemate':'Draw';
      const winner=actor?(winners.includes(actor)?'You win':'Other player wins'):`${sideName(winners[0])} wins`;
      if(match.gameId==='chess.casual.v1'&&state.status==='checkmate') return `Checkmate · ${winner}`;
      return winners.length?winner:'Match completed';
    }
    const waiting=actor===turn?'Your turn':match.viewer.kind==='spectator'?`${sideName(turn)}’s turn`:'Other player’s turn';
    const detail=match.gameId==='chess.casual.v1' && state.inCheck===true?' · Check'
      :match.gameId==='checkers.american.v1' && state.forcedFrom!==null?' · Continue jumping'
      :match.gameId==='checkers.american.v1' && (actions as CheckersAction[]).some(action=>action.capture!==null)?' · Capture required':'';
    return `${connectivity==='connected'?waiting:'Reconnecting'}${detail}`;
  },[actor,turn,match.lifecycle,match.gameId,match.viewer.kind,match.outcome,match.revision,state.status,state.inCheck,state.forcedFrom,actions,connectivity]);
  const runOperation=(kind:'open-rematch'|'leave-room',work:()=>Promise<void>)=>{
    if(operation||pending||kind==='open-rematch'&&!actor&&!viewerMembership)return;
    const owner=match.matchId;setOperation(kind);setOperationError(null);
    void work().catch(()=>{if(matchIdRef.current===owner)setOperationError({kind,message:kind==='open-rematch'?'The rematch did not open. Retry when the server is reachable.':'Leaving the room was not confirmed. Retry safely; the same leave request will be used.'});}).finally(()=>{if(matchIdRef.current===owner)setOperation(null);});
  };
  const send=(action:Record<string,Json>)=>{if(!canAct)return;setSelected(null);void client.sendAction({type:'move',...action});};
  const pressChess=(id:string)=>{
    if(!actor){setInspected(id);return;}
    if(!canAct||promotion)return;
    const legal=(actions as ChessAction[]).filter(action=>action.from===selected&&action.to===id);
    if(legal.length){if(legal.some(action=>action.promotion))setPromotion({from:String(selected),to:id,choices:legal});else send({from:String(selected),to:id});return;}
    const piece=(state.board as unknown as Array<ChessPiece|null>).find(item=>item?.square===id);
    setSelected(piece&&piece.color===(actor==='seat_1'?'w':'b')&&selected!==id?id:null);
  };
  const pressCheckers=(id:string)=>{
    if(!actor){setInspected(id);return;}
    if(!canAct)return;const index=(8-Number(id[1]))*8+'abcdefgh'.indexOf(id[0]!);const legal=actions as CheckersAction[];
    const forced=typeof state.forcedFrom==='number'?state.forcedFrom:null,from=forced??(typeof selected==='number'?selected:null);
    if(from!==null&&legal.some(action=>action.from===from&&action.to===index)){send({from,to:index});return;}
    setSelected(forced??(legal.some(action=>action.from===index)&&selected!==index?index:null));
  };
  const lastEvent=match.events.at(-1)?.event as Record<string,Json>|undefined;
  const board=(size:number)=>{
    if(match.gameId==='chess.casual.v1'){
      const board=state.board as unknown as Array<ChessPiece|null>,legal=actions as ChessAction[];
      const cells:BoardCell[]=board.map((piece,index)=>{const id=coordinate(index);return{id,dark:(Math.floor(index/8)+index%8)%2===1,
        label:`${id}, ${piece?`${piece.color==='w'?'White':'Black'} ${names[piece.type]}`:'empty'}`,selected:actor!==null&&selected===id,
        legal:canAct&&!promotion&&legal.some(action=>action.from===selected&&action.to===id),disabled:actor!==null&&(!canAct||!!promotion),
        lastMove:[...(lastEvent?.from===id?['from' as const]:[]),...(lastEvent?.to===id?['to' as const]:[])],
        content:piece?<Text allowFontScaling={false} style={{fontSize:size/8*0.76,lineHeight:size/8,color:'#18332d',fontFamily:'serif'}}>{glyphs[piece.color][piece.type]}︎</Text>:null};});
      return <Board gameId="remote-chess" size={size} cells={cells} flipped={flipped} onPress={pressChess}/>;
    }
    const board=state.board as unknown as Array<CheckersPiece|null>,legal=actions as CheckersAction[],forced=typeof state.forcedFrom==='number'?state.forcedFrom:null;
    const cells:BoardCell[]=board.map((piece,index)=>({id:coordinate(index),dark:(Math.floor(index/8)+index%8)%2===1,
      label:`${coordinate(index)}, ${piece?`${piece.color} ${piece.king?'king':'man'}`:'empty'}`,selected:actor!==null&&(forced??selected)===index,
      legal:canAct&&legal.some(action=>action.from===(forced??selected)&&action.to===index),forcedOrigin:canAct&&legal.some(action=>action.capture!==null&&action.from===index),
      forcedDestination:canAct&&legal.some(action=>action.capture!==null&&action.to===index),disabled:actor!==null&&!canAct,
      lastMove:[...(lastEvent?.from===index?['from' as const]:[]),...(lastEvent?.to===index?['to' as const]:[])],content:piece?<CheckersToken piece={piece} size={size/8}/>:null}));
    return <Board gameId="remote-checkers" size={size} cells={cells} flipped={flipped} onPress={pressCheckers}/>;
  };
  const inspectedIndex=inspected?(8-Number(inspected[1]))*8+'abcdefgh'.indexOf(inspected[0]!):-1;
  const inspectedPiece=(state.board as unknown as Array<ChessPiece|CheckersPiece|null>)[inspectedIndex];
  const inspection=inspected?`${inspected} · ${!inspectedPiece?'Empty square':'type' in inspectedPiece?`${inspectedPiece.color==='w'?'White':'Black'} ${names[inspectedPiece.type]}`:`${inspectedPiece.color==='black'?'Black':'Red'} ${inspectedPiece.king?'king':'man'}`}`:'Tap a square to inspect its piece. Flip board changes only your view.';
  return <>
    <GameStage title={match.gameId==='chess.casual.v1'?'Chess':'Checkers'} board={board} stats={<View style={{gap:4}}>
      <Copy testID="remote-match-status" accessibilityLiveRegion="polite" style={{fontWeight:'800'}}>{status}</Copy>
      {!actor&&<Copy testID="remote-piece-inspection" accessibilityLiveRegion="polite" style={{fontSize:14,lineHeight:19}}>{inspection}</Copy>}
    </View>}>
      <View style={{gap:8}}>
        {actor&&pending?.state==='uncertain'&&
          <Button label="Retry same request" onPress={()=>void client.retryPending()}/>
        }
        {connectivity!=='connected'&&
          <Button label="Reconnect" onPress={()=>void client.reconnect().catch(()=>undefined)}/>
        }
        <View style={{flexDirection:'row',gap:8}}><View style={{flex:1}}><Button label="Flip board" secondary onPress={()=>setFlipped(value=>!value)}/></View><View style={{flex:1}}><Button label="Refresh" secondary onPress={()=>void client.reconcile().catch(()=>undefined)}/></View></View>
        {match.lifecycle==='active'&&controls.drawOffer&&<View testID="draw-offer" style={{gap:8,padding:10,borderRadius:12,backgroundColor:'#f5d6b8'}}><Copy style={{fontWeight:'800'}}>{actor?(controls.drawOffer.actorId===actor?'Draw offered · waiting for the other player':'The other player offered a draw'):`${sideName(controls.drawOffer.actorId)} offered a draw`}</Copy>
          {controlAvailable('draw.accept')&&<View style={{flexDirection:'row',gap:8}}><View style={{flex:1}}><Button label="Accept draw" disabled={!canControl} onPress={()=>sendLifecycle('draw.accept')}/></View><View style={{flex:1}}><Button label="Decline" secondary disabled={!canControl} onPress={()=>sendLifecycle('draw.decline')}/></View></View>}
        </View>}
        {controlAvailable('draw.offer')&&<Button label="Offer draw" secondary disabled={!canControl} onPress={()=>sendLifecycle('draw.offer')}/>}
        {controlAvailable('resign')&&<Button label="Resign match" secondary disabled={!canControl} onPress={()=>setDialog('resign')}/>}
        {controls.rematchOffer&&<View testID="rematch-offer" style={{gap:8,padding:10,borderRadius:12,backgroundColor:'#dceee4'}}><Copy style={{fontWeight:'800'}}>{controls.rematchOffer.actorId===actor?'Rematch offered · waiting for the other player':`Rematch offered${controls.rematchOffer.swapSeats?' · swap sides':''}`}</Copy>
          {(controlAvailable('rematch.accept')||controlAvailable('rematch.decline'))&&<View style={{flexDirection:'row',gap:8}}>{controlAvailable('rematch.accept')&&<View style={{flex:1}}><Button label="Accept rematch" disabled={!canControl} onPress={()=>sendLifecycle('rematch.accept')}/></View>}{controlAvailable('rematch.decline')&&<View style={{flex:1}}><Button label="Decline" secondary disabled={!canControl} onPress={()=>sendLifecycle('rematch.decline')}/></View>}</View>}
        </View>}
        {controlAvailable('rematch.offer')&&<><Button label="Offer rematch" disabled={!canControl} onPress={()=>sendLifecycle('rematch.offer',{swapSeats:false})}/><Button label="Offer rematch · swap sides" secondary disabled={!canControl} onPress={()=>sendLifecycle('rematch.offer',{swapSeats:true})}/></>}
        {operationError&&<Copy accessibilityLiveRegion="polite" style={{fontSize:14,lineHeight:19,color:'#8a2e22'}}>{operationError.message}</Copy>}
        {(actor||viewerMembership)&&controls.rematchMatchId&&<Button label={operationError?.kind==='open-rematch'?(actor?'Retry open rematch':'Retry watch rematch'):operation==='open-rematch'?'Opening rematch…':actor?'Open rematch':'Watch rematch'} disabled={!!pending||operation!==null} onPress={()=>runOperation('open-rematch',()=>actor?client.openMatch(controls.rematchMatchId!):client.watchRematch())}/>}
        {(match.lifecycle!=='active'||match.viewer.kind==='spectator')&&<Button label={operationError?.kind==='leave-room'?(watching?'Retry stop watching':'Retry leave room'):operation==='leave-room'?(watching?'Stopping…':'Leaving room…'):watching?'Stop watching':'Leave room'} secondary disabled={!!pending||operation!==null} onPress={()=>setDialog('leave-room')}/>}
        <Button label={watching?"Back without leaving room":"Leave match screen"} secondary onPress={onLeave}/><Copy style={{fontSize:13,lineHeight:18}}>{watching?"Going back keeps your viewer access so you can resume later. Stop watching removes only your access.":"Leaving this screen keeps your room membership. Resume the match later from this server."}</Copy>
        {!actor&&match.lifecycle!=='active'&&(!viewerMembership||!controls.rematchMatchId)&&<Copy>This game has ended. Ask the host for a new room code to watch another game.</Copy>}
      </View>
    </GameStage>
    {actor&&promotion&&<BoardGameDialog title="Promote pawn" onClose={()=>setPromotion(null)}><Copy>Choose the piece for this move.</Copy>{promotion.choices.map(choice=><Button key={choice.promotion} label={promotionNames[choice.promotion!]} onPress={()=>{setPromotion(null);send({from:promotion.from,to:promotion.to,promotion:choice.promotion!});}}/>)}</BoardGameDialog>}
    {dialog==='resign'&&<BoardGameDialog title="Resign this match?" onClose={()=>setDialog(null)}><Copy>Resigning ends this match immediately. Leaving the screen does not.</Copy><Button label="Confirm resignation" disabled={!canControl||!controlAvailable('resign')} onPress={()=>{setDialog(null);sendLifecycle('resign');}}/><Button label="Keep playing" secondary onPress={()=>setDialog(null)}/></BoardGameDialog>}
    {dialog==='leave-room'&&<BoardGameDialog title={watching?"Stop watching this room?":"Leave this room?"} onClose={()=>setDialog(null)}><Copy>{watching?"Only your viewer access will be removed. The players and match won’t change. You’ll need a valid room code to watch again.":"You will lose access to this network match. If you host, another eligible player becomes host. This is separate from returning to the offline game."}</Copy><Button label={watching?"Confirm stop watching":"Confirm leave room"} disabled={!!pending||operation!==null||(match.lifecycle==='active'&&match.viewer.kind!=='spectator')} onPress={()=>{setDialog(null);runOperation('leave-room',()=>client.leaveRoom());}}/><Button label={watching?"Keep watching":"Stay in room"} secondary onPress={()=>setDialog(null)}/></BoardGameDialog>}
  </>;
}
