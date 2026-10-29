import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Button, Copy, colors } from '../ui';
import type { AiLevel, BoardMatchOptions } from '../../games/board-ai/types';

export const AI_LEVELS = [
  {level:1,name:'Beginner'}, {level:2,name:'Easy'}, {level:3,name:'Medium'},
  {level:4,name:'Hard'}, {level:5,name:'Expert'},
] as const;
export const DEFAULT_MATCH: BoardMatchOptions = {opponent:'human',level:3,humanFirst:true};
export const difficultyName = (level:AiLevel) => AI_LEVELS[level-1]!.name;

function Choice({label,checked,onPress}: {label:string;checked:boolean;onPress:()=>void}) {
  return <Pressable accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{checked}}
    aria-checked={checked} onPress={onPress} style={{minHeight:48,padding:12,borderRadius:12,borderWidth:2,
      borderColor:checked?colors.teal:colors.line,backgroundColor:checked?colors.mint:colors.white,justifyContent:'center'}}>
    <Copy maxFontSizeMultiplier={1.3} style={{fontWeight:checked?'800':'500'}}>{checked?'✓ ':''}{label}</Copy>
  </Pressable>;
}
export function BoardPlayOptions({onSingleDevice,onLocalNetwork,onCancel}:{onSingleDevice:()=>void;onLocalNetwork?:()=>void;onCancel:()=>void}) {
  return <>
    <Copy>How would you like to play? Your current game stays saved until you start a new single-device game.</Copy>
    <Button label="Single device" onPress={onSingleDevice}/>
    <Copy>Play offline against a computer or share this device with another player.</Copy>
    <Button label="Play on local network" disabled={!onLocalNetwork} onPress={()=>onLocalNetwork?.()}/>
    <Copy>{onLocalNetwork?'Use separate devices on the same Wi-Fi or LAN. Connect to a trusted server to create, join, or watch a room.':'Local network play is unavailable in this session. You can still play on a single device.'}</Copy>
    <Button label="Cancel" secondary onPress={onCancel}/>
  </>;
}
export function BoardMatchSetup({options,sides,onStart,onCancel,onBack,onChange}: {
  options:BoardMatchOptions;sides:readonly [string,string];onStart:(options:BoardMatchOptions)=>void;onCancel:()=>void;onBack?:()=>void;onChange?:(options:BoardMatchOptions)=>void;
}) {
  const [localDraft,setLocalDraft]=useState(()=>({...options}));
  const draft=onChange?options:localDraft;
  const setDraft=(change:(options:BoardMatchOptions)=>BoardMatchOptions)=>{if(onChange)onChange(change(options));else setLocalDraft(change);};
  return <>
    {onBack&&<Button label="Back" secondary onPress={onBack}/>}
    <Copy>This replaces the current position only after you start. Other games and saved scores are unchanged.</Copy>
    <View accessibilityRole="radiogroup" accessibilityLabel="Opponent" style={{gap:8}}>
      <Choice label="Two players" checked={draft.opponent==='human'} onPress={()=>setDraft(s=>({...s,opponent:'human'}))}/>
      <Choice label="Play computer" checked={draft.opponent==='computer'} onPress={()=>setDraft(s=>({...s,opponent:'computer'}))}/>
    </View>
    {draft.opponent==='computer' && <>
      <Copy style={{fontWeight:'800'}}>Difficulty · offline computer</Copy>
      <View accessibilityRole="radiogroup" accessibilityLabel="Difficulty" style={{gap:8}}>
        {AI_LEVELS.map(({level,name})=><Choice key={level} label={`${level} · ${name}`} checked={draft.level===level} onPress={()=>setDraft(s=>({...s,level}))}/>)}
      </View>
      <Copy>Higher levels search further. These are casual difficulty levels, not rated playing strengths.</Copy>
      <View accessibilityRole="radiogroup" accessibilityLabel="Your side" style={{gap:8}}>
        {sides.map((side,index)=><Choice key={side} label={`Play ${side}`} checked={draft.humanFirst===(index===0)} onPress={()=>setDraft(s=>({...s,humanFirst:index===0}))}/>)}
      </View>
    </>}
    <Button label="Cancel" secondary onPress={onCancel}/>
    <Button label="Start new game" onPress={()=>onStart({...draft})}/>
  </>;
}
