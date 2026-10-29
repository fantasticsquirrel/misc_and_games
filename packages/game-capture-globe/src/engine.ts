import type { ApplyActionContext, CreateGameContext, GameOutcome, RandomSource, StateValidation } from '@little-game-hub/game-core';
import { getCaptureMap } from './maps.js';
import { CAPTURE_AI_PERSONALITIES, createCaptureAiPersonalities } from './personality.js';
import type {
  CaptureAction,
  CaptureAiPersonality,
  CaptureActionHint,
  CaptureCard,
  CaptureEvent,
  CaptureMapId,
  CapturePlayer,
  CaptureSettings,
  CaptureState,
  CaptureSymbol,
  CaptureTerritoryState,
} from './types.js';

export const CAPTURE_NEUTRAL_ACTOR = 'neutral-buffer';
export const CAPTURE_MAX_TROOPS = 1_000_000;
export const CAPTURE_MAX_TRADE_COUNT = 1_000_000;
export const CAPTURE_TRADE_REWARDS = [4,6,8,10,12,15] as const;
export const CAPTURE_INITIAL_TROOPS: Readonly<Record<number,number>> = {
  2:40, 3:35, 4:30, 5:25, 6:20, 7:20, 8:18,
};

const ACTOR=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const MAP_IDS:readonly CaptureMapId[]=['earth-classic-v1','globe','archipelago','ringlands','ringlands-v2','ringlands-v3','meridian-reach-v1','shattered-reaches-v1','shattered-reaches-v2'];
const SYMBOLS:readonly CaptureSymbol[]=['chevron','diamond','circle','wild'];
const PHASES= ['trade','deploy','attack','occupy','fortify','completed'] as const;

function object(value:unknown):value is Record<string,unknown>{return typeof value==='object'&&value!==null&&!Array.isArray(value);}
function integer(value:unknown,min:number,max:number):value is number{return Number.isSafeInteger(value)&&Number(value)>=min&&Number(value)<=max;}
function exact(value:Record<string,unknown>,fields:readonly string[]):boolean{return Object.keys(value).every(key=>fields.includes(key))&&fields.every(key=>key in value);}

function nextWord(value:number):number{
  let x=value>>>0;if(x===0)x=0x9e3779b9;
  x^=x<<13;x^=x>>>17;x^=x<<5;return x>>>0;
}
/** Offline seeds remain reproducible; authoritative LAN draws never reduce secure entropy to a 32-bit stream. */
function trustedRandom(context:{readonly random:RandomSource}):RandomSource|undefined{return context.random.cryptographic===true?context.random:undefined;}
function randomIndex(random:RandomSource|undefined,maxExclusive:number,fallback:number):number{
  const value=random?random.integer(maxExclusive):fallback%maxExclusive;
  if(!integer(value,0,maxExclusive-1))throw new Error('Invalid Capture random result');
  return value;
}
function drawInt(state:CaptureState,maxExclusive:number,random?:RandomSource):[CaptureState,number]{
  const word=nextWord(state.rngState);
  return [{...state,rngState:word,rngDraws:state.rngDraws+1},randomIndex(random,maxExclusive,word)];
}
function shuffle<T>(items:readonly T[],seed:number,random?:RandomSource):{items:T[];seed:number;draws:number}{
  const result=[...items];let word=seed>>>0||0x9e3779b9,draws=0;
  for(let index=result.length-1;index>0;index-=1){word=nextWord(word);draws+=1;const chosen=randomIndex(random,index+1,word);[result[index],result[chosen]]=[result[chosen]!,result[index]!];}
  return {items:result,seed:word,draws};
}

export function captureCards(mapId:CaptureMapId):CaptureCard[]{
  const map=getCaptureMap(mapId);
  const cards=map.territories.map((territory,index):CaptureCard=>({id:index,territoryId:territory.id,symbol:['chevron','diamond','circle'][index%3] as CaptureSymbol}));
  cards.push({id:map.territories.length,territoryId:null,symbol:'wild'},{id:map.territories.length+1,territoryId:null,symbol:'wild'});
  return cards;
}

function settingsValid(settings:unknown):settings is CaptureSettings{
  if(!object(settings)||Object.keys(settings).some(key=>!['mapId','firstSeatIndex','seed'].includes(key)))return false;
  if(settings.mapId!==undefined&&!MAP_IDS.includes(settings.mapId as CaptureMapId))return false;
  if(settings.firstSeatIndex!==undefined&&!integer(settings.firstSeatIndex,0,7))return false;
  return settings.seed===undefined||integer(settings.seed,1,0xffffffff);
}

function territoryCounts(state:CaptureState):Map<string,number>{
  const counts=new Map(state.players.map(player=>[player.actorId,0]));
  for(const territory of Object.values(state.territories))if(counts.has(territory.owner))counts.set(territory.owner,counts.get(territory.owner)!+1);
  return counts;
}
function troopCount(state:CaptureState,actorId:string):number{return Object.values(state.territories).reduce((sum,territory)=>sum+(territory.owner===actorId?territory.troops:0),0);}
function playerIndex(state:CaptureState,actorId:string):number{return state.players.findIndex(player=>player.actorId===actorId);}
export function currentCaptureActor(state:CaptureState):string|null{return state.phase==='completed'?null:state.players[state.turnIndex]?.actorId??null;}

