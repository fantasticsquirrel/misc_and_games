import { availableCaptureActions, CAPTURE_MAX_TROOPS, getCaptureMap, type CaptureState, type CaptureActionHint } from '@little-game-hub/game-capture-globe';

type CueState=CaptureState | (Pick<CaptureState,'mapId'|'phase'|'territories'|'pendingOccupation'> & {turnActorId:string|null});
function cueActions(state:CueState,actorId:string,hints?:readonly CaptureActionHint[]):readonly CaptureActionHint[]{
  if('turnActorId' in state)return state.turnActorId===actorId?hints??[]:[];
  return availableCaptureActions(state,actorId);
}

/** UI-only cues: action hints retain the engine's turn, phase and resource guards. */
export function captureLegalTargets(state:CueState,actorId:string|null,source:string|null,hints?:readonly CaptureActionHint[]):string[]{
  if(!actorId||!source)return[];
  const actions=cueActions(state,actorId,hints),from=state.territories[source];
  if(!from||from.owner!==actorId||from.troops<=1)return[];
  if(state.phase==='attack')return [...(actions.find(action=>action.type==='attack')?.sources.find(item=>item.id===source)?.targets??[])];
  if(state.phase!=='fortify'||!actions.some(action=>action.type==='fortify'&&action.territoryIds.includes(source)))return[];
  const definitions=new Map(getCaptureMap(state.mapId).territories.map(territory=>[territory.id,territory]));
  const seen=new Set([source]),queue=[source];
  for(let index=0;index<queue.length;index++)for(const id of definitions.get(queue[index]!)?.adjacent??[]){
    if(!seen.has(id)&&state.territories[id]?.owner===actorId){seen.add(id);queue.push(id);}
  }
  return queue.filter(id=>id!==source&&state.territories[id]!.troops<CAPTURE_MAX_TROOPS);
}
export type CaptureTroopProposal={type:'deploy';territoryId:string;amount:number}|{type:'occupy';amount:number};
/** Resulting counts only; never mutate state or commit an action. Reject stale/invalid proposals. */
export function captureTroopPreviews(state:CueState,actorId:string|null,proposal:CaptureTroopProposal|null,hints?:readonly CaptureActionHint[]):Readonly<Record<string,number>>{
  if(!actorId||!proposal||!Number.isSafeInteger(proposal.amount)||proposal.amount<1)return{};
  const actions=cueActions(state,actorId,hints);
  if(proposal.type==='deploy'){
    if(state.phase!=='deploy')return{};
    const hint=actions.find(action=>action.type==='deploy'),territory=state.territories[proposal.territoryId];
    if(!hint?.territoryIds.includes(proposal.territoryId)||!territory||territory.owner!==actorId||proposal.amount>hint.remaining||territory.troops+proposal.amount>CAPTURE_MAX_TROOPS)return{};
    return{[proposal.territoryId]:territory.troops+proposal.amount};
  }
  if(state.phase!=='occupy')return{};
  const hint=actions.find(action=>action.type==='occupy'),pending=state.pendingOccupation;
  if(!hint||!pending||proposal.amount<hint.minimum||proposal.amount>hint.maximum)return{};
  const source=state.territories[pending.from];
  if(!source||source.owner!==actorId||source.troops-proposal.amount<1)return{};
  return{[pending.from]:source.troops-proposal.amount,[pending.to]:proposal.amount};
}
