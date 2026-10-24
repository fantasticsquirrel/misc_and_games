import React from 'react';
import { getCaptureMap, type CaptureMapId, type CaptureTerritoryState } from '@little-game-hub/game-capture-globe';
import { Copy } from '../../components/ui';

export function CaptureHelp(){return <>
  <Copy>Untimed conquest for 2–8 human and computer seats. Eliminate every other active seat to win. Two-seat games also have sixteen nonattacking neutral buffers.</Copy>
  <Copy>At turn start, trade three matching symbols or one of each; wild cards substitute. Five or more cards force a trade. Rewards rise globally: 4, 6, 8, 10, 12, 15, then +5. Once per turn, choose one matching territory card you own to add two troops there.</Copy>
  <Copy>Deploy all reinforcements, then attack adjacent opponents with up to three dice. Defenders roll up to two and win ties. One troop must remain behind. After conquest, move at least the number of attack dice. Eliminating a seat transfers its cards; six or more force immediate trade and deployment before attacking again.</Copy>
  <Copy>After attacks, optionally move troops once between friendly territories joined by a friendly path. A turn with a conquest draws one private card. Owning every territory in a region adds its bonus at the start of your turn.</Copy>
  <Copy>Map markers show seat and troop count: S1 means Seat 1, and N means neutral. Regions shows region bonuses and who controls them. Tap Aa for larger map labels; open Match details for full-size selected-territory information. In short landscape, Map controls and Turn actions keep the play area clear. Pinch or mouse-wheel to zoom, drag to pan, or use +/−/Fit/Reset. Drag and pinch never accept a territory tap.</Copy>
  <Copy>Returning to All games saves offline play. Shared-device human turns require Reveal after restoring or backgrounding. Restored computer work waits for Resume. LAN hands, deck order and randomness remain private on the server; leaving the match screen does not resign. If a request is uncertain, use Retry same request before making another move.</Copy>
</>;}

export function CaptureDetails({mapId,territories,players,selected,guidance,battle}:{mapId:CaptureMapId;territories:Readonly<Record<string,CaptureTerritoryState>>;players:readonly {actorId:string;eliminated:boolean}[];selected:string|null;guidance:string;battle?:string|null}){
  const map=getCaptureMap(mapId),definition=map.territories.find(territory=>territory.id===selected),territory=definition?territories[definition.id]:undefined;
  const owner=territory?players.findIndex(player=>player.actorId===territory.owner):-1,region=map.regions.find(item=>item.id===definition?.regionId);
  return <>
    <Copy style={{fontWeight:'900'}}>{guidance}</Copy>
    {definition&&territory?<><Copy accessibilityRole="header" style={{fontSize:21,lineHeight:27,fontWeight:'900'}}>{definition.name}</Copy>
      <Copy>{owner<0?'Neutral buffer':`Seat ${owner+1}`} · {territory.troops} troops</Copy>
      <Copy>{region?.name} · +{region?.bonus} troops each turn for complete control.</Copy>
      <Copy>Neighbors: {definition.adjacent.map(id=>map.territories.find(item=>item.id===id)?.name??id).join(', ')}.</Copy></>:<Copy>Select a territory during deployment, attack or fortification to inspect its full details.</Copy>}
    {battle&&<><Copy accessibilityRole="header" style={{fontWeight:'900'}}>Last battle</Copy><Copy>{battle}</Copy></>}
    <Copy accessibilityRole="header" style={{fontWeight:'900'}}>Seat overview</Copy>
    {players.map((player,index)=>{const owned=Object.values(territories).filter(item=>item.owner===player.actorId);return <Copy key={player.actorId}>Seat {index+1}{player.eliminated?' · eliminated':''}: {owned.length} territories, {owned.reduce((sum,item)=>sum+item.troops,0)} troops</Copy>;})}
    <Copy>{map.name}. Dashed gold lines are sea connections; territories joined by one can attack or form part of a friendly fortification path.</Copy>
  </>;
}