export function reinforcementFor(state:CaptureState,actorId:string):number{
  const map=getCaptureMap(state.mapId),counts=territoryCounts(state);
  let total=Math.max(3,Math.floor((counts.get(actorId)??0)/3));
  for(const region of map.regions)if(region.territoryIds.every(id=>state.territories[id]?.owner===actorId))total+=region.bonus;
  return total;
}

function beginTurn(state:CaptureState,index:number,turnNumber=state.turnNumber):CaptureState{
  const actor=state.players[index]!;
  return {...state,turnIndex:index,phase:'trade',resumePhase:null,reinforcements:reinforcementFor(state,actor.actorId),pendingOccupation:null,
    conqueredThisTurn:false,fortifiedThisTurn:false,cardBonusesThisTurn:0,turnNumber};
}

export function createCaptureGame(settings:CaptureSettings,seats:readonly string[],context:CreateGameContext):CaptureState{
  if(!settingsValid(settings)||seats.length<2||seats.length>8||new Set(seats).size!==seats.length||seats.some(seat=>!ACTOR.test(seat)||seat===CAPTURE_NEUTRAL_ACTOR))throw new Error('Invalid Capture the Globe setup');
  // Omitted map IDs in historical LAN rooms/rematches still mean the immutable legacy board.
  const mapId=settings.mapId??'globe',map=getCaptureMap(mapId),random=trustedRandom(context);
  const seed=(settings.seed??(context.random.integer(0xffffffff)+1))>>>0;
  const first=(settings.firstSeatIndex??0)%seats.length;
  const shuffled=shuffle(map.territories.map(territory=>territory.id),seed,random);
  const owners:string[]=[];
  if(seats.length===2){
    for(let index=0;index<map.territories.length;index+=1)owners.push(index%3===2?CAPTURE_NEUTRAL_ACTOR:seats[(Math.floor(index/3)+first)%2]!);
  }else{
    for(let index=0;index<map.territories.length;index+=1)owners.push(seats[(index+first)%seats.length]!);
  }
  const territories:Record<string,CaptureTerritoryState>={};
  shuffled.items.forEach((id,index)=>{territories[id]={owner:owners[index]!,troops:1};});
  let rngState=shuffled.seed,rngDraws=shuffled.draws;
  for(const actorId of seats){
    const owned=Object.keys(territories).filter(id=>territories[id]!.owner===actorId);
    const extra=CAPTURE_INITIAL_TROOPS[seats.length]!-owned.length;
    for(let troop=0;troop<extra;troop+=1){rngState=nextWord(rngState);rngDraws+=1;const id=owned[randomIndex(random,owned.length,rngState)]!;const current=territories[id]!;territories[id]={owner:actorId,troops:current.troops+1};}
  }
  const cardShuffle=shuffle(captureCards(mapId),rngState,random);rngState=cardShuffle.seed;rngDraws+=cardShuffle.draws;
  const base:CaptureState={mapId,aiPersonalities:createCaptureAiPersonalities(mapId,seats,seed),players:seats.map(actorId=>({actorId,eliminated:false,cards:[]})),territories,turnIndex:first,phase:'trade',resumePhase:null,
    reinforcements:0,pendingOccupation:null,conqueredThisTurn:false,fortifiedThisTurn:false,tradeCount:0,cardBonusesThisTurn:0,deck:cardShuffle.items,discard:[],rngState,rngDraws,turnNumber:1,winner:null,resignedActors:[]};
  return beginTurn(base,first,1);
}

function validCard(value:unknown,mapId:CaptureMapId):value is CaptureCard{
  if(!object(value)||!exact(value,['id','territoryId','symbol'])||!integer(value.id,0,getCaptureMap(mapId).territories.length+1)||!SYMBOLS.includes(value.symbol as CaptureSymbol))return false;
  const canonical=captureCards(mapId)[Number(value.id)];
  return !!canonical&&value.territoryId===canonical.territoryId&&value.symbol===canonical.symbol;
}
function cloneCard(card:CaptureCard):CaptureCard{return {...card};}
function cloneState(state:CaptureState):CaptureState{return {
  ...state,aiPersonalities:{...(state.aiPersonalities??createCaptureAiPersonalities(state.mapId,state.players.map(player=>player.actorId)))},players:state.players.map(player=>({...player,cards:player.cards.map(cloneCard)})),
  territories:Object.fromEntries(Object.entries(state.territories).map(([id,territory])=>[id,{...territory}])),
  pendingOccupation:state.pendingOccupation?{...state.pendingOccupation}:null,deck:state.deck.map(cloneCard),discard:state.discard.map(cloneCard),resignedActors:[...state.resignedActors],
};}

