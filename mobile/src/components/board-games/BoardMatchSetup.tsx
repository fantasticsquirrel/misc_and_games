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
export function BoardMatchSetup({options,sides,onStart,onCancel,onLocalNetwork}: {
  options:BoardMatchOptions;sides:readonly [string,string];onStart:(options:BoardMatchOptions)=>void;onCancel:()=>void;onLocalNetwork?:()=>void;
}) {
  const [draft,setDraft]=useState(()=>({...options}));
  return <>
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
    {onLocalNetwork && <View style={{gap:8,padding:12,borderRadius:14,backgroundColor:colors.blue}}>
      <Copy style={{fontWeight:'800'}}>Local network</Copy>
      <Copy>Play on two devices through a trusted Little Game Hub server. Your saved offline game stays unchanged.</Copy>
      <Button label="Play on local network" secondary onPress={onLocalNetwork}/>
    </View>}
    <Button label="Cancel" secondary onPress={onCancel}/>
    <Button label="Start new game" onPress={()=>onStart({...draft})}/>
  </>;
}
