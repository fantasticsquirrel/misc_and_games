import React from 'react';
import {Pressable,StyleSheet,View} from 'react-native';
import {Button,Copy} from '../../components/ui';
import type {CaptureTacticalCard} from '@little-game-hub/game-capture-globe';

export const TACTICAL_NAMES:Record<CaptureTacticalCard['type'],string>={fortress:'Fortress','critical-hit':'Critical Hit','impervious-defense':'Impervious Defense',ambush:'Ambush',reinforce:'Reinforce','forced-march':'Forced March'};
export const TACTICAL_DETAILS:Record<CaptureTacticalCard['type'],string>={fortress:'Place during deployment. Adds 1 to your lowest defense die until conquered.','critical-hit':'Before a roll: sets your highest natural attack die to 6.','impervious-defense':'Before a roll: sets your highest natural defense die to 6.',ambush:'Before a roll: adds 2 troops to the attacking territory.',reinforce:'Before a roll: adds 2 troops to the defending territory.','forced-march':'Once per turn during attacks: move troops to an adjacent friendly territory, leaving one behind. Keeps normal fortification available.'};
export function CaptureTacticalHand({cards}:{cards:readonly CaptureTacticalCard[]}){return <View style={{gap:8}}><Copy>Cards in your private tactical hand: {cards.length}</Copy>{cards.map(card=><View key={card.id}><Copy style={{fontWeight:'900'}}>{TACTICAL_NAMES[card.type]}</Copy><Copy>{TACTICAL_DETAILS[card.type]}</Copy></View>)}{!cards.length&&<Copy>No tactical cards yet. Earn one at the end of a turn in which you conquer a territory.</Copy>}</View>;}
const SHORT_EFFECTS:Record<CaptureTacticalCard['type'],string>={fortress:'+1 lowest defense die','critical-hit':'Highest attack die → 6','impervious-defense':'Highest defense die → 6',ambush:'+2 attacking troops',reinforce:'+2 defending troops','forced-march':'Move to a friendly neighbor'};
export function CaptureTacticalChoice({cards,allowedIds,selected,onChange,disabled=false}:{cards:readonly CaptureTacticalCard[];allowedIds:readonly number[];selected:readonly number[];onChange:(ids:number[])=>void;disabled?:boolean}){
  const groups=new Map<CaptureTacticalCard['type'],CaptureTacticalCard[]>();
  for(const card of cards)if(allowedIds.includes(card.id)){const group=groups.get(card.type)??[];group.push(card);groups.set(card.type,group);}
  if(!groups.size)return <Copy style={choiceStyles.empty}>No valid tactical cards for this roll.</Copy>;
  return <View testID="capture-tactical-choices" style={choiceStyles.row}>{[...groups].map(([type,group])=>{
    const picked=group.find(card=>selected.includes(card.id)),card=picked??group[0]!;
    const label=`${picked?'✓ ':''}${TACTICAL_NAMES[type]}`;
    return <Pressable key={type} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={`${SHORT_EFFECTS[type]}. ${group.length} available. Use at most one of this type.`} accessibilityState={{selected:!!picked,disabled}} disabled={disabled}
      onPress={()=>onChange(picked?selected.filter(id=>cards.find(item=>item.id===id)?.type!==type):[...selected.filter(id=>cards.find(item=>item.id===id)?.type!==type),card.id])}
      style={[choiceStyles.card,picked&&choiceStyles.selected,disabled&&{opacity:.45}]}>
      <Copy style={choiceStyles.title}>{label}{group.length>1?` ×${group.length}`:''}</Copy>
      <Copy style={choiceStyles.effect}>{SHORT_EFFECTS[type]}</Copy>
    </Pressable>;
  })}</View>;
}
const choiceStyles=StyleSheet.create({row:{flexDirection:'row',flexWrap:'wrap',gap:6},card:{flex:1,minWidth:125,minHeight:64,padding:8,borderWidth:1,borderColor:'#607169',borderRadius:8,backgroundColor:'#fff'},selected:{backgroundColor:'#dceee4',borderWidth:2,borderColor:'#276f65',padding:7},title:{fontSize:14,lineHeight:18,fontWeight:'800'},effect:{fontSize:12,lineHeight:16},empty:{fontSize:14,lineHeight:18}});