export function validateCaptureState(candidate:unknown):StateValidation<CaptureState>{
  if(!object(candidate)||!MAP_IDS.includes(candidate.mapId as CaptureMapId)||!Array.isArray(candidate.players)||candidate.players.length<2||candidate.players.length>8
    ||!object(candidate.territories)||!integer(candidate.turnIndex,0,candidate.players.length-1)||!PHASES.includes(candidate.phase as typeof PHASES[number])
    ||!(candidate.resumePhase===null||candidate.resumePhase==='attack')||!integer(candidate.reinforcements,0,1_000_000)||typeof candidate.conqueredThisTurn!=='boolean'
    ||typeof candidate.fortifiedThisTurn!=='boolean'||!integer(candidate.tradeCount,0,1_000_000)||!integer(candidate.cardBonusesThisTurn,0,1)||!Array.isArray(candidate.deck)||!Array.isArray(candidate.discard)
    ||!integer(candidate.rngState,0,0xffffffff)||!integer(candidate.rngDraws,0,Number.MAX_SAFE_INTEGER)||!integer(candidate.turnNumber,1,Number.MAX_SAFE_INTEGER)
    ||!(candidate.winner===null||(typeof candidate.winner==='string'&&ACTOR.test(candidate.winner)))||!Array.isArray(candidate.resignedActors))return{valid:false,issues:[{code:'invalid-capture-state'}]};
  const mapId=candidate.mapId as CaptureMapId,map=getCaptureMap(mapId),actorIds:string[]=[];
  const players:CapturePlayer[]=[];
  for(const value of candidate.players){
    if(!object(value)||!exact(value,['actorId','eliminated','cards'])||typeof value.actorId!=='string'||!ACTOR.test(value.actorId)||value.actorId===CAPTURE_NEUTRAL_ACTOR
      ||actorIds.includes(value.actorId)||typeof value.eliminated!=='boolean'||!Array.isArray(value.cards)||!value.cards.every(card=>validCard(card,mapId)))return{valid:false,issues:[{code:'invalid-capture-player'}]};
    actorIds.push(value.actorId);players.push({actorId:value.actorId,eliminated:value.eliminated,cards:value.cards.map(cloneCard)});
  }
  // An absent field is a schema-1 legacy save; a present partial/invalid field is corruption.
  let aiPersonalities:Readonly<Record<string,CaptureAiPersonality>>;
  if(!('aiPersonalities' in candidate))aiPersonalities=createCaptureAiPersonalities(mapId,actorIds);
  else {
    const values=candidate.aiPersonalities;
    if(!object(values)||Object.keys(values).length!==actorIds.length||Object.keys(values).some(actor=>!actorIds.includes(actor))
      ||actorIds.some(actor=>!Object.prototype.hasOwnProperty.call(values,actor)||!CAPTURE_AI_PERSONALITIES.includes(values[actor] as CaptureAiPersonality)))return{valid:false,issues:[{code:'invalid-capture-personalities'}]};
    aiPersonalities=Object.fromEntries(actorIds.map(actor=>[actor,values[actor] as CaptureAiPersonality]));
  }
  if(candidate.winner!==null&&!actorIds.includes(candidate.winner as string))return{valid:false,issues:[{code:'invalid-capture-winner'}]};
  const territoryEntries=Object.entries(candidate.territories);
  if(territoryEntries.length!==map.territories.length||territoryEntries.some(([id])=>!map.territories.some(territory=>territory.id===id)))return{valid:false,issues:[{code:'invalid-capture-territories'}]};
  const territories:Record<string,CaptureTerritoryState>={};
  for(const [id,value] of territoryEntries){
    const pendingDestination=candidate.phase==='occupy'&&object(candidate.pendingOccupation)&&candidate.pendingOccupation.to===id;
    if(!object(value)||!exact(value,['owner','troops'])||typeof value.owner!=='string'||(!actorIds.includes(value.owner)&&value.owner!==CAPTURE_NEUTRAL_ACTOR)
      ||!integer(value.troops,pendingDestination?0:1,1_000_000)||(value.troops===0&&!pendingDestination))return{valid:false,issues:[{code:'invalid-capture-territory'}]};
    territories[id]={owner:value.owner,troops:value.troops as number};
  }
  const pending=candidate.pendingOccupation;
  if(!(pending===null||(object(pending)&&exact(pending,['from','to','minimum','maximum'])&&typeof pending.from==='string'&&typeof pending.to==='string'
    &&map.territories.some(territory=>territory.id===pending.from)&&map.territories.some(territory=>territory.id===pending.to)
    &&integer(pending.minimum,1,1_000_000)&&integer(pending.maximum,pending.minimum as number,1_000_000))))return{valid:false,issues:[{code:'invalid-capture-occupation'}]};
  if((candidate.phase==='occupy')!==(pending!==null)||(candidate.phase==='completed')!==(candidate.winner!==null))return{valid:false,issues:[{code:'invalid-capture-phase'}]};
  if(!candidate.resignedActors.every(actor=>typeof actor==='string'&&actorIds.includes(actor))||new Set(candidate.resignedActors).size!==candidate.resignedActors.length)return{valid:false,issues:[{code:'invalid-capture-resignations'}]};
  const cards=[...players.flatMap(player=>player.cards),...candidate.deck,...candidate.discard];
  if(cards.length!==map.territories.length+2||!cards.every(card=>validCard(card,mapId))||new Set(cards.map(card=>(card as CaptureCard).id)).size!==map.territories.length+2)return{valid:false,issues:[{code:'invalid-capture-cards'}]};
  const state:CaptureState={mapId,aiPersonalities,players,territories,turnIndex:candidate.turnIndex as number,phase:candidate.phase as CaptureState['phase'],resumePhase:candidate.resumePhase as CaptureState['resumePhase'],
    reinforcements:candidate.reinforcements as number,pendingOccupation:pending===null?null:{from:pending.from as string,to:pending.to as string,minimum:pending.minimum as number,maximum:pending.maximum as number},
    conqueredThisTurn:candidate.conqueredThisTurn,fortifiedThisTurn:candidate.fortifiedThisTurn,tradeCount:candidate.tradeCount as number,cardBonusesThisTurn:candidate.cardBonusesThisTurn as number,
    deck:(candidate.deck as CaptureCard[]).map(cloneCard),discard:(candidate.discard as CaptureCard[]).map(cloneCard),rngState:candidate.rngState as number,rngDraws:candidate.rngDraws as number,
    turnNumber:candidate.turnNumber as number,winner:candidate.winner as string|null,resignedActors:[...(candidate.resignedActors as string[])],};
  const counts=territoryCounts(state);
  const survivors=players.filter(player=>!player.eliminated);
  if(players.some(player=>player.eliminated!==((counts.get(player.actorId)??0)===0)||(player.eliminated&&player.cards.length>0))
    ||state.resignedActors.some(actor=>!players.find(player=>player.actorId===actor)?.eliminated))return{valid:false,issues:[{code:'invalid-capture-elimination'}]};
  if(state.phase==='completed'){
    if(survivors.length!==1||survivors[0]!.actorId!==state.winner||players[state.turnIndex]!.actorId!==state.winner||state.pendingOccupation!==null||state.resumePhase!==null)return{valid:false,issues:[{code:'invalid-capture-winner'}]};
  }else{
    if(survivors.length<2||players[state.turnIndex]!.eliminated||state.winner!==null)return{valid:false,issues:[{code:'invalid-capture-lifecycle'}]};
    if(state.resumePhase==='attack'&&state.phase!=='trade'&&state.phase!=='deploy')return{valid:false,issues:[{code:'invalid-capture-resume'}]};
    if(state.resumePhase===null&&state.phase!=='trade'&&state.phase!=='deploy'&&state.reinforcements!==0)return{valid:false,issues:[{code:'invalid-capture-reinforcements'}]};
  }
  if(state.phase==='occupy'){
    const occupation=state.pendingOccupation!,from=state.territories[occupation.from]!,to=state.territories[occupation.to]!,definition=map.territories.find(territory=>territory.id===occupation.from)!;
    if(occupation.from===occupation.to||from.owner!==players[state.turnIndex]!.actorId||to.owner===from.owner||to.troops!==0||!definition.adjacent.includes(occupation.to)
      ||occupation.minimum>3||occupation.maximum!==from.troops-1||occupation.maximum<occupation.minimum
      ||Object.values(state.territories).filter(territory=>territory.troops===0).length!==1)return{valid:false,issues:[{code:'invalid-capture-occupation'}]};
  }else if(Object.values(state.territories).some(territory=>territory.troops===0))return{valid:false,issues:[{code:'invalid-capture-territory'}]};
  return{valid:true,state};
}

