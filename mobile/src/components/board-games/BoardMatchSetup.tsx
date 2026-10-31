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
export type NetworkPlayIntent = 'host' | 'join';
export function BoardPlayOptions({onSingleDevice,onLocalNetwork,onCancel}:{onSingleDevice:()=>void;onLocalNetwork?:(intent:NetworkPlayIntent)=>void;onCancel:()=>void}) {
  return <>
    <Copy>Your current game stays saved until you start a new local game.</Copy>
    <View style={{gap:6,padding:12,borderRadius:14,backgroundColor:colors.paper}}>
      <Button label="Play locally" onPress={onSingleDevice}/>
      <Copy>Computers or pass-and-play on this device. No server needed.</Copy>
    </View>
    <View style={{gap:6,padding:12,borderRadius:14,backgroundColor:colors.paper}}>
      <Button label="Host a game" disabled={!onLocalNetwork} onPress={()=>onLocalNetwork?.('host')}/>
      <Copy>Create a room on Android or a LAN server. Everyone uses the same Wi-Fi.</Copy>
    </View>
    <View style={{gap:6,padding:12,borderRadius:14,backgroundColor:colors.paper}}>
      <Button label="Join a game" disabled={!onLocalNetwork} onPress={()=>onLocalNetwork?.('join')}/>
      <Copy>Use a host’s room code to play or watch, or resume a network game.</Copy>
    </View>
    {!onLocalNetwork&&<Copy>Local network play is unavailable in this session. You can still play locally.</Copy>}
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
