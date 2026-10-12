import { analyzeChess, createChess, moveChess } from '../games/chess/engine';
import type { ClientSnapshot, Json, MatchView, SupportedGameId } from '@little-game-hub/multiplayer-client';

const SERVER={protocolVersion:1 as const,serverId:`lgh_${'F'.repeat(43)}`,serverName:'Family room server',certificatePin:`sha256/${'A'.repeat(43)}=`,games:[]};
const PLAYER='11111111-1111-4111-8111-111111111111',GUEST='22222222-2222-4222-8222-222222222222',ROOM='33333333-3333-4333-8333-333333333333',MATCH='44444444-4444-4444-8444-444444444444';
const base=(gameId:SupportedGameId):ClientSnapshot=>({stage:'home',connectivity:'connected',gameId,server:SERVER,identity:{playerId:PLAYER,displayName:'Alex'},matches:[],room:null,roomCode:null,match:null,pending:null,notice:null,error:null});
function chessMatch():MatchView {const position=moveChess(moveChess(createChess(),{from:'e2',to:'e4'}),{from:'e7',to:'e5'});const view=analyzeChess(position);return {matchId:MATCH,gameId:'chess.casual.v1',revision:2,lifecycle:'active',viewer:{kind:'actor',actorId:'seat_1'},state:{board:view.board,turnActorId:'seat_1',inCheck:view.inCheck,status:view.status,lastMove:view.lastMove} as unknown as Json,phase:{id:'move',eligibleActors:['seat_1'],pendingActors:[]},availableActions:view.legalMoves as unknown as Json[],outcome:{status:'ongoing',eliminatedActors:[]},events:[{revision:1,ordinal:0,event:{type:'move',actorId:'seat_1',from:'e2',to:'e4'}},{revision:2,ordinal:0,event:{type:'move',actorId:'seat_2',from:'e7',to:'e5'}}],reconciliation:{requestedRevision:0,currentRevision:2,completeEventWindow:true}};}
function checkersMatch():MatchView {const board:Array<Json>=Array.from({length:64},()=>null);board[24]={color:'black',king:false};board[17]={color:'red',king:false};board[5]={color:'red',king:false};return {matchId:MATCH,gameId:'checkers.american.v1',revision:12,lifecycle:'active',viewer:{kind:'actor',actorId:'seat_1'},state:{board,turnActorId:'seat_1',forcedFrom:24,status:'playing',completedTurns:8,noProgressTurns:0,lastTurn:[{from:42,to:24,capture:33}]} as Json,phase:{id:'forced-continuation',eligibleActors:['seat_1'],pendingActors:['seat_1']},availableActions:[{from:24,to:10,capture:17}],outcome:{status:'ongoing',eliminatedActors:[]},events:[{revision:12,ordinal:0,event:{type:'move',actorId:'seat_1',from:42,to:24,capture:33,continues:true}}],reconciliation:{requestedRevision:11,currentRevision:12,completeEventWindow:true}};}

export function screenshotFixture():{gameId:SupportedGameId;snapshot:ClientSnapshot}|null {
  if(process.env.EXPO_PUBLIC_LGH_SCREENSHOT_FIXTURES!=='1'||typeof globalThis.location==='undefined')return null;
  const name=new URLSearchParams(globalThis.location.search).get('lanFixture');
  if(!name)return null;
  if(name==='setup')return {gameId:'chess.casual.v1',snapshot:{...base('chess.casual.v1'),stage:'setup',connectivity:'offline',server:null,identity:null}};
  if(name==='pairing')return {gameId:'chess.casual.v1',snapshot:{...base('chess.casual.v1'),stage:'pairing-required',identity:null,error:'Enter the one-time pairing code shown by the server operator.'}};
  if(name==='lobby')return {gameId:'checkers.american.v1',snapshot:{...base('checkers.american.v1'),stage:'lobby',roomCode:'FAMILY7K2Q',room:{id:ROOM,gameId:'checkers.american.v1',status:'lobby',hostPlayerId:PLAYER,minSeats:2,maxSeats:2,members:[{playerId:PLAYER,displayName:'Alex',role:'host',ready:true,seatIndex:0,actorId:'seat_1'},{playerId:GUEST,displayName:'Sam',role:'member',ready:false,seatIndex:1,actorId:'seat_2'}]}}};
  if(name==='chess')return {gameId:'chess.casual.v1',snapshot:{...base('chess.casual.v1'),stage:'match',match:chessMatch()}};
  if(name==='checkers')return {gameId:'checkers.american.v1',snapshot:{...base('checkers.american.v1'),stage:'match',match:checkersMatch()}};
  if(name==='reconnect')return {gameId:'chess.casual.v1',snapshot:{...base('chess.casual.v1'),stage:'match',connectivity:'reconnecting',match:chessMatch(),pending:{commandId:'cmd_fixture',matchId:MATCH,expectedRevision:2,action:{type:'move',from:'g1',to:'f3'},state:'uncertain'},error:'The move result is uncertain. Reconnect or retry the same move safely.'}};
  return null;
}