export function captureTradeReward(count:number):number{return count<CAPTURE_TRADE_REWARDS.length?CAPTURE_TRADE_REWARDS[count]!:15+(count-CAPTURE_TRADE_REWARDS.length+1)*5;}
export function isCaptureTradeSet(cards:readonly CaptureCard[]):boolean{
  if(cards.length!==3||new Set(cards.map(card=>card.id)).size!==3)return false;
  const wilds=cards.filter(card=>card.symbol==='wild').length,ordinary=cards.filter(card=>card.symbol!=='wild');
  if(wilds)return true;
  const unique=new Set(ordinary.map(card=>card.symbol));return unique.size===1||unique.size===3;
}
export function captureTradeSets(cards:readonly CaptureCard[]):readonly number[][]{
  const result:number[][]=[];
  for(let a=0;a<cards.length-2;a+=1)for(let b=a+1;b<cards.length-1;b+=1)for(let c=b+1;c<cards.length;c+=1){const set=[cards[a]!,cards[b]!,cards[c]!];if(isCaptureTradeSet(set))result.push(set.map(card=>card.id));}
  return result;
}

/** Trade choices which can be applied without exceeding the persisted numerical limits. */
export function availableCaptureTradeSets(state:CaptureState,actorId:string):readonly number[][]{
  const cards=state.players.find(player=>player.actorId===actorId)?.cards??[];
  if(state.tradeCount>=CAPTURE_MAX_TRADE_COUNT||state.reinforcements>CAPTURE_MAX_TROOPS-captureTradeReward(state.tradeCount))return[];
  return captureTradeSets(cards).filter(ids=>{
    if(state.cardBonusesThisTurn>0)return true;
    const matches=cards.filter(card=>ids.includes(card.id)&&card.territoryId!==null&&state.territories[card.territoryId]?.owner===actorId);
    return matches.length===0||matches.some(card=>state.territories[card.territoryId!]!.troops<=CAPTURE_MAX_TROOPS-2);
  });
}

