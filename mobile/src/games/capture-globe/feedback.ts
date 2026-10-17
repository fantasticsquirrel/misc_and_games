import { getCaptureMap, type CaptureMapId } from '@little-game-hub/game-capture-globe';

export type CapturePhase='trade'|'deploy'|'attack'|'occupy'|'fortify'|'completed';
export function captureNextAction(phase:CapturePhase,reinforcements:number,selected:boolean,cardCount=0):string {
  switch(phase){
    case 'trade':return cardCount>=5?'Trade required: choose three valid cards.':'Trade cards, or deploy your reinforcements.';
    case 'deploy':return reinforcements===0?'All troops deployed. Begin attacks when ready.':selected?'Choose an amount or deploy all here.':`Select your territory to deploy ${reinforcements} troops.`;
    case 'attack':return selected?'Select a highlighted neighbor to roll attack dice.':'Select your territory with 2+ troops, or finish attacks.';
    case 'occupy':return 'Conquest won. Choose troops to occupy the new territory.';
    case 'fortify':return selected?'Choose a connected friendly destination, or end turn.':'Move troops once along a friendly path, or end turn.';
    case 'completed':return 'Match complete. Start a new match when ready.';
  }
}

export interface CaptureBattleFeedback {summary:string;detail:string}
/** Public battle events only. Never inspect the canonical deck or another hand. */
export function captureBattleFeedback(event:unknown,mapId:CaptureMapId):CaptureBattleFeedback|null {
  if(!event||typeof event!=='object'||Array.isArray(event))return null;
  const value=event as Record<string,unknown>;
  if(value.type!=='battle.rolled'||typeof value.from!=='string'||typeof value.to!=='string')return null;
  const dice=(rolls:unknown):rolls is number[]=>Array.isArray(rolls)&&rolls.length>0&&rolls.length<=3&&rolls.every(roll=>Number.isInteger(roll)&&roll>=1&&roll<=6);
  if(!dice(value.attackerDice)||!dice(value.defenderDice)||!Number.isInteger(value.attackerLosses)||!Number.isInteger(value.defenderLosses))return null;
  const name=(id:string)=>getCaptureMap(mapId).territories.find(territory=>territory.id===id)?.name??'Territory';
  return {summary:`Battle: attackers lost ${value.attackerLosses}; defenders lost ${value.defenderLosses}.`,
    detail:`${name(value.from)} → ${name(value.to)}. Attacker dice: ${value.attackerDice.join(', ')}. Defender dice: ${value.defenderDice.join(', ')}. ${value.attackerLosses} attacking and ${value.defenderLosses} defending troops lost. Defenders win tied dice.`};
}
