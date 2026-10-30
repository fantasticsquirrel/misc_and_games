import React from 'react';
import {View} from 'react-native';
import {getCaptureMap,type CaptureMapId} from '@little-game-hub/game-capture-globe';
import {Button,Copy} from '../../components/ui';
import {CaptureInWindowDialog} from './CaptureInWindowDialog';
import {CaptureOverlayButton} from './CaptureOverlayButton';
import type {useCaptureHistory} from './history';
import type {CaptureHistorySelector} from './historyMapGeometry';

type History=ReturnType<typeof useCaptureHistory>;
export function CaptureHistoryToolbar({history,onDetails,disabled=false}:{history:History;onDetails:()=>void;disabled?:boolean}){
  return <><CaptureOverlayButton testID="capture-history-toggle" label={history.visible?'Hide history':'Show history'} selected={history.visible} disabled={disabled||!history.ready} onPress={()=>history.setVisible(!history.visible)} accessibilityHint="Your personal map overlay. Showing it does not change the game."/>
    {history.visible&&<CaptureOverlayButton testID="capture-history-options" label="History options" disabled={disabled} onPress={onDetails}/>}</>;
}
export function CaptureHistoryPanel({history,mapId,players,selector,onClose}:{history:History;mapId:CaptureMapId;players:readonly string[];selector:CaptureHistorySelector;onClose:()=>void}){
  const map=getCaptureMap(mapId),name=(id:string|undefined)=>map.territories.find(t=>t.id===id)?.name??'Territory';
  const records=history.records.filter(record=>(!selector.territoryId||record.territoryId===selector.territoryId||record.from===selector.territoryId||record.to===selector.territoryId)&&(!selector.from||record.from===selector.from)&&(!selector.to||record.to===selector.to)&&(!selector.actorId||record.actorId===selector.actorId)&&(!selector.type||record.type===selector.type));
  return <CaptureInWindowDialog title={selector.territoryId?`${name(selector.territoryId)} history`:'Map history'} onClose={onClose}>
    <Copy>Only confirmed, observed actions. The board shows the current position, not a replay. Clear affects this device only.</Copy>
    <Copy>+ troops: deployment · solid arrows: attacks · outlined territory: capture · dashed arrows: fortification.</Copy>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}><Button label="Since cleared" secondary={history.mode!=='since-cleared'} onPress={()=>history.setMode('since-cleared')}/><Button label="Last turn" secondary={history.mode!=='last-turn'} onPress={()=>history.setMode('last-turn')}/></View>
    {history.mode==='last-turn'&&<Copy>Latest observed turn with actions; it may still be in progress.</Copy>}
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}><Button label="All players" secondary={history.player!==null} onPress={()=>history.setPlayer(null)}/>{players.map((actor,index)=><Button key={actor} label={`Player ${index+1}`} secondary={history.player!==actor} onPress={()=>history.setPlayer(actor)}/>)}</View>
    <Button label="Clear my history" secondary onPress={history.clear}/>
    {history.truncated&&<Copy accessibilityRole="alert">Earlier actions are unavailable. Showing retained observed history only.</Copy>}
    {!records.length&&<Copy>No observed actions match this view. New actions will accumulate here.</Copy>}
    {records.map((record,index)=>{
      const player=`P${players.indexOf(record.actorId)+1}`;
      const detail=record.type==='troops.deployed'?`${name(record.territoryId)}: +${record.troops} troops`
        :record.type==='battle.rolled'?`${name(record.from)} → ${name(record.to)}: attackers lost ${record.attackerLosses}; defenders lost ${record.defenderLosses}`
        :record.type==='territory.occupied'?`Captured ${name(record.to)} from ${name(record.from)}; moved ${record.troops} troops`
        :`${name(record.from)} → ${name(record.to)}: ${record.type==='troops.marched'?'Forced March with':'fortified with'} ${record.troops} troops`;
      return <Copy key={record.key} testID="capture-history-event">{index+1}. {player} · {detail}</Copy>;
    })}
  </CaptureInWindowDialog>;
}