function connectedFriendly(state:CaptureState,actorId:string,from:string,to:string):boolean{
  const map=getCaptureMap(state.mapId),byId=new Map(map.territories.map(territory=>[territory.id,territory]));
  const seen=new Set([from]),queue=[from];
  while(queue.length){const current=queue.shift()!;if(current===to)return true;for(const next of byId.get(current)?.adjacent??[])if(!seen.has(next)&&state.territories[next]?.owner===actorId){seen.add(next);queue.push(next);}}
  return false;
}

function nextSurvivor(state:CaptureState,fromIndex:number):number{
  for(let offset=1;offset<=state.players.length;offset+=1){const index=(fromIndex+offset)%state.players.length;if(!state.players[index]!.eliminated)return index;}
  return fromIndex;
}
function winnerIfAny(state:CaptureState):string|null{
  const survivors=state.players.filter(player=>!player.eliminated);return survivors.length===1?survivors[0]!.actorId:null;
}
function withPlayers(state:CaptureState,players:readonly CapturePlayer[]):CaptureState{return{...state,players};}

function refillDeck(state:CaptureState,random?:RandomSource):CaptureState{
  if(state.deck.length||!state.discard.length)return state;
  const shuffled=shuffle(state.discard,state.rngState,random);
  return{...state,deck:shuffled.items,discard:[],rngState:shuffled.seed,rngDraws:state.rngDraws+shuffled.draws};
}
function finishTurn(state:CaptureState,random?:RandomSource):{state:CaptureState;events:CaptureEvent[]}{
  let next=state;const events:CaptureEvent[]=[];const actor=currentCaptureActor(state)!;
  if(state.conqueredThisTurn){
    next=refillDeck(next,random);
    // Random selection also protects remaining cards in matches created by older seeded-only servers.
    let index=0;if(random&&next.deck.length)[next,index]=drawInt(next,next.deck.length,random);
    const card=next.deck[index];if(card){next=withPlayers({...next,deck:next.deck.filter((_,i)=>i!==index)},next.players.map(player=>player.actorId===actor?{...player,cards:[...player.cards,card]}:player));events.push({type:'card.drawn',actorId:actor,card});}
  }
  const index=nextSurvivor(next,next.turnIndex);next=beginTurn(next,index,next.turnNumber+1);
  events.push({type:'turn.started',actorId:next.players[index]!.actorId,turnNumber:next.turnNumber,reinforcements:next.reinforcements});
  return{state:next,events};
}

function reject(code:string){return{accepted:false as const,rejection:{code}};}
function accept(state:CaptureState,events:readonly CaptureEvent[]){return{accepted:true as const,state,events,scheduled:[] as never[]};}

function canFinishTurn(state:CaptureState,secure=false):boolean{
  const refillDraws=state.conqueredThisTurn&&!state.deck.length?Math.max(0,state.discard.length-1):0;
  const secureCardDraw=state.conqueredThisTurn&&secure&&(state.deck.length||state.discard.length)?1:0;
  return state.turnNumber<Number.MAX_SAFE_INTEGER&&state.rngDraws<=Number.MAX_SAFE_INTEGER-refillDraws-secureCardDraw;
}

