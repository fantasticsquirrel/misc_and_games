import React from 'react';
import { CAPTURE_UNCLAIMED_ACTOR, getCaptureMap, type CaptureMapId, type CaptureTerritoryState } from '@little-game-hub/game-capture-globe';
import { Copy } from '../../components/ui';

export function CaptureHelp(){return <>
  <Copy>Untimed conquest for 2–8 human and computer players. Eliminate every other active player to win. Automatic two-player games also have nonattacking neutral buffers: 14 on Earth (Classic), 16 on the other maps. Classic setup instead lets players claim every territory, then place their remaining starting troops in turn.</Copy>
  <Copy accessibilityRole="header" style={{fontWeight:'900'}}>Your first turn</Copy>
  <Copy>Find your player number and color beside the turn controls. P1 means Player 1, not one troop; the separate number is the troop count. N means neutral; ? means an unclaimed territory during classic setup. The current phase tells you what a territory tap will do.</Copy>
  <Copy>1. Cards: at the start, tap Deploy troops if you have no valid trade. With cards, Review trades lets you trade a valid set first. Five or more cards require a trade.</Copy>
  <Copy>2. Deploy: tap a territory with your player number. Tap Choose amount to split reinforcements, or Deploy all here to put them all on that territory. Placing your final reinforcement automatically starts the attack phase.</Copy>
  <Copy>3. Attack: tap your territory with at least two troops, then a highlighted neighboring enemy or neutral territory. Check the source → target and Confirm dice to roll one battle. You can attack again or tap Finish attacks to move on. After conquest, Choose occupation moves troops into the new territory before you continue.</Copy>
  <Copy>4. Fortify: optionally tap a friendly source with at least two troops, then a highlighted friendly destination. Confirming the troop move ends your turn. Or tap End turn to skip the move.</Copy>
  <Copy accessibilityRole="header" style={{fontWeight:'900'}}>Map controls</Copy>
  <Copy>Drag with one finger to pan; pinch with two fingers or use a mouse wheel to zoom. + and − also zoom. Fit shows the whole map; Reset also clears the selection. Drag and pinch never accept a territory tap. Tap Aa for larger labels. Regions colors the map by region and opens a dismissible breakdown of bonuses and control. Close the popup to keep the region colors and explore the full map. Match details shows the inspected territory, neighbors, player totals and last battle. Landscape fills the screen with the map. Translucent Map controls, Regions, Menu and Turn actions stay at the edges. Tap the turn status for Match details; Menu contains Cards, New, Help, Active custom rules and All games. A gold star beside a troop marker identifies a commander, not extra troops.</Copy>
  <Copy accessibilityRole="header" style={{fontWeight:'900'}}>Battle and card rules</Copy>
  <Copy>Attack results appear over the map without blocking touch: attacker and defender losses, the latest route, and CAPTURED after occupation is confirmed. Fast battles are grouped with an explicit roll count; the losses are totals across those rolls. A cleared defence still needs occupation before it counts as captured. The selected territory has a white outline with a dark outer edge, a white-ring marker and its name. Overview badges show exact troop counts at 18dp; player labels return only when there is ample territory and neighbor space. Select a territory for its owner and full details. Larger map labels, or enlarged system text, keep the readable full badges.</Copy>
  <Copy>While another player or computer moves, tap Follow turn to frame new troop deployments and attacks automatically. Playing devices start with it off; view-only devices start with it on and remember a manual pause or Off through reconnects. Drag, pinch, zoom, Fit or Reset pauses following; tap Follow paused to resume. Cards and other open panels pause the camera without closing. Following stops when your turn starts or the match ends, and never moves the camera while the connection is paused. Old events are not replayed after joining or reconnecting.</Copy>
  <Copy>Attack with up to three dice. Defenders roll up to two and win ties. One troop must remain behind. After conquest, move at least the number of attack dice. Eliminating a player transfers its cards; six or more force immediate trade and deployment before attacking again.</Copy>
  <Copy>Trade three matching symbols or one of each; wild cards substitute. Rewards rise globally: 4, 6, 8, 10, 12, 15, then +5. Once per turn, choose one matching territory card you own to add two troops there. A turn with a conquest draws one private card. Owning every territory in a region adds its bonus at the start of your turn. Fortification can follow any path made entirely of your territories, including marked sea connections.</Copy>
  <Copy>Returning to All games saves offline play. Shared-device human turns require Reveal after restoring or backgrounding. Computer turns progress automatically during live play; a restored or background-paused offline game still waits for Resume. LAN hands, deck order and randomness remain private on the server; leaving the match screen does not resign. If a request is uncertain, use Retry same request before making another move.</Copy>
</>;}

export function CaptureDetails({mapId,territories,players,selected,guidance,battle}:{mapId:CaptureMapId;territories:Readonly<Record<string,CaptureTerritoryState>>;players:readonly {actorId:string;eliminated:boolean}[];selected:string|null;guidance:string;battle?:string|null}){
  const map=getCaptureMap(mapId),definition=map.territories.find(territory=>territory.id===selected),territory=definition?territories[definition.id]:undefined;
  const owner=territory?players.findIndex(player=>player.actorId===territory.owner):-1,region=map.regions.find(item=>item.id===definition?.regionId);
  return <>
    <Copy style={{fontWeight:'900'}}>{guidance}</Copy>
    {definition&&territory?<><Copy accessibilityRole="header" style={{fontSize:21,lineHeight:27,fontWeight:'900'}}>{definition.name}</Copy>
      <Copy>{territory.owner===CAPTURE_UNCLAIMED_ACTOR?'Unclaimed territory':owner<0?'Neutral buffer':`Player ${owner+1}`} · {territory.troops} troops{territory.commander?' · Commander present':''}</Copy>
      <Copy>{region?.name} · +{region?.bonus} troops each turn for complete control.</Copy>
      <Copy>Neighbors: {definition.adjacent.map(id=>map.territories.find(item=>item.id===id)?.name??id).join(', ')}.</Copy></>:<Copy>Tap any territory to inspect its full details. Only a legal source and destination can make a move.</Copy>}
    {battle&&<><Copy accessibilityRole="header" style={{fontWeight:'900'}}>Last battle</Copy><Copy>{battle}</Copy></>}
    <Copy accessibilityRole="header" style={{fontWeight:'900'}}>Player overview</Copy>
    {players.map((player,index)=>{const owned=Object.values(territories).filter(item=>item.owner===player.actorId);return <Copy key={player.actorId}>Player {index+1}{player.eliminated?' · eliminated':''}: {owned.length} territories, {owned.reduce((sum,item)=>sum+item.troops,0)} troops</Copy>;})}
    <Copy>{map.name}. Dashed gold lines are sea connections; territories joined by one can attack or form part of a friendly fortification path.</Copy>
  </>;
}
