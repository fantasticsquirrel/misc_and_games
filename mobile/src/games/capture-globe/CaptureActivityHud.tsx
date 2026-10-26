import React from 'react';
import {StyleSheet,View} from 'react-native';
import {getCaptureMap,type CaptureMapId} from '@little-game-hub/game-capture-globe';
import {Copy} from '../../components/ui';
import {CaptureOverlayButton} from './CaptureOverlayButton';
import type {CaptureBattleResult} from './activity';

/** Passive feedback: does not intercept map gestures, open a dialog or move focus. */
export function CaptureBattleBanner({battle,mapId,immersive=false,pendingOccupation=null,turnActorId=null}:{
  battle:CaptureBattleResult|null;mapId:CaptureMapId;immersive?:boolean;pendingOccupation?:{from:string;to:string}|null;turnActorId?:string|null;
}){
  if(!battle)return null;
  const map=getCaptureMap(mapId),name=(id:string)=>map.territories.find(t=>t.id===id)?.name??'Territory';
  const route=battle.latestFrom&&battle.latestTo?`${name(battle.latestFrom)} → ${name(battle.latestTo)}`:'Battle result';
  const heading=battle.rolls>0?`Attack result · ${battle.rolls===1?'1 roll':`across ${battle.rolls} rolls`}`:'Territory captured';
  const losses=`Attackers lost ${battle.attackerLosses}  ·  Defenders lost ${battle.defenderLosses}`;
  const capture=battle.capturedTerritoryIds.length?`CAPTURED: ${battle.capturedTerritoryIds.map(name).join(', ')}`
    :pendingOccupation?.to===battle.latestTo&&pendingOccupation?.from===battle.latestFrom&&turnActorId===battle.latestActorId?'Defences cleared — occupy to capture':'No capture confirmed';
  const label=[heading,route,battle.rolls>0?losses:null,capture].filter(Boolean).join('. ');
  return <View testID="capture-battle-overlay" pointerEvents="none" style={[styles.position,{bottom:immersive?64:8}]}>
    <View testID="capture-battle-result" accessible accessibilityLiveRegion="polite" accessibilityLabel={label} style={[styles.card,battle.capturedTerritoryIds.length>0&&styles.captured]}>
      <Copy numberOfLines={2} maxFontSizeMultiplier={1.3} style={styles.heading}>{heading} · {battle.rolls>1?'Latest: ':''}{route}</Copy>
      {battle.rolls>0&&<Copy numberOfLines={2} maxFontSizeMultiplier={1.3} style={styles.losses}>{losses}</Copy>}
      <Copy numberOfLines={2} maxFontSizeMultiplier={1.3} style={styles.capture}>{capture}</Copy>
    </View>
  </View>;
}

export function CaptureFollowButton({enabled,status,onPress}:{enabled:boolean;status:'off'|'following'|'paused';onPress:()=>void}){
  const label=status==='paused'?'Follow paused':enabled?'Following turn':'Follow turn';
  return <CaptureOverlayButton testID="capture-follow-turn" label={label} selected={enabled} onPress={onPress}
    accessibilityHint={status==='paused'?'Paused after manual camera movement. Tap to follow new turn actions again.':enabled?'Following new deployments and attacks. Tap to stop. Open panels pause camera movement.':'Automatically frame new deployments and attacks. Dragging or zooming pauses following.'}/>;
}

const styles=StyleSheet.create({
  position:{position:'absolute',left:8,right:8,alignItems:'center',zIndex:3},
  card:{width:'100%',maxWidth:560,paddingHorizontal:12,paddingVertical:9,gap:4,borderRadius:12,borderWidth:2,borderColor:'#f2ce71',backgroundColor:'#102b29ef'},
  captured:{borderColor:'#a7efbc'},heading:{fontSize:13,lineHeight:17,fontWeight:'800',color:'#fff8e7'},
  losses:{fontSize:17,lineHeight:22,fontWeight:'900',color:'#ffffff'},capture:{fontSize:13,lineHeight:17,fontWeight:'800',color:'#f9d889'},
});