export function applyCaptureAction(state:CaptureState,actorId:string,action:CaptureAction,context:ApplyActionContext){
  const current=currentCaptureActor(state),random=trustedRandom(context);
  if(state.phase==='completed')return reject('game-over');
  if(actorId!==current)return reject('not-eligible');
  if(!object(action)||typeof action.type!=='string')return reject('invalid-action');
  const player=state.players[state.turnIndex]!;
  if(action.type==='trade'){
    if(state.phase!=='trade'||!exact(action as unknown as Record<string,unknown>,['type','cardIds','bonusTerritoryId'])||!Array.isArray(action.cardIds)||action.cardIds.length!==3||!action.cardIds.every(id=>integer(id,0,getCaptureMap(state.mapId).territories.length+1))
      ||!(action.bonusTerritoryId===null||typeof action.bonusTerritoryId==='string'))return reject('invalid-action');
    const selected=action.cardIds.map(id=>player.cards.find(card=>card.id===id));if(selected.some(card=>!card)||!isCaptureTradeSet(selected as CaptureCard[]))return reject('invalid-trade');
    const cards=selected as CaptureCard[],ids=new Set(cards.map(card=>card.id)),reward=captureTradeReward(state.tradeCount);
    const matches=cards.map(card=>card.territoryId).filter((id):id is string=>!!id&&state.territories[id]?.owner===actorId);
    const bonusAvailable=state.cardBonusesThisTurn===0&&matches.length>0;
    if((bonusAvailable&&!action.bonusTerritoryId)||(!bonusAvailable&&action.bonusTerritoryId!==null)||(action.bonusTerritoryId!==null&&!matches.includes(action.bonusTerritoryId)))return reject('invalid-territory-bonus');
    if(state.tradeCount>=CAPTURE_MAX_TRADE_COUNT||state.reinforcements>CAPTURE_MAX_TROOPS-reward
      ||(action.bonusTerritoryId!==null&&state.territories[action.bonusTerritoryId]!.troops>CAPTURE_MAX_TROOPS-2))return reject('state-limit-reached');
    const bonuses=action.bonusTerritoryId?[action.bonusTerritoryId]:[];
    const territories={...state.territories};if(action.bonusTerritoryId){const territory=territories[action.bonusTerritoryId]!;territories[action.bonusTerritoryId]={...territory,troops:territory.troops+2};}
    const players=state.players.map(p=>p.actorId===actorId?{...p,cards:p.cards.filter(card=>!ids.has(card.id))}:p);
    const remaining=players[state.turnIndex]!.cards.length;
    const next:CaptureState={...state,players,territories,discard:[...state.discard,...cards],tradeCount:state.tradeCount+1,cardBonusesThisTurn:state.cardBonusesThisTurn+(action.bonusTerritoryId?1:0),reinforcements:state.reinforcements+reward,
      phase:state.resumePhase==='attack'&&remaining<=4?'deploy':'trade'};
    // A confirmed territory bonus is also a public map deployment; no card identity is included.
    return accept(next,[{type:'cards.traded',actorId,symbols:cards.map(card=>card.symbol),reward,bonuses},...bonuses.map(territoryId=>({type:'troops.deployed' as const,actorId,territoryId,troops:2}))]);
  }
  if(action.type==='begin-deploy'){
    if(state.phase!=='trade'||player.cards.length>=5||!exact(action as unknown as Record<string,unknown>,['type']))return reject('trade-required');
    return accept({...state,phase:state.reinforcements===0?'attack':'deploy',resumePhase:state.reinforcements===0?null:state.resumePhase},[]);
  }
  if(action.type==='deploy'){
    if(state.phase!=='deploy'||!exact(action as unknown as Record<string,unknown>,['type','territoryId','troops'])||typeof action.territoryId!=='string'||!integer(action.troops,1,state.reinforcements)||state.territories[action.territoryId]?.owner!==actorId)return reject('invalid-deployment');
    const territory=state.territories[action.territoryId]!;
    if(territory.troops>CAPTURE_MAX_TROOPS-action.troops)return reject('state-limit-reached');
    const remaining=state.reinforcements-action.troops;
    // The last placement and phase change are one authoritative action. This
    // also resumes attacks after an elimination-triggered card trade, without
    // a second client command that could race or skip the attack phase.
    return accept({...state,territories:{...state.territories,[action.territoryId]:{...territory,troops:territory.troops+action.troops}},reinforcements:remaining,
      phase:remaining===0?'attack':'deploy',resumePhase:remaining===0?null:state.resumePhase},
      [{type:'troops.deployed',actorId,territoryId:action.territoryId,troops:action.troops}]);
  }
  if(action.type==='finish-deploy'){
    if(state.phase!=='deploy'||state.reinforcements!==0||!exact(action as unknown as Record<string,unknown>,['type']))return reject('deployment-required');
    return accept({...state,phase:'attack',resumePhase:null},[]);
  }
  if(action.type==='attack'){
    if(state.phase!=='attack'||!exact(action as unknown as Record<string,unknown>,['type','from','to','dice'])||typeof action.from!=='string'||typeof action.to!=='string'||!integer(action.dice,1,3))return reject('invalid-attack');
    const map=getCaptureMap(state.mapId),from=state.territories[action.from],to=state.territories[action.to];
    if(!from||!to||from.owner!==actorId||to.owner===actorId||from.troops<=1||action.dice>Math.min(3,from.troops-1)||!map.territories.find(territory=>territory.id===action.from)?.adjacent.includes(action.to))return reject('invalid-attack');
    if(state.rngDraws>Number.MAX_SAFE_INTEGER-action.dice-Math.min(2,to.troops))return reject('state-limit-reached');
    let next=state;const attackDice:number[]=[],defenseDice:number[]=[];
    for(let index=0;index<action.dice;index+=1){let roll;[next,roll]=drawInt(next,6,random);attackDice.push(roll+1);}
    for(let index=0;index<Math.min(2,to.troops);index+=1){let roll;[next,roll]=drawInt(next,6,random);defenseDice.push(roll+1);}
    attackDice.sort((a,b)=>b-a);defenseDice.sort((a,b)=>b-a);let attackerLosses=0,defenderLosses=0;
    for(let index=0;index<Math.min(attackDice.length,defenseDice.length);index+=1)if(attackDice[index]!>defenseDice[index]!)defenderLosses+=1;else attackerLosses+=1;
    const updatedFrom={...from,troops:from.troops-attackerLosses},updatedTo={...to,troops:to.troops-defenderLosses};
    next={...next,territories:{...next.territories,[action.from]:updatedFrom,[action.to]:updatedTo}};
    if(updatedTo.troops===0)next={...next,phase:'occupy',pendingOccupation:{from:action.from,to:action.to,minimum:action.dice,maximum:updatedFrom.troops-1}};
    return accept(next,[{type:'battle.rolled',actorId,from:action.from,to:action.to,attackerDice:attackDice,defenderDice:defenseDice,attackerLosses,defenderLosses}]);
  }
  if(action.type==='occupy'){
    const pending=state.pendingOccupation;
    if(state.phase!=='occupy'||!pending||!exact(action as unknown as Record<string,unknown>,['type','troops'])||!integer(action.troops,pending.minimum,pending.maximum))return reject('occupation-required');
    const from=state.territories[pending.from]!,defender=state.territories[pending.to]!.owner;
    let next:CaptureState={...state,phase:'attack',pendingOccupation:null,conqueredThisTurn:true,territories:{...state.territories,
      [pending.from]:{owner:actorId,troops:from.troops-action.troops},[pending.to]:{owner:actorId,troops:action.troops}}};
    const events:CaptureEvent[]=[{type:'territory.occupied',actorId,from:pending.from,to:pending.to,troops:action.troops}];
    if(defender!==CAPTURE_NEUTRAL_ACTOR&&!Object.values(next.territories).some(territory=>territory.owner===defender)){
      const defeated=next.players.find(player=>player.actorId===defender)!;const transferred=defeated.cards.length;
      next=withPlayers(next,next.players.map(player=>player.actorId===defender?{...player,eliminated:true,cards:[]}:player.actorId===actorId?{...player,cards:[...player.cards,...defeated.cards]}:player));
      events.push({type:'player.eliminated',actorId:defender,byActorId:actorId,transferredCards:transferred});
      const winner=winnerIfAny(next);if(winner){next={...next,phase:'completed',winner};events.push({type:'game.won',actorId:winner});return accept(next,events);}
      if(next.players[next.turnIndex]!.cards.length>=6)next={...next,phase:'trade',resumePhase:'attack'};
    }
    return accept(next,events);
  }
  if(action.type==='end-attack'){
    if(state.phase!=='attack'||!exact(action as unknown as Record<string,unknown>,['type']))return reject('invalid-action');
    return accept({...state,phase:'fortify'},[]);
  }
  if(action.type==='fortify'){
    if(state.phase!=='fortify'||state.fortifiedThisTurn||!exact(action as unknown as Record<string,unknown>,['type','from','to','troops'])||typeof action.from!=='string'||typeof action.to!=='string'
      ||!integer(action.troops,1,1_000_000)||action.from===action.to)return reject('invalid-fortification');
    const from=state.territories[action.from],to=state.territories[action.to];
    if(!from||!to||from.owner!==actorId||to.owner!==actorId||action.troops>=from.troops||!connectedFriendly(state,actorId,action.from,action.to))return reject('invalid-fortification');
    if(to.troops>CAPTURE_MAX_TROOPS-action.troops||!canFinishTurn(state,!!random))return reject('state-limit-reached');
    const moved:CaptureState={...state,fortifiedThisTurn:true,territories:{...state.territories,[action.from]:{...from,troops:from.troops-action.troops},[action.to]:{...to,troops:to.troops+action.troops}}};
    const finished=finishTurn(moved,random);return accept(finished.state,[{type:'fortified',actorId,from:action.from,to:action.to,troops:action.troops},...finished.events]);
  }
  if(action.type==='end-turn'){
    if(state.phase!=='fortify'||!exact(action as unknown as Record<string,unknown>,['type']))return reject('invalid-action');
    if(!canFinishTurn(state,!!random))return reject('state-limit-reached');
    const finished=finishTurn(state,random);return accept(finished.state,finished.events);
  }
  return reject('invalid-action');
}

