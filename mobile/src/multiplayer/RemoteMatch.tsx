import {useServerNotices} from './ServerNotice';
import {CaptureActionSheet,captureActionSheetLayout} from '../games/capture-globe/CaptureActionSheet';
import {captureCapitalStatus} from '../games/capture-globe/capitalStatus';
import {useCaptureMapStyle} from '../games/capture-globe/mapStylePreference';
import {CaptureMapStylePicker} from '../games/capture-globe/CaptureMapStylePicker';
import {CaptureForcedMarch} from '../games/capture-globe/CaptureForcedMarch';
import {CaptureTacticalChoice,CaptureTacticalHand} from '../games/capture-globe/CaptureTacticalCards';
import { CaptureActiveCustomRules } from '../games/capture-globe/CaptureCustomRules';
import { useCaptureFortifyWarning } from '../games/capture-globe/useCaptureFortifyWarning';
import { useCaptureTurnAlerts } from '../games/capture-globe/turnAlerts';
import { CaptureTurnAlertSettings } from '../games/capture-globe/CaptureTurnAlertSettings';
import { CaptureTroopMapPreview } from '../games/capture-globe/CaptureTroopMapPreview';
import { CaptureTurnStrip } from '../games/capture-globe/CaptureTurnStrip';
import { captureTroopPreviews } from '../games/capture-globe/captureActionCues';
import { CaptureDiceSelector } from '../games/capture-globe/CaptureDice';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View } from 'react-native';
import type { Json, LanMultiplayerClient, LifecycleActionType, MatchView, PendingCommand } from '@little-game-hub/multiplayer-client';
import { CAPTURE_MAX_TROOPS, captureTradeReward, captureTradeSets, getCaptureMap, isCaptureTradeSet, type CaptureActionHint, type CaptureCard, type CaptureTacticalCard, type CaptureMapId, type CaptureTerritoryState } from '@little-game-hub/game-capture-globe';
import { Board, type BoardCell } from '../components/board-games/Board';
import { BoardGameDialog } from '../components/board-games/BoardGameDialog';
import { Button, Copy, GameStage } from '../components/ui';
import { GlobeMap } from '../games/capture-globe/GlobeMap';
import { CaptureOverlayButton } from '../games/capture-globe/CaptureOverlayButton';
import { captureLandscapeStyles as landscapeStyles, useCaptureLandscape } from '../games/capture-globe/landscape';
import { CaptureCardChoice } from '../games/capture-globe/CaptureCardChoice';
import { CaptureDetails, CaptureHelp } from '../games/capture-globe/CaptureHelp';
import { captureBattleFeedback } from '../games/capture-globe/feedback';
import { captureActionGuidance, CAPTURE_SEAT_COLORS } from '../games/capture-globe/actionGuidance';
import { CapturePlayerTheme, capturePlayerDarkColor } from '../games/capture-globe/CapturePlayerTheme';
import { useAutomaticCaptureComputers } from '../games/capture-globe/useAutomaticCaptureComputers';
import { useAutomaticCaptureDeployment } from '../games/capture-globe/useAutomaticCaptureDeployment';
import { CaptureTurnNotice } from '../games/capture-globe/CaptureTurnNotice';
import {CaptureBattleBanner,CaptureFollowButton} from '../games/capture-globe/CaptureActivityHud';
import {useCaptureActivity} from '../games/capture-globe/activity';
import {useCaptureHistory} from '../games/capture-globe/history';
import {CaptureHistoryToolbar,CaptureHistoryPanel} from '../games/capture-globe/CaptureHistoryPanel';
import type {CaptureHistorySelector} from '../games/capture-globe/historyMapGeometry';
import { preserveCaptureReadingPanel, useCaptureTurnNotice } from '../games/capture-globe/turnNotice';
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
  const fortifyWarning=useCaptureFortifyWarning();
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

type CaptureRemoteState={mapId:CaptureMapId;turnActorId:string|null;phase:'capital-setup'|'defend'|'setup-claim'|'setup-reinforce'|'commander-setup'|'commander-replace'|'trade'|'deploy'|'attack'|'occupy'|'fortify'|'completed';reinforcements:number;customRules?:{commanders:boolean;classicSetup?:boolean;tacticalDeck?:boolean;capitalCities?:boolean};capitals?:Record<string,string>;tacticalDeckVersion?:2;forcedMarchUsedThisTurn?:boolean;initialTroopsRemaining?:Record<string,number>;commanderPlacementRemaining?:number;
  pendingBattle?:{attackerId:string;defenderId:string;from:string;to:string;dice:number};tacticalHand?:CaptureTacticalCard[];pendingOccupation:null|{from:string;to:string;minimum:number;maximum:number};territories:Record<string,CaptureTerritoryState>;
  players:Array<{actorId:string;eliminated:boolean;territoryCount:number;troopCount:number;cardCount:number}>;hand:CaptureCard[];tradeCount:number;turnNumber:number;winner:string|null;conqueredThisTurn:boolean;cardBonusAvailable:boolean};
type CaptureDialog='map-style'|'forced-march'|'tactical'|'defend'|'rules'|'alerts'|'end-turn'|'menu'|'actions'|'help'|'details'|'draw'|'cards'|'resign'|'leave'|{type:'deploy';territoryId:string;amount:number}|{type:'attack';from:string;to:string;amount:number;tacticalCardIds?:number[]}|{type:'occupy';amount:number}|{type:'fortify';from:string;to:string;amount:number;moveCommander?:boolean}|{type:'place-capital';territoryId:string}|{type:'place-commander';territoryId:string}|{type:'claim-territory';territoryId:string}|{type:'reinforce-start';territoryId:string}|null;
function captureConnected(state:CaptureRemoteState,actor:string,from:string):string[]{const map=getCaptureMap(state.mapId),byId=new Map(map.territories.map(territory=>[territory.id,territory]));const seen=new Set([from]),queue=[from];
  while(queue.length){const current=queue.shift()!;for(const next of byId.get(current)?.adjacent??[])if(!seen.has(next)&&state.territories[next]?.owner===actor){seen.add(next);queue.push(next);}}return[...seen].filter(id=>id!==from&&state.territories[id]!.troops<CAPTURE_MAX_TROOPS);}
function CaptureAmount({label,context,disabled=false,disabledReason,min,max,value,setValue,onConfirm}:{label:string;context:string;disabled?:boolean;disabledReason?:string;min:number;max:number;value:number;setValue:(value:number)=>void;onConfirm:()=>void}){
  const change=(next:number)=>setValue(Math.max(min,Math.min(max,next)));
  useEffect(()=>{if(max>=min&&(value<min||value>max))change(value);},[min,max,value]);
  const amountButton=(text:string,name:string,disabled:boolean,onPress:()=>void)=><Pressable accessibilityRole="button" accessibilityLabel={name} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={{minWidth:48,minHeight:48,justifyContent:'center',alignItems:'center',borderWidth:1,borderRadius:8,borderColor:'#607169',opacity:disabled ? .45 : 1}}><Copy style={{fontWeight:'800'}}>{text}</Copy></Pressable>;
  return <><Copy style={{fontWeight:'800'}}>{context}</Copy>{disabled&&disabledReason&&<Copy accessibilityLiveRegion="polite">{disabledReason}</Copy>}
  {label==='dice'?<CaptureDiceSelector max={max} value={value} onChange={change} disabled={disabled}/>:<View style={{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:4}}>
    {amountButton('Min','Minimum',value<=min,()=>change(min))}{amountButton('−','Fewer',value<=min,()=>change(value-1))}
    <TextInput accessibilityLabel={`${label} amount`} accessibilityHint={`Allowed ${min} to ${max}`} selectTextOnFocus keyboardType="number-pad" inputMode="numeric" value={String(value)} onChangeText={text=>{if(/^\d+$/.test(text))change(Number(text));}} style={[captureStyles.amountInput,{flex:1,minWidth:52,textAlign:'center',paddingHorizontal:4}]}/>
    {amountButton('+','More',value>=max,()=>change(value+1))}{amountButton('Max','Maximum',value>=max,()=>change(max))}
  </View>}
  <Button label={`Confirm ${value} ${label}`} disabled={disabled||max<min||value<min||value>max} onPress={onConfirm}/></>}


