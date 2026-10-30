import type { GameModule, GameViewer, JsonValue, VersionedGameState } from '@little-game-hub/game-core';
import { chooseCaptureAiAction, CAPTURE_AI_BUDGETS } from './ai.js';
import {
  applyCaptureAction,
  availableCaptureActions,
  captureOutcome,
  captureCommanderPlacementRemaining,
  capturePublicPlayerStats,
  createCaptureGame,
  currentCaptureActor,
  resignCapturePlayer,
  validateCaptureState,
} from './engine.js';
import type {
  CaptureAction,
  CaptureActionHint,
  CaptureAiLevel,
  CaptureEvent,
  CaptureProjection,
  CaptureSettings,
  CaptureState,
} from './types.js';

export const CAPTURE_GLOBE_GAME_ID='capture-globe.conquest.v1' as const;
function object(value:unknown):value is Record<string,unknown>{return typeof value==='object'&&value!==null&&!Array.isArray(value);}

export const captureGlobeGameModule:GameModule<
  typeof CAPTURE_GLOBE_GAME_ID,CaptureState,CaptureSettings,string,CaptureAction,CaptureActionHint,CaptureEvent,CaptureProjection,JsonValue,
  CaptureState['phase'],never,string,JsonValue
> & {
  applyResignation:typeof resignCapturePlayer;
  isActorActive(state:CaptureState,actorId:string):boolean;
  chooseComputerAction(state:CaptureState,actorId:string,level:CaptureAiLevel):CaptureAction|null;
  computerActionBudget(level:CaptureAiLevel):number;
}={
  manifest:{gameId:CAPTURE_GLOBE_GAME_ID,moduleVersion:'1.0.0',rulesVersion:'conquest-1',stateSchemaVersion:'1',playerCount:{min:2,max:8},spectatorPolicy:'allowed',
    clientCapabilities:['capture-capital-cities-v1','capture-forced-march-v1','capture-tactical-deck-v1','capture-classic-setup-v1','capture-commanders-v1','capture-shattered-reaches-v2','capture-earth-classic-v1','capture-map','capture-conquest-v1','private-hands','computer-seats','module-resignation','server-seeded-rng']},
  migrations:[],
  createGame:createCaptureGame,
  deserializeState(candidate){
    if(!object(candidate)||candidate.gameId!==CAPTURE_GLOBE_GAME_ID||candidate.rulesVersion!=='conquest-1'||candidate.stateSchemaVersion!=='1'||!('data'in candidate))return{valid:false,issues:[{code:'unsupported-capture-envelope'}]};
    return validateCaptureState(candidate.data);
  },
  serializeState(state):VersionedGameState<typeof CAPTURE_GLOBE_GAME_ID,JsonValue>{return{gameId:CAPTURE_GLOBE_GAME_ID,rulesVersion:'conquest-1',stateSchemaVersion:'1',data:JSON.parse(JSON.stringify(state)) as JsonValue};},
  validateState:validateCaptureState,
  getPhase(state){const actor=currentCaptureActor(state);return{id:state.phase,eligibleActors:actor?[actor]:[],pendingActors:(state.phase==='capital-setup'||state.phase==='defend'||state.phase==='occupy'||state.phase==='setup-claim'||state.phase==='setup-reinforce'||state.phase==='commander-setup'||state.phase==='commander-replace')&&actor?[actor]:[]};},
  availableActions:availableCaptureActions,
  applyAction:applyCaptureAction,
  projectState(state,viewer:GameViewer<string>):CaptureProjection{
    return{mapId:state.mapId,...(state.capitals?{capitals:{...state.capitals}}:{}),...(state.tacticalDeckVersion===2?{tacticalDeckVersion:2,forcedMarchUsedThisTurn:state.forcedMarchUsedThisTurn===true}:{}),...(state.customRules?.tacticalDeck?{tacticalHand:viewer.kind==='actor'?(state.players.find(p=>p.actorId===viewer.actorId)?.tacticalCards??[]).map(c=>({...c})):[]}:{}),...(state.pendingBattle?{pendingBattle:{...state.pendingBattle,attackerCardTypes:[...state.pendingBattle.attackerCardTypes]}}:{}),...((state.customRules?.capitalCities||state.customRules?.commanders||state.customRules?.classicSetup||state.customRules?.tacticalDeck)?{customRules:{...state.customRules}}:{}),...(state.initialSetup?{initialTroopsRemaining:{...state.initialSetup.remainingTroops}}:{}),...((state.phase==='commander-setup'||state.phase==='commander-replace')?{commanderPlacementRemaining:captureCommanderPlacementRemaining(state)}:{}),turnActorId:currentCaptureActor(state),phase:state.phase,reinforcements:state.reinforcements,pendingOccupation:state.pendingOccupation?{...state.pendingOccupation}:null,
      territories:Object.fromEntries(Object.entries(state.territories).map(([id,territory])=>[id,{...territory}])),players:capturePublicPlayerStats(state),
      hand:viewer.kind==='actor'?state.players.find(player=>player.actorId===viewer.actorId)?.cards.map(card=>({...card}))??[]:[],tradeCount:state.tradeCount,turnNumber:state.turnNumber,
      winner:state.winner,conqueredThisTurn:state.conqueredThisTurn,cardBonusAvailable:state.cardBonusesThisTurn===0};
  },
  projectEvent(event,viewer){
    if(event.type==='tactical.drawn')return viewer.kind==='actor'&&viewer.actorId===event.actorId?{...event,card:{...event.card}}:{type:'tactical.drawn',actorId:event.actorId};
    if(event.type==='card.drawn')return viewer.kind==='actor'&&viewer.actorId===event.actorId?{...event,card:{...event.card}}:{type:'card.drawn',actorId:event.actorId};
    return JSON.parse(JSON.stringify(event)) as JsonValue;
  },
  getOutcome:captureOutcome,
  applyResignation:resignCapturePlayer,
  isActorActive(state,actorId){return state.players.some(player=>player.actorId===actorId&&!player.eliminated);},
  chooseComputerAction(state,actorId,level){return chooseCaptureAiAction(state,actorId,level,CAPTURE_AI_BUDGETS[level])?.action??null;},
  computerActionBudget(level){return CAPTURE_AI_BUDGETS[level].maxTurnActions;},
};