export function resignCapturePlayer(state:CaptureState,actorId:string,context:ApplyActionContext){
  const index=playerIndex(state,actorId);if(index<0||state.players[index]!.eliminated||state.phase==='completed')return reject('invalid-resignation');
  if(state.phase==='occupy')return reject('occupation-required');
  if(index===state.turnIndex&&state.turnNumber===Number.MAX_SAFE_INTEGER&&state.players.filter(player=>!player.eliminated).length>2)return reject('state-limit-reached');
  const player=state.players[index]!,territories={...state.territories};let neutralized=0;
  for(const [id,territory] of Object.entries(territories))if(territory.owner===actorId){territories[id]={owner:CAPTURE_NEUTRAL_ACTOR,troops:territory.troops};neutralized+=1;}
  let next:CaptureState={...state,territories,discard:[...state.discard,...player.cards],resignedActors:[...state.resignedActors,actorId],players:state.players.map((value,i)=>i===index?{...value,eliminated:true,cards:[]}:value)};
  const events:CaptureEvent[]=[{type:'player.resigned',actorId,neutralizedTerritories:neutralized}];
  const winner=winnerIfAny(next);if(winner){next={...next,turnIndex:playerIndex(next,winner),phase:'completed',resumePhase:null,pendingOccupation:null,winner};events.push({type:'game.won',actorId:winner});return accept(next,events);}
  if(next.turnIndex===index){const nextIndex=nextSurvivor(next,index);next=beginTurn({...next,pendingOccupation:null},nextIndex,next.turnNumber+1);events.push({type:'turn.started',actorId:next.players[nextIndex]!.actorId,turnNumber:next.turnNumber,reinforcements:next.reinforcements});}
  void context;return accept(next,events);
}