function RemoteCaptureMatch({match,pending,connectivity,client,onLeave,onExit,onShareCode,onHostControls,error,notice,externalDialogOpen=false,viewerMembership=false}:{match:MatchView;pending:PendingCommand|null;connectivity:string;client:LanMultiplayerClient;onLeave:()=>void;onExit?:()=>void;onShareCode?:()=>void;onHostControls?:()=>void;externalDialogOpen?:boolean;error?:string|null;notice?:string|null;viewerMembership?:boolean}){
  const mapStylePreference=useCaptureMapStyle();
  const state=match.state as unknown as CaptureRemoteState,actor=match.viewer.kind==='actor'?match.viewer.actorId:null;
  const computerProgress=useAutomaticCaptureComputers({match,pending,connectivity,client});
  const cancelAutomaticDeployment=useAutomaticCaptureDeployment({match,pending,connectivity,client});
  const fortifyWarning=useCaptureFortifyWarning();
  const watching=actor===null&&viewerMembership;
  const immersive=useCaptureLandscape(),narrowOverlays=useWindowDimensions().width<600;
  const [mapOverlay,setMapOverlay]=useState(false);
  const [moveCommander,setMoveCommander]=useState(false);
  const [historyDetails,setHistoryDetails]=useState<CaptureHistorySelector|null>(null);
  const hand=actor?state.hand:[];
  const tacticalCards=actor?state.tacticalHand??[]:[];
  const [defenseCards,setDefenseCards]=useState<number[]>([]);
  const [defenseMinimized,setDefenseMinimized]=useState(false);
  const [defensePanel,setDefensePanel]=useState<{key:string|null;width:number;height:number}|null>(null);
  const responseActive=actor!==null&&state.phase==='defend'&&actor===state.turnActorId&&match.lifecycle==='active'&&!match.computerTurn;
  const responseIdentity=responseActive&&state.pendingBattle?`${match.matchId}:${actor}:${state.turnNumber}:${state.pendingBattle.from}:${state.pendingBattle.to}`:null;
  const responseSignature=responseIdentity&&state.pendingBattle?JSON.stringify([responseIdentity,state.pendingBattle.dice,state.territories[state.pendingBattle.from]?.troops,state.territories[state.pendingBattle.to]?.troops,tacticalCards.map(card=>card.id).sort((a,b)=>a-b)]):null;
  const pendingEvent=[...match.events].filter(record=>{const event=record.event as Record<string,unknown>|null;return event&&event.type==='battle.pending'&&event.actorId===state.pendingBattle?.attackerId&&event.defenderId===actor&&event.from===state.pendingBattle?.from&&event.to===state.pendingBattle?.to;}).sort((a,b)=>b.revision-a.revision||b.ordinal-a.ordinal)[0];
  const responseSequence=useRef({signature:responseSignature,sequence:0,firstRevision:match.revision,eventRevision:pendingEvent?.revision??-1,eventOrdinal:pendingEvent?.ordinal??-1});
  const sequence=responseSequence.current;
  const newerEvent=!!pendingEvent&&(pendingEvent.revision>sequence.eventRevision||pendingEvent.revision===sequence.eventRevision&&pendingEvent.ordinal>sequence.eventOrdinal);
  // Events may disappear from reconnect windows. A late event for the current snapshot is not a new battle.
  if(sequence.signature!==responseSignature||newerEvent&&pendingEvent.revision>sequence.firstRevision){
    responseSequence.current={signature:responseSignature,sequence:sequence.sequence+1,firstRevision:match.revision,eventRevision:pendingEvent?.revision??-1,eventOrdinal:pendingEvent?.ordinal??-1};
  }else if(newerEvent){sequence.eventRevision=pendingEvent.revision;sequence.eventOrdinal=pendingEvent.ordinal;}
  const responseKey=responseIdentity?`${responseIdentity}:${responseSequence.current.sequence}`:null;
  const [responseUiKey,setResponseUiKey]=useState(responseKey);
  const responseMinimized=defenseMinimized&&responseUiKey===responseKey;
  useEffect(()=>{setResponseUiKey(responseKey);setDefenseCards([]);setDefenseMinimized(false);setDefensePanel(null);},[responseKey]);
  const [screenSize,setScreenSize]=useState({width:0,height:0});
  const [selected,setSelected]=useState<string|null>(null),[inspected,setInspected]=useState<string|null>(null),[dialog,setDialog]=useState<CaptureDialog>(null),[selectedCards,setSelectedCards]=useState<number[]>([]),[bonusTerritory,setBonusTerritory]=useState<string|null>(null),[operation,setOperation]=useState<'open-rematch'|'leave-room'|null>(null),[operationError,setOperationError]=useState<string|null>(null);
  useEffect(()=>{if(responseActive&&(operationError||error||pending?.state==='uncertain'||connectivity!=='connected'))setDefenseMinimized(false);},[operationError,error,pending?.state,connectivity,responseKey]);
  const matchIdRef=useRef(match.matchId);matchIdRef.current=match.matchId;
  const selectionTurn=`${match.matchId}:${actor}:${state.turnActorId}:${state.turnNumber}:${state.phase}:${match.lifecycle}`;
  const previousSelectionTurn=useRef(selectionTurn);
  // UI continuation only: legal actions still come exclusively from the server.
  // A defense response temporarily changes the actor, and occupation temporarily
  // changes the phase, without ending the attacking player's turn.
  const attackContinuation=useRef<{matchId:string;actor:string;turnNumber:number;from:string}|null>(null);
  const clearTerritorySelection=()=>{attackContinuation.current=null;setSelected(null);setInspected(null);};
  const occupationPrompted=useRef<string|null>(null);
  useEffect(()=>{
    // Refresh readers without stealing them, except for the acting player’s compulsory occupation.
    const sameSelectionTurn=previousSelectionTurn.current===selectionTurn;
    setInspected(value=>value&&state.territories[value]?value:null);
    setDialog(value=>{
      const ownTurn=actor!==null&&actor===state.turnActorId&&match.lifecycle==='active'&&!match.computerTurn;
      if(ownTurn&&value&&typeof value==='object'){
        if(value.type==='occupy'&&state.phase==='occupy'&&state.pendingOccupation){
          const {minimum,maximum}=state.pendingOccupation;return {...value,amount:Math.max(minimum,Math.min(maximum,value.amount))};
        }
        if(value.type==='attack'&&state.phase==='attack'&&sameSelectionTurn){
          const hint=(match.availableActions as unknown as readonly CaptureActionHint[]).find(hint=>hint.type==='attack');
          const source=hint?.sources.find(source=>source.id===value.from);
          const boost=tacticalCards.some(card=>card.type==='ambush'&&value.tacticalCardIds?.includes(card.id))?2:0;const max=Math.min(3,(source?.maxDice??0)+boost,(state.territories[value.from]?.troops??1)-1+boost);
          if(max>=1&&source?.targets.includes(value.to)&&state.territories[value.from]?.owner===actor)return {...value,amount:Math.max(1,Math.min(max,value.amount))};
        }
      }
      return ownTurn&&state.phase==='defend'?'defend':value==='defend'?null:value==='map-style'||value==='tactical'||value==='alerts'||value==='rules'?value:preserveCaptureReadingPanel(value);
    });
    setSelectedCards(value=>value.filter(id=>hand.some(card=>card.id===id)));
    setBonusTerritory(value=>value&&state.territories[value]?.owner===actor?value:null);
  },[match.revision,actor]);
  useEffect(()=>{
    const sameTurn=previousSelectionTurn.current===selectionTurn;previousSelectionTurn.current=selectionTurn;
    const hints=match.availableActions as unknown as readonly CaptureActionHint[];
    const continuation=attackContinuation.current;
    const continuing=!!continuation&&continuation.matchId===match.matchId&&continuation.actor===actor
      &&continuation.turnNumber===state.turnNumber&&match.lifecycle==='active'
      &&state.territories[continuation.from]?.owner===actor&&!state.players.find(player=>player.actorId===actor)?.eliminated
      &&(state.phase==='attack'&&state.turnActorId===actor
        ||state.phase==='occupy'&&state.turnActorId===actor&&state.pendingOccupation?.from===continuation.from
        ||state.phase==='defend'&&state.pendingBattle?.attackerId===actor&&state.pendingBattle.from===continuation.from);
    if(!continuing)attackContinuation.current=null;
    const canAttackFrom=(id:string|null)=>!!id&&state.territories[id]?.owner===actor&&(state.territories[id]?.troops??0)>1
      &&hints.some(hint=>hint.type==='attack'&&hint.sources.some(source=>source.id===id&&source.maxDice>0&&source.targets.some(target=>state.territories[target]&&state.territories[target]!.owner!==actor)));
    if(continuing&&state.phase==='attack'&&!canAttackFrom(continuation.from))attackContinuation.current=null;
    setSelected(value=>{
      if(!actor||match.lifecycle!=='active'||match.computerTurn)return null;
      if(state.phase==='attack'&&state.turnActorId===actor){
        const candidate=attackContinuation.current?.from??(sameTurn?value:null);
        return canAttackFrom(candidate)?candidate:null;
      }
      const territory=value?state.territories[value]:null;
      return sameTurn&&actor===state.turnActorId&&territory?.owner===actor
        &&(state.phase==='deploy'?(territory.troops<CAPTURE_MAX_TROOPS||hints.some(hint=>hint.type==='place-fortress'&&hint.territoryIds.includes(value!))):state.phase==='fortify'&&territory.troops>1)?value:null;
    });
  },[match.revision,actor,selectionTurn]);
  useEffect(()=>{occupationPrompted.current=null;clearTerritorySelection();setDialog(null);setSelectedCards([]);setBonusTerritory(null);},[match.matchId,actor]);
  useEffect(()=>{setOperation(null);setOperationError(null);setHistoryDetails(null);},[match.matchId,actor]);
  useEffect(()=>setMoveCommander(false),[selected,selectionTurn,match.revision]);
  const canAct=actor!==null&&match.lifecycle==='active'&&actor===state.turnActorId&&!pending&&connectivity==='connected'&&!match.computerTurn;
  useEffect(()=>{
    const occupation=state.phase==='occupy'?state.pendingOccupation:null;
    if(!occupation){occupationPrompted.current=null;return;}
    if(!canAct||externalDialogOpen)return;
    const key=`${match.matchId}:${actor}:${state.turnNumber}:${occupation.from}:${occupation.to}`;
    if(occupationPrompted.current===key)return;
    occupationPrompted.current=key;
    setHistoryDetails(null);setMapOverlay(false);
    setDialog({type:'occupy',amount:occupation.minimum});
  },[match.matchId,actor,state.phase,state.turnNumber,state.pendingOccupation,canAct,externalDialogOpen]);
  const turnNotice=useCaptureTurnNotice({matchKey:match.matchId,viewerActorId:actor,turnActorId:state.turnActorId,turnNumber:state.turnNumber,phase:state.phase,playing:match.lifecycle==='active'},!!dialog||!!historyDetails||mapOverlay||externalDialogOpen);
  useCaptureTurnAlerts({matchKey:match.matchId,viewerActorId:match.computerTurn?null:actor,turnActorId:state.turnActorId,turnNumber:state.turnNumber,phase:state.phase,playing:match.lifecycle==='active'},turnNotice.visible&&connectivity==='connected');
  const eligibleFollow=match.lifecycle==='active'&&state.turnActorId!==null&&actor!==state.turnActorId;
  const activity=useCaptureActivity({identity:`${match.matchId}:${actor??'viewer'}`,revision:match.revision,events:match.events,eligibleFollow,defaultFollow:actor===null,
    blocked:!!dialog||!!historyDetails||mapOverlay||externalDialogOpen||turnNotice.visible,live:connectivity==='connected'});
  const historyEvents=useMemo(()=>[...(match.captureHistory?.events??[]),...match.events],[match.captureHistory,match.events]);
  const history=useCaptureHistory({identity:`lan:${match.matchId}`,revision:match.revision,events:historyEvents,ownTurn:actor!==null&&actor===state.turnActorId,ownTurnKey:`${actor}:${state.turnNumber}`,truncated:match.captureHistory?.truncated??!match.reconciliation.completeEventWindow});
  const historyControls=<CaptureHistoryToolbar history={history} disabled={!!dialog||turnNotice.visible||externalDialogOpen} onDetails={()=>setHistoryDetails({})}/>;
  const actionContext=useRef({matchId:match.matchId,revision:match.revision,actor,canAct,dialog});actionContext.current={matchId:match.matchId,revision:match.revision,actor,canAct,dialog};
  const closeCaptureDialog=()=>{if(dialog==='defend')return;actionAttempt.current+=1;actionContext.current={...actionContext.current,dialog:null};setDialog(null);};
  const advertisedActions=match.availableActions as unknown as readonly CaptureActionHint[];
  const fortressHint=advertisedActions.find(hint=>hint.type==='place-fortress');
  const defendHint=advertisedActions.find(hint=>hint.type==='defend');

  useEffect(()=>{if(state.phase==='defend'&&actor===state.turnActorId&&match.lifecycle==='active'&&!match.computerTurn&&!externalDialogOpen){setHistoryDetails(null);setMapOverlay(false);setDialog('defend');}},[match.matchId,match.revision,actor,state.phase,state.turnActorId,match.lifecycle,externalDialogOpen]);
  const attackHint=advertisedActions.find(hint=>hint.type==='attack');
  const fortifyHint=advertisedActions.find(hint=>hint.type==='fortify');
  const capitalHint=advertisedActions.find(hint=>hint.type==='place-capital');
  const marchHint=advertisedActions.find(hint=>hint.type==='forced-march');
  const placementHint=advertisedActions.find(hint=>hint.type==='place-commander');
  const placingCommander=state.phase==='commander-setup'||state.phase==='commander-replace';
  const claiming=state.phase==='setup-claim',initialReinforcement=state.phase==='setup-reinforce';
  const setupHint=advertisedActions.find(hint=>hint.type===(claiming?'claim-territory':initialReinforcement?'reinforce-start':''));
  const initialSetup=claiming||initialReinforcement;
  const initialSetupRef=useRef(initialSetup);initialSetupRef.current=initialSetup;
  const advertised=(type:string)=>advertisedActions.some(hint=>hint.type===type);
  const legalTargetsFor=(source:string):string[]=>{
    if(!actor||state.territories[source]?.owner!==actor||state.territories[source]!.troops<=1)return [];
    if(state.phase==='attack')return [...(attackHint?.sources.find(item=>item.id===source&&item.maxDice>0)?.targets??[])].filter(id=>state.territories[id]&&state.territories[id]!.owner!==actor);
    if(state.phase==='fortify'&&fortifyHint?.territoryIds.includes(source))return captureConnected(state,actor,source).filter(id=>fortifyHint.territoryIds.includes(id));
    return [];
  };
  const targets=canAct?(capitalHint?[...capitalHint.territoryIds]:initialSetup&&setupHint&&'territoryIds'in setupHint?[...setupHint.territoryIds]:placingCommander?[...(placementHint?.territoryIds??[])]:selected?legalTargetsFor(selected):[]):[];
  const hasUnusedFortification=canAct&&state.phase==='fortify'&&!!fortifyHint?.territoryIds.some(id=>legalTargetsFor(id).length>0);
  // A synchronous latch also covers two presses before the client publishes pending state.
  const submittedRevision=useRef<string|null>(null),actionAttempt=useRef(0);
  const [,refreshActionAttempt]=useState(0);
  const renderedActionAttempt=actionAttempt.current;
  const submissionKey=`${match.matchId}:${match.revision}:${actor}`;
  const validAction=(action:{type:string;[key:string]:Json})=>{
    if(!advertised(action.type))return false;
    if(action.type==='place-capital')return state.phase==='capital-setup'&&typeof action.territoryId==='string'&&capitalHint?.territoryIds.includes(action.territoryId)===true;
    if(action.type==='forced-march')return state.phase==='attack'&&typeof action.cardId==='number'&&marchHint?.cardIds.includes(action.cardId)===true&&typeof action.from==='string'&&typeof action.to==='string'&&marchHint.sources.some(source=>source.id===action.from&&source.targets.includes(action.to as string))&&typeof action.troops==='number'&&Number.isInteger(action.troops)&&action.troops>=1&&action.troops<=Math.min((state.territories[action.from]?.troops??1)-1,CAPTURE_MAX_TROOPS-(state.territories[action.to]?.troops??CAPTURE_MAX_TROOPS))&&(!action.moveCommander||!!state.territories[action.from]?.commander&&!state.territories[action.to]?.commander);
    if(action.type==='defend')return state.phase==='defend'&&Array.isArray(action.tacticalCardIds)&&action.tacticalCardIds.every(id=>typeof id==='number'&&defendHint?.cardIds.includes(id));
    if(action.type==='place-fortress')return state.phase==='deploy'&&typeof action.cardId==='number'&&typeof action.territoryId==='string'&&!!fortressHint?.cardIds.includes(action.cardId)&&fortressHint.territoryIds.includes(action.territoryId);
    if(action.type==='claim-territory'||action.type==='reinforce-start'){const territory=typeof action.territoryId==='string'?state.territories[action.territoryId]:null;return state.customRules?.classicSetup===true&&!!setupHint&&'territoryIds'in setupHint&&typeof action.territoryId==='string'&&setupHint.territoryIds.includes(action.territoryId)&&!!territory&&(action.type==='claim-territory'?claiming&&territory.owner==='unclaimed'&&territory.troops===0:initialReinforcement&&territory.owner===actor&&territory.troops<CAPTURE_MAX_TROOPS);}
    if(action.type==='place-commander')return placingCommander&&state.customRules?.commanders===true&&typeof action.territoryId==='string'&&placementHint?.territoryIds.includes(action.territoryId)===true&&state.territories[action.territoryId]?.owner===actor&&!state.territories[action.territoryId]?.commander;
    if(action.type==='attack')return state.phase==='attack'&&typeof action.from==='string'&&typeof action.to==='string'&&legalTargetsFor(action.from).includes(action.to)
      &&typeof action.dice==='number'&&Number.isInteger(action.dice)&&action.dice>=1&&action.dice<=Math.min(3,(attackHint?.sources.find(item=>item.id===action.from)?.maxDice??0)+(Array.isArray(action.tacticalCardIds)&&tacticalCards.some(card=>card.type==='ambush'&&(action.tacticalCardIds as Json[]).includes(card.id))?2:0));
    if(action.type==='fortify')return state.phase==='fortify'&&typeof action.from==='string'&&typeof action.to==='string'&&legalTargetsFor(action.from).includes(action.to)
      &&typeof action.troops==='number'&&Number.isInteger(action.troops)&&action.troops>=1&&action.troops<=Math.min(state.territories[action.from]!.troops-1,CAPTURE_MAX_TROOPS-state.territories[action.to]!.troops)
      &&(!action.moveCommander||(state.customRules?.commanders===true&&state.territories[action.from]!.commander===true&&!state.territories[action.to]!.commander));
    if(action.type==='deploy')return state.phase==='deploy'&&typeof action.territoryId==='string'&&state.territories[action.territoryId]?.owner===actor
      &&advertisedActions.some(hint=>hint.type==='deploy'&&hint.territoryIds?.includes(action.territoryId as string))&&typeof action.troops==='number'&&Number.isInteger(action.troops)&&action.troops>=1&&action.troops<=Math.min(state.reinforcements,CAPTURE_MAX_TROOPS-state.territories[action.territoryId]!.troops);
    if(action.type==='occupy'){const hint=advertisedActions.find(item=>item.type==='occupy');return state.phase==='occupy'&&!!state.pendingOccupation&&!!hint&&typeof action.troops==='number'&&Number.isInteger(action.troops)&&action.troops>=Math.max(hint.minimum,state.pendingOccupation.minimum)&&action.troops<=Math.min(hint.maximum,state.pendingOccupation.maximum);}
    return action.type==='end-attack'?state.phase==='attack':action.type==='end-turn'?state.phase==='fortify':true;
  };
  const send=(action:{type:string;[key:string]:Json})=>{const latest=actionContext.current,live=typeof client.getSnapshot==='function'?client.getSnapshot():null;if(live&&(live.pending||live.connectivity!=='connected'||live.match?.matchId!==match.matchId||live.match.revision!==match.revision||live.match.viewer.kind!=='actor'||live.match.viewer.actorId!==actor))return;if(actionAttempt.current!==renderedActionAttempt||!canAct||!latest.canAct||latest.matchId!==match.matchId||latest.revision!==match.revision||latest.actor!==actor||latest.dialog!==dialog||submittedRevision.current===submissionKey||!validAction(action))return;submittedRevision.current=submissionKey;actionAttempt.current+=1;const owner=match.matchId;cancelAutomaticDeployment();
    if(action.type==='attack'&&actor&&typeof action.from==='string'){
      attackContinuation.current={matchId:match.matchId,actor,turnNumber:state.turnNumber,from:action.from};
      setSelected(action.from);setInspected(null);
    }else if(action.type==='occupy'){
      // Keep the attack continuation through this compulsory move, not the
      // occupation destination, and revalidate it against the next server hints.
      setSelected(null);setInspected(null);
    }else clearTerritorySelection();
    if(action.type!=='defend')setDialog(null);setOperationError(null);void client.sendAction(action).catch(()=>{if(submittedRevision.current===submissionKey)submittedRevision.current=null;if(matchIdRef.current===owner)setOperationError('The move was not confirmed. Check the connection and use Retry same request if shown.');}).finally(()=>{if(submittedRevision.current===submissionKey){submittedRevision.current=null;refreshActionAttempt(actionAttempt.current);}});};
  const requestEndTurn=()=>{const latest=actionContext.current;if(!canAct||!latest.canAct||latest.matchId!==match.matchId||latest.revision!==match.revision||!advertised('end-turn')||state.phase!=='fortify')return;if(hasUnusedFortification&&fortifyWarning.enabled)setDialog('end-turn');else send({type:'end-turn'});};
  const press=(id:string)=>{const territory=state.territories[id];if(!territory)return;
    // Re-tapping the highlighted source is always a local deselection, including
    // while a request is pending. A later response must not resurrect it.
    if(selected===id){clearTerritorySelection();return;}
    // Inspection is local and remains available while watching, waiting or reconnecting.
    if(!canAct||responseActive){
      if(inspected===id)clearTerritorySelection();
      else {setSelected(null);setInspected(id);}
      return;
    }
    // An inspected, non-target territory can be toggled without losing a source.
    if(inspected===id&&!targets.includes(id)){setInspected(null);return;}
    setInspected(id);
    if(initialSetup){setSelected(null);const type=claiming?'claim-territory':'reinforce-start';if(validAction({type,territoryId:id}))setDialog({type,territoryId:id});return;}
    if(state.phase==='capital-setup'){setSelected(null);if(capitalHint?.territoryIds.includes(id))setDialog({type:'place-capital',territoryId:id});return;}
    if(placingCommander){setSelected(null);if(placementHint?.territoryIds.includes(id)&&territory.owner===actor&&!territory.commander)setDialog({type:'place-commander',territoryId:id});return;}
    if(selected&&targets.includes(id)){
      if(state.phase==='attack'){setDialog({type:'attack',from:selected,to:id,amount:Math.min(3,state.territories[selected]!.troops-1,attackHint?.sources.find(source=>source.id===selected)?.maxDice??3)});return;}
      if(state.phase==='fortify'){setDialog({type:'fortify',from:selected,to:id,amount:1,moveCommander});return;}
    }
    if(state.phase==='deploy'){setSelected(territory.owner===actor&&(territory.troops<CAPTURE_MAX_TROOPS||fortressHint?.territoryIds.includes(id))?id:null);return;}
    if(state.phase==='attack'||state.phase==='fortify'){
      // An invalid enemy tap explains the problem without discarding a valid source.
      if(territory.owner===actor){
        attackContinuation.current=null;
        setSelected(territory.troops>1?id:null);
      }
      return;
    }
    setSelected(null);
  };
  // The projected LAN board omits safety counters; authoritative hints are required.
  const actionTerritoryId=selected&&inspected===selected?selected:null;
  const actionTerritory=actionTerritoryId?state.territories[actionTerritoryId]:null;
  const territoryActions:('deploy'|'attack'|'fortify')[]=!canAct||dialog||externalDialogOpen||turnNotice.visible||mapOverlay||!actionTerritoryId||actionTerritory?.owner!==actor?[]
    :state.phase==='deploy'&&state.reinforcements>0&&actionTerritory.troops<CAPTURE_MAX_TROOPS
      &&advertisedActions.some(hint=>hint.type==='deploy'&&hint.territoryIds?.includes(actionTerritoryId))?['deploy']
    :state.phase==='attack'&&actionTerritory.troops>1&&attackHint?.sources.some(source=>source.id===actionTerritoryId&&source.targets.length>0&&source.maxDice>0)?['attack']
    :state.phase==='fortify'&&actionTerritory.troops>1&&actor&&legalTargetsFor(actionTerritoryId).length>0
      &&advertisedActions.some(hint=>hint.type==='fortify'&&hint.territoryIds?.includes(actionTerritoryId))?['fortify']:[];
  const popupContext=useRef({actionTerritoryId,territoryActions});popupContext.current={actionTerritoryId,territoryActions};
  const territoryAction=(action:'deploy'|'attack'|'fortify')=>{
    const latest=actionContext.current;
    if(!latest.canAct||latest.matchId!==match.matchId||latest.revision!==match.revision||latest.actor!==actor||!actionTerritoryId||popupContext.current.actionTerritoryId!==actionTerritoryId||!popupContext.current.territoryActions.includes(action)||!territoryActions.includes(action))return;
    setSelected(actionTerritoryId);setInspected(actionTerritoryId);
    if(action==='deploy')setDialog({type:'deploy',territoryId:actionTerritoryId,amount:Math.min(state.reinforcements,CAPTURE_MAX_TROOPS-state.territories[actionTerritoryId]!.troops)});
    // Attack and Fortify only expose destination selection; amount confirmation still sends.
  };
  const viewerIndex=state.players.findIndex(player=>player.actorId===actor),winnerIndex=state.players.findIndex(player=>player.actorId===state.winner),turnIndex=state.players.findIndex(player=>player.actorId===state.turnActorId);
  const computerIndex=match.computerTurn?state.players.findIndex(player=>player.actorId===match.computerTurn!.actorId):-1;
  const phaseNames={'capital-setup':'Choose capital',defend:'Defend','setup-claim':'Claim territories','setup-reinforce':'Starting troops','commander-setup':'Place commanders','commander-replace':'Replace commander',trade:'Cards',deploy:'Deploy',attack:'Attack',occupy:'Move troops',fortify:'Fortify',completed:'Complete'} as const;
  const outcome=match.outcome&&typeof match.outcome==='object'&&!Array.isArray(match.outcome)?match.outcome as Record<string,Json>:{},completedStatus=outcome.result==='draw'?'Draw':winnerIndex>=0?`Victory · Player ${winnerIndex+1}`:'Match complete';
  const status=match.lifecycle!=='active'?completedStatus:match.computerTurn?`Player ${computerIndex+1} computer · level ${match.computerTurn.level}`
    :actor&&actor===state.turnActorId?`Your turn · ${phaseNames[state.phase]} · Player ${viewerIndex+1}${state.phase==='deploy'?` · ${state.reinforcements} troops`:''}`:match.viewer.kind==='spectator'?`Player ${turnIndex+1}’s turn · ${phaseNames[state.phase]}`:`Player ${turnIndex+1}’s turn · You: Player ${viewerIndex+1}`;
  const tradeSets=captureTradeSets(hand),chosen=hand.filter(card=>selectedCards.includes(card.id));
  const ownedBonusMatches=state.cardBonusAvailable&&actor&&isCaptureTradeSet(chosen)?chosen.map(card=>card.territoryId).filter((id):id is string=>!!id&&state.territories[id]?.owner===actor):[];
  const bonusMatches=ownedBonusMatches.filter(id=>state.territories[id]!.troops<=CAPTURE_MAX_TROOPS-2),chosenBonus=bonusMatches.length===1?bonusMatches[0]!:bonusTerritory;
  const tradeAdvertised=match.availableActions.some(action=>action!==null&&typeof action==='object'&&!Array.isArray(action)&&action.type==='trade');
  const ownTradePhase=actor!==null&&state.turnActorId===actor&&state.phase==='trade';
  const validTrade=isCaptureTradeSet(chosen)&&tradeAdvertised&&(!ownedBonusMatches.length||!!chosenBonus&&bonusMatches.includes(chosenBonus));
  const controls=match.controls,controlAvailable=(type:LifecycleActionType)=>actor!==null&&controls.available.includes(type),resignAvailable=controlAvailable('resign')&&!initialSetup&&state.phase!=='capital-setup'&&state.phase!=='defend',connected=connectivity==='connected',canControl=actor!==null&&connected&&!pending;
  const openRematch=()=>{if(operation||pending||!controls.rematchMatchId||!actor&&!viewerMembership)return;const owner=match.matchId;setOperation('open-rematch');setOperationError(null);
    void (actor?client.openMatch(controls.rematchMatchId):client.watchRematch()).catch(()=>{if(matchIdRef.current===owner)setOperationError('The rematch did not open. Retry when the server is reachable.');}).finally(()=>{if(matchIdRef.current===owner)setOperation(null);});};
  const inspectedId=inspected??selected,map=getCaptureMap(state.mapId),territoryName=(id:string)=>map.territories.find(territory=>territory.id===id)?.name??'Territory';
  const selectedDefinition=map.territories.find(territory=>territory.id===inspectedId),selectedState=inspectedId?state.territories[inspectedId]:undefined,selectedOwner=state.players.findIndex(player=>player.actorId===selectedState?.owner);
  const battle=[...match.events].reverse().map(item=>captureBattleFeedback(item.event,state.mapId)).find(Boolean);
  const guidance=!actor?(match.lifecycle!=='active'?(viewerMembership&&controls.rematchMatchId?'This game has ended. Choose Watch rematch to join the next game as a viewer.':'This game has ended. Ask the host for a new room code to watch another game.'):!connected?'Reconnecting. You can still zoom, pan and inspect the last confirmed map.':`Watch Player ${turnIndex+1}. Zoom, pan or tap any territory to inspect it.`):match.lifecycle!=='active'?'This match has ended. Review details or arrange a rematch.':pending?'Waiting for server confirmation.':!connected?'Reconnect before making another move.':canAct?(initialSetup?`${claiming?'Choose an unclaimed territory. Claiming it places one starting troop.':'Choose one of your territories to receive one starting troop.'} ${actor?state.initialTroopsRemaining?.[actor]??(setupHint&&'remaining'in setupHint?setupHint.remaining:0):0} starting troops remain in your allotment.`:placingCommander?`Choose an owned territory without a commander. ${placementHint?.remaining??state.commanderPlacementRemaining??1} commander${(placementHint?.remaining??state.commanderPlacementRemaining??1)===1?'':'s'} left to place.`:captureActionGuidance(state,actor,selected,inspectedId,hand.length,targets,tradeSets.length>0)):match.computerTurn?(computerProgress.paused?'Computer paused. Retry to continue.':'Computer is moving…'):actor?`Waiting for Player ${turnIndex+1}. You can pan, zoom, inspect territories or review your cards.`:'Watch the map or open Match details for player totals.';
  const deploymentCapacity=Math.max(0,Math.min(state.reinforcements,CAPTURE_MAX_TROOPS-(selectedState?.troops??CAPTURE_MAX_TROOPS)));
  const inspectedCapital=selectedDefinition&&selectedState?captureCapitalStatus(state.capitals,state.players.map(player=>player.actorId),selectedDefinition.id,selectedState.owner):null;
  const selectionSummary=selectedDefinition&&selectedState?`${selectedDefinition.name} · ${selectedState.owner==='unclaimed'?'Unclaimed':selectedOwner<0?'Neutral':`Player ${selectedOwner+1}`}${selectedState.owner===actor?' · Yours':''} · ${selectedState.troops} troop${selectedState.troops===1?'':'s'}${selectedState.commander?' · Commander':''}${inspectedCapital?` · ${inspectedCapital.label}`:''}`:guidance;
  const sendLifecycle=(type:LifecycleActionType,extra:Record<string,Json>={})=>{if(!canControl||!controlAvailable(type)||(type==='resign'&&initialSetupRef.current))return;const owner=match.matchId;setDialog(null);setOperationError(null);void client.sendLifecycle(type==='rematch.offer'?{type,swapSeats:extra.swapSeats===true}:{type}).catch(()=>{if(matchIdRef.current===owner)setOperationError('The request was not confirmed. Check the connection and retry the same request if shown.');});};
  const leaveRoom=()=>{if(operation||pending)return;const owner=match.matchId;setOperation('leave-room');setOperationError(null);setDialog(null);void client.leaveRoom().catch(()=>{if(matchIdRef.current===owner)setOperationError('Leaving was not confirmed. Please try again.');}).finally(()=>{if(matchIdRef.current===owner)setOperation(null);});};
  const drawOffer=controls.drawOffer;
  const drawProgress=drawOffer?.requiredActorIds?`${drawOffer.acceptedActorIds?.length??1}/${drawOffer.requiredActorIds.length} players accepted`:'Waiting for all active players';
  const rematchOffer=controls.rematchOffer;
  const rematchProgress=rematchOffer?.requiredActorIds?` · ${rematchOffer.acceptedActorIds?.length??1}/${rematchOffer.requiredActorIds.length} players accepted`:'';
  const phaseControl=canAct&&(state.phase==='attack'||state.phase==='fortify')?<Button label={state.phase==='attack'?'Finish attacks':'End turn'} secondary disabled={!advertised(state.phase==='attack'?'end-attack':'end-turn')} onPress={()=>state.phase==='attack'?send({type:'end-attack'}):requestEndTurn()}/>:null;
  const previewProposal=canAct&&dialog&&typeof dialog==='object'&&(dialog.type==='deploy'||dialog.type==='occupy')&&validAction(dialog.type==='deploy'?{type:'deploy',territoryId:dialog.territoryId,troops:dialog.amount}:{type:'occupy',troops:dialog.amount})?dialog:null;
  const troopPreviews=previewProposal&&actor?captureTroopPreviews(state,actor,previewProposal,advertisedActions):undefined;
  const actionSource=canAct&&selected&&(state.phase==='attack'||state.phase==='fortify')&&state.territories[selected]?.owner===actor&&state.territories[selected]!.troops>1&&!dialog&&!historyDetails&&!externalDialogOpen&&!turnNotice.visible&&!mapOverlay?selected:null;
  const actionControls=<>
      {actor&&state.customRules?.tacticalDeck&&<Button label="Tactical cards" secondary onPress={()=>setDialog('tactical')}/>}
      {canAct&&fortressHint&&<Button label="Place fortress" disabled={!selected||!fortressHint.territoryIds.includes(selected)} onPress={()=>{if(selected&&fortressHint.cardIds[0]!==undefined)send({type:'place-fortress',territoryId:selected,cardId:fortressHint.cardIds[0]});}}/>}
      {initialSetup&&state.initialTroopsRemaining&&<Copy testID="capture-initial-troop-allotments">Starting troops left · {state.players.map((player,index)=>`Player ${index+1}: ${state.initialTroopsRemaining?.[player.actorId]??0}`).join(' · ')}</Copy>}
      {canAct&&initialSetup&&<><Copy>{guidance}</Copy>{dialog==='actions'&&setupHint&&'territoryIds'in setupHint&&setupHint.territoryIds.map(id=><Button key={id} label={`${claiming?'Claim territory':'Place starting troop'} · ${territoryName(id)}`} secondary onPress={()=>setDialog({type:claiming?'claim-territory':'reinforce-start',territoryId:id})}/>)}</>}
      {canAct&&capitalHint&&<><Copy>Choose a permanent capital on a territory you own.</Copy>{dialog==='actions'&&capitalHint.territoryIds.map(id=><Button key={id} label={`Choose capital · ${territoryName(id)}`} secondary onPress={()=>setDialog({type:'place-capital',territoryId:id})}/>)}</>}{canAct&&marchHint&&<Button label="Forced March" secondary onPress={()=>setDialog('forced-march')}/>}
      {canAct&&placingCommander&&<><Copy>{placementHint?.remaining??state.commanderPlacementRemaining??1} commander{(placementHint?.remaining??state.commanderPlacementRemaining??1)===1?'':'s'} to place. Tap an unmarked territory you own.</Copy>{dialog==='actions'&&placementHint?.territoryIds.map(id=><Button key={id} label={`Place commander · ${territoryName(id)}`} secondary onPress={()=>setDialog({type:'place-commander',territoryId:id})}/>)}</>}
      {canAct&&state.phase==='fortify'&&selected&&state.territories[selected]?.commander&&<Button label={moveCommander?'Commander selected · Move with troops':'Commander not selected · Leave behind'} secondary={!moveCommander} onPress={()=>setMoveCommander(value=>!value)}/>}
      <Button label="Custom rules" secondary onPress={()=>setDialog('rules')}/><Button label="Map style" secondary onPress={()=>setDialog('map-style')}/>

      {dialog!=='defend'&&actor&&pending?.state==='uncertain'&&<Button label="Retry same request" onPress={()=>void client.retryPending()}/>}
      {dialog!=='defend'&&!connected&&<Button label="Reconnect" onPress={()=>void client.reconnect().catch(()=>undefined)}/>}
      {computerProgress.paused&&<Button label="Retry computer turn" onPress={computerProgress.retry}/>}
      {canAct&&state.phase==='trade'&&<>{tradeSets.length>0&&<Button label={hand.length>=5?'Trade required':'Review trades'} onPress={()=>setDialog('cards')}/>}
        {hand.length<5&&<Button label="Deploy troops" secondary onPress={()=>send({type:'begin-deploy'})}/>}</>}
      {canAct&&state.phase==='deploy'&&<>{state.reinforcements>0&&<><Button label="Choose amount" disabled={!selected||state.territories[selected]?.owner!==actor||deploymentCapacity===0} onPress={()=>selected&&setDialog({type:'deploy',territoryId:selected,amount:deploymentCapacity})}/><Button label="Deploy all here" disabled={!selected||state.territories[selected]?.owner!==actor||state.reinforcements===0||deploymentCapacity<state.reinforcements} onPress={()=>selected&&send({type:'deploy',territoryId:selected,troops:state.reinforcements})}/></>}{state.reinforcements===0&&<Button label="Begin attacks" onPress={()=>send({type:'finish-deploy'})}/>}</>}
      {dialog==='actions'&&phaseControl}
      {canAct&&state.phase==='occupy'&&state.pendingOccupation&&<Button label={`Choose occupation · ${state.pendingOccupation.minimum}–${state.pendingOccupation.maximum}`} onPress={()=>setDialog({type:'occupy',amount:state.pendingOccupation!.minimum})}/>}

      {actor&&<Button label={`Cards · ${hand.length}`} secondary onPress={()=>setDialog('cards')}/>}
      {actor&&<Button label="Turn preferences" secondary onPress={()=>setDialog('alerts')}/>}
      {match.lifecycle==='active'&&drawOffer&&<Button label={`Draw offer · ${drawProgress}`} secondary onPress={()=>setDialog('draw')}/>}
      {controlAvailable('draw.offer')&&<Button label="Offer draw" secondary disabled={!canControl} onPress={()=>setDialog('draw')}/>}
      {controls.rematchOffer&&<View testID="capture-rematch-offer" style={{width:'100%',gap:8,padding:10,borderRadius:12,backgroundColor:'#dceee4'}}><Copy style={{fontWeight:'800'}}>{`${controls.rematchOffer.actorId===actor?'Rematch offered · waiting for players':`Rematch offered${controls.rematchOffer.swapSeats?' · swap players':''}`}${rematchProgress}`}</Copy>
        {(controlAvailable('rematch.accept')||controlAvailable('rematch.decline'))&&<View style={{flexDirection:'row',gap:8}}>{controlAvailable('rematch.accept')&&<View style={{flex:1}}><Button label="Accept rematch" disabled={!canControl} onPress={()=>sendLifecycle('rematch.accept')}/></View>}{controlAvailable('rematch.decline')&&<View style={{flex:1}}><Button label="Decline" secondary disabled={!canControl} onPress={()=>sendLifecycle('rematch.decline')}/></View>}</View>}
      </View>}
      {controlAvailable('rematch.offer')&&<><Button label="Offer rematch" disabled={!canControl} onPress={()=>sendLifecycle('rematch.offer',{swapSeats:false})}/>{'rematchCanSwapSeats' in controls&&controls.rematchCanSwapSeats===true&&<Button label="Offer rematch · swap players" secondary disabled={!canControl} onPress={()=>sendLifecycle('rematch.offer',{swapSeats:true})}/>}</>}
      {(actor||viewerMembership)&&controls.rematchMatchId&&<Button label={operationError?(actor?'Retry open rematch':'Retry watch rematch'):operation?'Opening rematch…':actor?'Open rematch':'Watch rematch'} disabled={!!pending||!!operation} onPress={openRematch}/>}
      {(match.lifecycle!=='active'||match.viewer.kind==='spectator'||state.players.some(player=>player.actorId===actor&&player.eliminated))&&<Button label={watching?"Stop watching":"Leave room"} secondary disabled={!!pending||!!operation} onPress={()=>setDialog('leave')}/>}
      <Button label={watching?"Back without leaving room":"Leave match screen"} secondary onPress={onLeave}/>{watching&&<Copy style={captureStyles.hint}>Going back keeps your viewer access. Stop watching removes only your access; the match continues.</Copy>}{!actor&&match.lifecycle!=='active'&&(!viewerMembership||!controls.rematchMatchId)&&<Copy style={captureStyles.hint}>This game has ended. Ask the host for a new room code to watch another game.</Copy>}{operationError&&<Copy accessibilityLiveRegion="polite" style={{color:'#8a2e22'}}>{operationError}</Copy>}
      {'rematchUnavailableReason' in controls&&controls.rematchUnavailableReason==='participant-unavailable'&&<Copy>The original participants are no longer available. Create a new room to play again.</Copy>}
  </>;
  const compact=immersive||(screenSize.width>=480&&screenSize.height<360);
  const actionSheet=!!dialog&&(typeof dialog==='object'||['defend','forced-march','cards','end-turn','resign'].includes(dialog));
  const blockPlayContent=turnNotice.visible||!!historyDetails||actionSheet&&!responseActive;
  const CaptureDialogView=actionSheet?CaptureActionSheet:BoardGameDialog;
  const responseLayout=captureActionSheetLayout(screenSize.width||800,screenSize.height||400);
  const defenseCamera=responseKey&&(defensePanel?.key===responseKey||responseMinimized)&&state.pendingBattle?{key:`response:${responseKey}`,territoryIds:[state.pendingBattle.from,state.pendingBattle.to],fitToVisibleArea:true}:null;
  const [noticeTop,setNoticeTop]=useState(76);
  const serverNotices=useServerNotices(error||operationError,notice,match.matchId,noticeTop,()=>{if(dialog==='menu'||dialog==='actions')setDialog(null);});
  const hostControl=onHostControls?<Button label="Android host controls" secondary onPress={()=>{setDialog(null);onHostControls();}}/>:null;
  const playerColor=actor?CAPTURE_SEAT_COLORS[viewerIndex]:undefined;
  return <CapturePlayerTheme color={playerColor}><View testID="remote-capture-match" onLayout={({nativeEvent:{layout}})=>setScreenSize({width:layout.width,height:layout.height})} style={[captureStyles.screen,immersive&&landscapeStyles.screen]}>
    <View testID="remote-capture-play-content" pointerEvents={blockPlayContent?'none':'auto'} accessibilityElementsHidden={blockPlayContent} importantForAccessibility={blockPlayContent?'no-hide-descendants':'auto'} style={{flex:1,minHeight:0,gap:immersive?0:8}}>
    {!immersive&&<View pointerEvents={responseActive?'none':'auto'} accessibilityElementsHidden={responseActive} importantForAccessibility={responseActive?'no-hide-descendants':'auto'} onLayout={({nativeEvent:{layout}})=>setNoticeTop(layout.y+layout.height+8)} style={captureStyles.header}><View style={{flex:1,minWidth:0}}><Copy accessibilityRole="header" style={captureStyles.title}>Capture the Globe · LAN</Copy><Copy testID="remote-match-status" accessibilityLiveRegion="polite" style={captureStyles.status}>{responseActive&&inspected?selectionSummary:connected?status:'Reconnecting…'}</Copy></View>
      <Button label="Menu" secondary onPress={()=>setDialog('menu')}/><Button label="Refresh" secondary onPress={()=>void client.reconcile().catch(()=>undefined)}/></View>}
    <View testID="remote-capture-body" style={[captureStyles.body,compact&&!immersive&&captureStyles.bodyCompact,immersive&&landscapeStyles.fill]}><GlobeMap mapStyle={mapStylePreference.style} capitals={state.capitals} actionSourceTerritoryId={actionSource} troopPreviews={troopPreviews} history={!responseActive&&history.visible?history.aggregates:null} onHistoryDetails={setHistoryDetails} actionTerritoryId={actionTerritoryId} territoryActions={territoryActions} onTerritoryAction={territoryAction} cameraBlocked={!!dialog&&dialog!=='defend'||!!historyDetails||externalDialogOpen||turnNotice.visible} cameraRightInset={responseActive&&!responseMinimized&&responseLayout.landscape?(defensePanel?.width??responseLayout.width)+16:undefined} cameraBottomInset={responseActive&&!responseMinimized&&!responseLayout.landscape?(defensePanel?.height??200)+16:!responseActive&&activity.battle?(immersive?212:164):undefined} cameraRequest={responseActive?defenseCamera:activity.cameraRequest} onManualCameraChange={activity.cancelFollow} statusOverlay={!responseActive&&<CaptureBattleBanner onDismiss={activity.dismissBattle} battle={activity.battle} mapId={state.mapId} immersive={immersive} pendingOccupation={state.pendingOccupation} turnActorId={state.turnActorId}/>} controlsDisabled={!!dialog||!!historyDetails||externalDialogOpen||turnNotice.visible} immersive={immersive} compact={compact} mapId={state.mapId} territories={state.territories} players={state.players.map(player=>player.actorId)} viewerActorId={actor} selected={selected??inspected} legalTargets={targets} disabled={!!dialog&&dialog!=='defend'||!!historyDetails||externalDialogOpen||turnNotice.visible} onControlsOpenChange={setMapOverlay} onTerritory={press} onResetSelection={clearTerritorySelection} testID="remote-capture-map"/>
    {!immersive&&!responseActive&&<View pointerEvents={responseActive?'none':'auto'} accessibilityElementsHidden={responseActive} importantForAccessibility={responseActive?'no-hide-descendants':'auto'} style={[captureStyles.panel,compact&&captureStyles.panelCompact]}>
      <CaptureTurnStrip tradeRequired={(state.players.find(player=>player.actorId===state.turnActorId)?.cardCount??0)>=5||advertisedActions.some(hint=>hint.type==='trade'&&hint.required)} phase={state.phase} reinforcements={state.reinforcements} compact={compact} reason={!connected?'Reconnect to act':pending?'Waiting for confirmation':canAct&&state.phase==='attack'&&!attackHint?'No legal attacks available.':canAct&&state.phase==='fortify'&&!hasUnusedFortification?'No legal fortification available.':undefined}/>{!dialog&&phaseControl}
      <Pressable accessibilityRole="button" accessibilityLabel="Match details" accessibilityHint="Read full selected territory information, next action and last battle." onPress={()=>setDialog('details')} style={{width:'100%',minHeight:48,justifyContent:'center'}}><Copy testID="remote-selection-summary" accessibilityLiveRegion="polite" numberOfLines={compact?4:2} style={captureStyles.detail}>{compact&&canAct?guidance:selectionSummary}</Copy>{!compact&&selectedDefinition&&<Copy testID="remote-action-guidance" accessibilityLiveRegion="polite" numberOfLines={4} style={captureStyles.hint}>{guidance}</Copy>}<Copy testID="capture-battle-feedback" accessibilityLabel={battle?.detail} accessibilityLiveRegion="polite" numberOfLines={compact?1:2} style={captureStyles.hint}>{battle?.summary??'Match details ›'}</Copy></Pressable>
      {historyControls}{eligibleFollow&&<CaptureFollowButton enabled={activity.followEnabled} status={activity.followStatus} onPress={activity.toggleFollow}/>}
      {compact?<Button label={actor?"Turn actions":"View options"} onPress={()=>setDialog('actions')}/>:actionControls}
    </View>}</View>
    {immersive&&!mapOverlay&&!responseActive&&<>
      <Pressable onLayout={({nativeEvent:{layout}})=>setNoticeTop(layout.y+layout.height+8)} testID="capture-landscape-hud" accessibilityRole="button" accessibilityLabel="Match details" accessibilityHint="Open territory information, turn guidance and player totals" onPress={()=>setDialog('details')} style={[landscapeStyles.hud,eligibleFollow&&{maxWidth:'60%'},narrowOverlays&&landscapeStyles.narrowHud,playerColor&&{backgroundColor:capturePlayerDarkColor(playerColor)+'d9',borderColor:playerColor}]}>
        <CaptureTurnStrip tradeRequired={(state.players.find(player=>player.actorId===state.turnActorId)?.cardCount??0)>=5||advertisedActions.some(hint=>hint.type==='trade'&&hint.required)} phase={state.phase} reinforcements={state.reinforcements} compact/>
        <Copy testID="remote-match-status" accessibilityLiveRegion="polite" numberOfLines={1} style={landscapeStyles.status}>{connected?status:'Reconnecting…'}{!actor?' · Read-only':''}</Copy>
        {selectedDefinition&&<Copy testID="remote-selection-summary" numberOfLines={1} style={landscapeStyles.status}>{selectionSummary} ›</Copy>}
      </Pressable>
      <View pointerEvents="box-none" style={[landscapeStyles.menu,{gap:6},narrowOverlays&&landscapeStyles.narrowMenu]}>{historyControls}<CaptureOverlayButton label="Menu" onPress={()=>setDialog('menu')}/>{eligibleFollow&&<CaptureFollowButton enabled={activity.followEnabled} status={activity.followStatus} onPress={activity.toggleFollow}/>}</View>
      <View pointerEvents="box-none" style={[landscapeStyles.actions,{gap:6},narrowOverlays&&landscapeStyles.narrowActions]}>{!dialog&&canAct&&state.phase==='fortify'&&selected&&state.territories[selected]?.commander&&<CaptureOverlayButton label={moveCommander?'Commander selected · Move with troops':'Commander not selected · Leave behind'} onPress={()=>setMoveCommander(value=>!value)}/>}{!dialog&&canAct&&(state.phase==='attack'||state.phase==='fortify')&&advertised(state.phase==='attack'?'end-attack':'end-turn')&&<CaptureOverlayButton label={state.phase==='attack'?'Finish attacks':'End turn'} onPress={()=>state.phase==='attack'?send({type:'end-attack'}):requestEndTurn()}/>}<CaptureOverlayButton label={actor?'Turn actions':'View options'} onPress={()=>setDialog('actions')}/></View>

    </>}
    </View>
    {serverNotices.toast}
    {dialog&&<CaptureDialogView key={dialog==='defend'?responseKey:'ordinary'} {...(dialog==='defend'?{onMinimize:()=>setDefenseMinimized(true),minimized:responseMinimized,onRestore:()=>setDefenseMinimized(false),onPanelLayout:(size:{width:number;height:number})=>setDefensePanel(previous=>previous?.key===responseKey&&previous?.width===size.width&&previous?.height===size.height?previous:{...size,key:responseKey})}:{})} closeIcon hideCloseButton={dialog==='defend'} dismissible={dialog!=='defend'} title={dialog==='map-style'?'Map style':dialog==='forced-march'?'Forced March':dialog==='defend'?'Defend this territory':dialog==='tactical'?'Tactical cards':dialog==='rules'?'Active custom rules':dialog==='alerts'?'Turn preferences':dialog==='end-turn'?'End turn without fortifying?':dialog==='menu'?'Match menu':dialog==='actions'?(actor?'Turn actions':'View options'):dialog==='help'?'How to play Capture the Globe':dialog==='details'?'Match details':dialog==='draw'?'Draw agreement':dialog==='cards'?'Territory cards':dialog==='resign'?'Resign this player?':dialog==='leave'?(watching?'Stop watching this room?':'Leave this room?'):dialog.type==='place-capital'?'Choose capital':dialog.type==='claim-territory'?'Claim territory':dialog.type==='reinforce-start'?'Place starting troop':dialog.type==='place-commander'?'Place commander':dialog.type==='deploy'?'Deploy troops':dialog.type==='attack'?'Attack dice':dialog.type==='occupy'?'Occupation troops':'Fortification troops'} onClose={closeCaptureDialog}>
      {troopPreviews&&Object.keys(troopPreviews).length>0&&<><CaptureTroopMapPreview compact mapId={state.mapId} territories={state.territories} troopPreviews={troopPreviews}/><Copy testID="capture-troop-preview-summary" accessibilityLiveRegion="polite">Preview · {Object.entries(troopPreviews).map(([id,count])=>`${territoryName(id)}: ${count} troops${state.pendingOccupation?.from===id?' left behind':''}`).join(' · ')}</Copy></>}
      {dialog==='forced-march'?<CaptureForcedMarch mapId={state.mapId} territories={state.territories} hint={marchHint} disabled={!canAct} onConfirm={action=>send(action as unknown as {type:string;[key:string]:Json})}/>:dialog==='defend'?<>{(operationError||error)&&<Copy accessibilityRole="alert">{operationError||error}</Copy>}<Copy>{state.pendingBattle?`${territoryName(state.pendingBattle.from)} (${state.territories[state.pendingBattle.from]?.troops??0}) → ${territoryName(state.pendingBattle.to)} (${state.territories[state.pendingBattle.to]?.troops??0}) · ${state.pendingBattle.dice} attack dice`:'Waiting for battle.'}</Copy><CaptureTacticalChoice cards={tacticalCards} allowedIds={defendHint?.cardIds??[]} selected={defenseCards} onChange={setDefenseCards} disabled={!canAct}/><Button label={defenseCards.length?'Play cards and roll':'Continue'} disabled={!canAct||!defendHint} onPress={()=>send({type:'defend',tacticalCardIds:defenseCards})}/>{!connected&&<Button label="Reconnect" onPress={()=>void client.reconnect().catch(()=>undefined)}/>} {pending?.state==='uncertain'&&<Button label="Retry same request" onPress={()=>void client.retryPending()}/>}</>:dialog==='tactical'?<CaptureTacticalHand cards={tacticalCards}/>:dialog==='rules'?<CaptureActiveCustomRules capitalCities={!!state.customRules?.capitalCities} tacticalDeckVersion={state.tacticalDeckVersion} commanders={state.customRules?.commanders===true} classicSetup={state.customRules?.classicSetup===true} tacticalDeck={state.customRules?.tacticalDeck===true}/>:dialog==='map-style'?<CaptureMapStylePicker preference={mapStylePreference}/>:dialog==='alerts'?<CaptureTurnAlertSettings/>:dialog==='end-turn'?<><Copy>You can still move troops between connected territories. End your turn without using that fortification?</Copy><View style={{flexDirection:'row',alignItems:'center',gap:8}}><Switch accessibilityLabel="Don’t remind me about unused fortification" value={!fortifyWarning.enabled} disabled={!fortifyWarning.ready} onValueChange={value=>fortifyWarning.setEnabled(!value)}/><Copy>Don’t remind me about unused fortification</Copy></View><Button label="Keep playing" secondary onPress={closeCaptureDialog}/><Button label="Confirm end turn" disabled={!canAct||state.phase!=='fortify'||!advertised('end-turn')} onPress={()=>send({type:'end-turn'})}/></>:dialog==='menu'?<>{hostControl}{serverNotices.historyButton}<Button label="Custom rules" secondary onPress={()=>setDialog('rules')}/><Button label="Map style" secondary onPress={()=>setDialog('map-style')}/>{actor&&<Button label="Turn preferences" secondary onPress={()=>setDialog('alerts')}/>}<Button label="Help" secondary onPress={()=>setDialog('help')}/><Button label="Refresh" secondary onPress={()=>{setDialog(null);void client.reconcile().catch(()=>undefined);}}/>{onShareCode&&<Button label="Share room code" secondary onPress={()=>{setDialog(null);onShareCode();}}/>}<Button label="Match details" secondary onPress={()=>setDialog('details')}/>{onExit&&<Button label="All games" secondary onPress={onExit}/>}<Button label="Back to offline game" secondary onPress={onLeave}/></>:dialog==='actions'?<>{hostControl}{serverNotices.historyButton}<Copy>{guidance}</Copy>{actionControls}</>
      :dialog==='help'?<CaptureHelp/>
      :dialog==='details'?<><CaptureDetails mapId={state.mapId} territories={state.territories} players={state.players} selected={inspectedId} guidance={guidance} battle={battle?.detail}/>{controls.drawUnavailableReason==='computer-participants'&&<Copy>Draw agreements are available only when every active player is human. Computer players cannot consent.</Copy>}{initialSetup&&actor&&<Copy>Finish starting troop setup before resigning. You can leave this screen and resume setup later.</Copy>}{resignAvailable&&state.phase!=='occupy'&&<Button label="Resign player" secondary disabled={!connected||!!pending} onPress={()=>setDialog('resign')}/>}</>
      :dialog==='draw'?<><Copy>{drawOffer?`Player ${state.players.findIndex(player=>player.actorId===drawOffer.actorId)+1} offered a draw. ${drawProgress}.`:'Offer to end this match as a draw. Every active human player must accept; any decline keeps the match going.'}</Copy>
        {controlAvailable('draw.offer')&&<Button label="Confirm draw offer" disabled={!canControl} onPress={()=>sendLifecycle('draw.offer')}/>}
        {controlAvailable('draw.accept')&&<Button label="Accept draw" disabled={!canControl} onPress={()=>sendLifecycle('draw.accept')}/>}
        {controlAvailable('draw.decline')&&<Button label="Decline draw" secondary disabled={!canControl} onPress={()=>sendLifecycle('draw.decline')}/>}
      </>
      :dialog==='cards'&&actor?<><Copy>{hand.length} cards · {!ownTradePhase?'Trade on your turn.':hand.length>=5?'Trade before deployment.':'Trading is optional.'}</Copy>
        <Copy testID="capture-trade-reward" accessibilityLiveRegion="polite">{`Next trade: +${captureTradeReward(state.tradeCount)} troops to deploy.`}</Copy>
        <Copy testID="capture-trade-bonus" accessibilityLiveRegion="polite">{!ownTradePhase?'A matching territory can receive +2 troops, if available on your turn.':!isCaptureTradeSet(chosen)?'Select a valid set of three cards.':!state.cardBonusAvailable?'No territory bonus: already received this turn.':ownedBonusMatches.length===0?'No territory bonus: no owned match.':bonusMatches.length===0?'Territory bonus unavailable: matching territories cannot hold +2 troops.':chosenBonus&&bonusMatches.includes(chosenBonus)?`Separate territory bonus: +2 troops directly to ${territoryName(chosenBonus)}, not the reinforcement pool.`:'Choose a matching territory for +2 troops (not the deployment pool).'}</Copy><View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{hand.map(card=>{const name=card.territoryId?getCaptureMap(state.mapId).territories.find(territory=>territory.id===card.territoryId)?.name:null;return <View key={card.id} style={{width:'48%',flexGrow:1}}><CaptureCardChoice compact symbol={card.symbol} name={name??'Wild'} selected={selectedCards.includes(card.id)} onPress={()=>{setBonusTerritory(null);setSelectedCards(value=>value.includes(card.id)?value.filter(id=>id!==card.id):value.length<3?[...value,card.id]:value);}}/></View>;})}</View>
        {bonusMatches.length>1&&<><Copy>Choose one territory for the +2 bonus.</Copy>{bonusMatches.map(id=><Button key={id} label={`${bonusTerritory===id?'✓ ':''}${getCaptureMap(state.mapId).territories.find(territory=>territory.id===id)?.name??'Territory'}`} secondary={bonusTerritory!==id} onPress={()=>setBonusTerritory(id)}/>)}</>}
        {isCaptureTradeSet(chosen)&&!validTrade&&<Copy accessibilityLiveRegion="polite">This set is not available for trade now. Check the phase, or choose a set whose required territory bonus fits.</Copy>}
        <Button label="Trade selected" disabled={!canAct||state.phase!=='trade'||!validTrade} onPress={()=>send({type:'trade',cardIds:selectedCards,bonusTerritoryId:chosenBonus??null})}/></>
      :dialog==='cards'?null
      :dialog==='resign'?<><Copy>Your territories become neutral and this player is eliminated. Leaving the screen does not resign.</Copy><Button label="Confirm resignation" disabled={!canControl||!resignAvailable} onPress={()=>{setDialog(null);sendLifecycle('resign');}}/></>
      :dialog==='leave'?<><Copy>{watching?'Only your viewer access will be removed. The players and match won’t change. You’ll need a valid room code to watch again.':'This removes your room membership. If you host, another eligible player becomes host. It is separate from closing this screen.'}</Copy><Button label={watching?'Confirm stop watching':'Confirm leave room'} disabled={!!pending||!!operation} onPress={leaveRoom}/></>
      :dialog.type==='claim-territory'||dialog.type==='reinforce-start'?<><Copy>{dialog.type==='claim-territory'?`Claim ${territoryName(dialog.territoryId)} with one starting troop.`:`Place one starting troop in ${territoryName(dialog.territoryId)}.`} The next player chooses after you confirm.</Copy><Button label={dialog.type==='claim-territory'?'Confirm territory claim':'Confirm starting troop'} disabled={!canAct||!validAction({type:dialog.type,territoryId:dialog.territoryId})} onPress={()=>send({type:dialog.type,territoryId:dialog.territoryId})}/></>
      :dialog.type==='place-capital'?<><Copy>Choose {territoryName(dialog.territoryId)} as your permanent capital. It cannot move.</Copy><Button label="Confirm capital" disabled={!canAct||!validAction({type:'place-capital',territoryId:dialog.territoryId})} onPress={()=>send({type:'place-capital',territoryId:dialog.territoryId})}/></>:dialog.type==='place-commander'?<><Copy>Place a commander in {territoryName(dialog.territoryId)}. Only one commander may occupy a territory.</Copy><Button label="Confirm commander placement" disabled={!canAct||!validAction({type:'place-commander',territoryId:dialog.territoryId})} onPress={()=>send({type:'place-commander',territoryId:dialog.territoryId})}/></>
      :dialog.type==='deploy'?<CaptureAmount label="troops" context={`Deploy to ${territoryName(dialog.territoryId)}. ${state.reinforcements} reinforcements remain.`} disabled={!canAct||!validAction({type:'deploy',territoryId:dialog.territoryId,troops:dialog.amount})} disabledReason={guidance} min={1} max={Math.min(state.reinforcements,CAPTURE_MAX_TROOPS-(state.territories[dialog.territoryId]?.troops??CAPTURE_MAX_TROOPS))} value={dialog.amount} setValue={amount=>setDialog({...dialog,amount})} onConfirm={()=>send({type:'deploy',territoryId:dialog.territoryId,troops:dialog.amount})}/>
      :dialog.type==='occupy'?(state.pendingOccupation?<CaptureAmount label="troops" context={`Occupy ${territoryName(state.pendingOccupation.to)} from ${territoryName(state.pendingOccupation.from)}. Leave at least one troop behind.`} disabled={!canAct||!validAction({type:'occupy',troops:dialog.amount})} disabledReason={guidance} min={state.pendingOccupation.minimum} max={state.pendingOccupation.maximum} value={dialog.amount} setValue={amount=>setDialog({...dialog,amount})} onConfirm={()=>send({type:'occupy',troops:dialog.amount})}/>:<Copy>The occupation is no longer pending. Close this dialog to refresh the controls.</Copy>)
      :dialog.type==='attack'?<>{state.customRules?.tacticalDeck&&<CaptureTacticalChoice cards={tacticalCards} allowedIds={tacticalCards.filter(card=>card.type==='critical-hit'||card.type==='ambush'&&(state.territories[dialog.from]?.troops??CAPTURE_MAX_TROOPS)<=CAPTURE_MAX_TROOPS-2).map(card=>card.id)} selected={dialog.tacticalCardIds??[]} onChange={tacticalCardIds=>setDialog({...dialog,tacticalCardIds,amount:Math.min(dialog.amount,Math.min(3,(attackHint?.sources.find(source=>source.id===dialog.from)?.maxDice??1)+(tacticalCards.some(card=>card.type==='ambush'&&tacticalCardIds.includes(card.id))?2:0)))})} disabled={!canAct}/>}<CaptureAmount label="dice" context={`Attack ${territoryName(dialog.to)} from ${territoryName(dialog.from)}. Defender wins ties.`} disabled={!canAct||!validAction({type:'attack',from:dialog.from,to:dialog.to,dice:dialog.amount,...(dialog.tacticalCardIds?.length?{tacticalCardIds:dialog.tacticalCardIds}:{})})} disabledReason={guidance} min={1} max={Math.min(3,(attackHint?.sources.find(source=>source.id===dialog.from)?.maxDice??1)+(tacticalCards.some(card=>card.type==='ambush'&&dialog.tacticalCardIds?.includes(card.id))?2:0))} value={dialog.amount} setValue={amount=>setDialog({...dialog,amount})} onConfirm={()=>send({type:'attack',from:dialog.from,to:dialog.to,dice:dialog.amount,...(dialog.tacticalCardIds?.length?{tacticalCardIds:dialog.tacticalCardIds}:{})})}/></>
      :<>{state.territories[dialog.from]?.commander&&<><Switch accessibilityLabel="Move commander with fortification" value={dialog.moveCommander===true} disabled={!canAct} onValueChange={value=>setDialog({...dialog,moveCommander:value})}/><Copy>{state.territories[dialog.to]?.commander?'Destination already has a commander. Leave this commander behind.':dialog.moveCommander?'Commander will move with these troops.':'Commander stays behind.'}</Copy></>}<CaptureAmount label="troops" context={`Move from ${territoryName(dialog.from)} to ${territoryName(dialog.to)}. Leave one troop behind; this move ends your turn.`} disabled={!canAct||!validAction({type:'fortify',from:dialog.from,to:dialog.to,troops:dialog.amount,...(dialog.moveCommander?{moveCommander:true}:{})})} disabledReason={guidance} min={1} max={Math.min((state.territories[dialog.from]?.troops??1)-1,CAPTURE_MAX_TROOPS-(state.territories[dialog.to]?.troops??CAPTURE_MAX_TROOPS))} value={dialog.amount} setValue={amount=>setDialog({...dialog,amount})} onConfirm={()=>send({type:'fortify',from:dialog.from,to:dialog.to,troops:dialog.amount,...(dialog.moveCommander?{moveCommander:true}:{})})}/></>}
    </CaptureDialogView>}
    {historyDetails&&!dialog&&!externalDialogOpen&&<CaptureHistoryPanel history={history} mapId={state.mapId} players={state.players.map(player=>player.actorId)} selector={historyDetails} onClose={()=>setHistoryDetails(null)}/>}
    {turnNotice.visible&&<CaptureTurnNotice playerNumber={viewerIndex+1} color={CAPTURE_SEAT_COLORS[viewerIndex]??'#276f65'} detail={guidance} onClose={turnNotice.dismiss}/>}
  </View></CapturePlayerTheme>;
}

const captureStyles=StyleSheet.create({screen:{flex:1,minHeight:0,gap:8,backgroundColor:'#e8dfc7'},body:{flex:1,minHeight:0,gap:8},bodyCompact:{flexDirection:'row'},panelCompact:{width:240,maxWidth:'42%',alignSelf:'stretch'},header:{flexDirection:'row',alignItems:'center',gap:8},title:{fontSize:20,lineHeight:25,fontWeight:'900',color:'#24302b'},detail:{fontSize:14,lineHeight:18,fontWeight:'800',color:'#24302b'},hint:{fontSize:12,lineHeight:16,color:'#44524d'},status:{fontSize:13,lineHeight:17,fontWeight:'700',color:'#44524d'},panel:{flexDirection:'row',flexWrap:'wrap',gap:6,padding:7,borderWidth:1,borderColor:'#24302b',borderRadius:12,backgroundColor:'#e8dfc7'},amountInput:{minHeight:48,borderWidth:2,borderColor:'#24302b',borderRadius:10,paddingHorizontal:12,fontSize:20,fontWeight:'800',color:'#24302b',backgroundColor:'#fffaf0'}});