export function availableCaptureActions(state:CaptureState,actorId:string):readonly CaptureActionHint[]{
  if(state.phase==='completed'||actorId!==currentCaptureActor(state))return[];
  const player=state.players[state.turnIndex]!,map=getCaptureMap(state.mapId);
  if(state.phase==='trade'){
    const hints:CaptureActionHint[]=[];if(availableCaptureTradeSets(state,actorId).length)hints.push({type:'trade',required:player.cards.length>=5,cardIds:player.cards.map(card=>card.id)});
    if(player.cards.length<5)hints.push({type:'begin-deploy'});return hints;
  }
  if(state.phase==='deploy'){
    if(state.reinforcements===0)return[{type:'finish-deploy'}];
    const territoryIds=Object.keys(state.territories).filter(id=>state.territories[id]!.owner===actorId&&state.territories[id]!.troops<CAPTURE_MAX_TROOPS);
    return territoryIds.length?[{type:'deploy',territoryIds,remaining:state.reinforcements}]:[];
  }
  if(state.phase==='attack'){
    const drawBudget=Number.MAX_SAFE_INTEGER-state.rngDraws;
    const sources=map.territories.flatMap(territory=>{const current=state.territories[territory.id]!;if(current.owner!==actorId||current.troops<=1)return[];
      const targets=territory.adjacent.filter(id=>state.territories[id]!.owner!==actorId&&drawBudget>Math.min(2,state.territories[id]!.troops));
      const defenseDice=Math.max(0,...targets.map(id=>Math.min(2,state.territories[id]!.troops)));
      return targets.length?[{id:territory.id,targets,maxDice:Math.min(3,current.troops-1,drawBudget-defenseDice)}]:[];});
    return sources.length?[{type:'attack',sources},{type:'end-attack'}]:[{type:'end-attack'}];
  }
  if(state.phase==='occupy')return[{type:'occupy',minimum:state.pendingOccupation!.minimum,maximum:state.pendingOccupation!.maximum}];
  // Hints have no execution context, so reserve the secure card draw used on LAN.
  if(!canFinishTurn(state,true))return[];
  if(state.fortifiedThisTurn)return[{type:'end-turn'}];
  const owned=Object.keys(state.territories).filter(id=>state.territories[id]!.owner===actorId);
  // Each friendly component has the same reachable donors and receivers. Count
  // them once instead of rebuilding the graph and searching it for every pair.
  // Keep the original owned-key order, and exclude the territory itself when
  // checking for a partner (a lone donor/receiver cannot fortify itself).
  const byId=new Map(map.territories.map(territory=>[territory.id,territory]));
  const components=new Map<string,{donors:number;receivers:number}>();
  for(const id of owned){
    if(components.has(id))continue;
    const counts={donors:0,receivers:0},queue=[id];components.set(id,counts);
    for(let index=0;index<queue.length;index+=1){
      const current=queue[index]!,troops=state.territories[current]!.troops;
      if(troops>1)counts.donors+=1;
      if(troops<CAPTURE_MAX_TROOPS)counts.receivers+=1;
      for(const next of byId.get(current)?.adjacent??[]){
        if(state.territories[next]?.owner===actorId&&!components.has(next)){components.set(next,counts);queue.push(next);}
      }
    }
  }
  const territoryIds=owned.filter(id=>{
    const troops=state.territories[id]!.troops,counts=components.get(id)!;
    return(troops>1&&counts.receivers-Number(troops<CAPTURE_MAX_TROOPS)>0)
      ||(troops<CAPTURE_MAX_TROOPS&&counts.donors-Number(troops>1)>0);
  });
  return territoryIds.length?[{type:'fortify',territoryIds},{type:'end-turn'}]:[{type:'end-turn'}];
}

export function captureOutcome(state:CaptureState):GameOutcome<string>{
  const eliminated=state.players.filter(player=>player.eliminated).map(player=>player.actorId);
  if(!state.winner)return{status:'ongoing',eliminatedActors:eliminated};
  return{status:'completed',result:'win',winners:[state.winner],losers:state.players.filter(player=>player.actorId!==state.winner).map(player=>player.actorId),eliminatedActors:eliminated};
}

export function capturePublicPlayerStats(state:CaptureState){const counts=territoryCounts(state);return state.players.map(player=>({actorId:player.actorId,eliminated:player.eliminated,territoryCount:counts.get(player.actorId)??0,troopCount:troopCount(state,player.actorId),cardCount:player.cards.length}));}
export function copyCaptureState(state:CaptureState):CaptureState{return cloneState(state);}
