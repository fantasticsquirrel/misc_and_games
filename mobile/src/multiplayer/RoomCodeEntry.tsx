import React, {useLayoutEffect, useRef, useState} from 'react';
import {StyleSheet, TextInput, View} from 'react-native';
import {Button, Copy, colors} from '../components/ui';

/** Match the client/server alphabet without mapping lookalikes or truncating a paste. */
export function normalizeRoomCodeDraft(raw:string):string|null {
  const code=raw.trim().replace(/[a-z]/g,character=>character.toUpperCase());
  return /^(?:[A-HJ-NP-Z2-9]{4}|[A-HJ-NP-Z2-9]{10})$/.test(code)?code:null;
}

export function RoomCodeEntry({value,onChange,onJoin,onWatch,disabled=false}:{
  value:string;onChange:(value:string)=>void;onJoin:(code:string)=>void;onWatch:(code:string)=>void;disabled?:boolean;
}) {
  const draft=useRef(value);
  const [error,setError]=useState<string|null>(null);
  useLayoutEffect(()=>{draft.current=value;},[value]);
  const submit=(watch:boolean,raw=draft.current)=>{
    if(disabled)return;
    const code=normalizeRoomCodeDraft(raw);
    if(!code){setError('Enter the 4-character room code from the host. Older 10-character codes also work. Codes use letters (not I or O) and numbers 2–9.');return;}
    setError(null);(watch?onWatch:onJoin)(code);
  };
  return <View style={local.group}>
    <Copy style={local.label}>Room code</Copy>
    <TextInput accessibilityLabel="Room code" value={value} editable={!disabled}
      // Never rewrite the controlled native buffer during Android composing/editing.
      // Validation happens on the action, not per keystroke or blur.
      onChangeText={raw=>{draft.current=raw;setError(null);onChange(raw);}}
      onSubmitEditing={event=>submit(false,event.nativeEvent.text)}
      autoCapitalize="none" autoCorrect={false} spellCheck={false} autoComplete="off"
      keyboardType="default" returnKeyType="go" placeholder="4-character code" style={local.input}/>
    {error&&<Copy accessibilityLiveRegion="polite" style={local.error}>{error}</Copy>}
    <Copy style={local.hint}>Use the room code after connecting to the host. This is not a pairing code or certificate PIN.</Copy>
    <View style={local.actions}>
      <View style={local.action}><Button label="Join room" disabled={disabled||!value.trim()} onPress={()=>submit(false)}/></View>
      <View style={local.action}><Button label="Watch room" secondary disabled={disabled||!value.trim()} onPress={()=>submit(true)}/></View>
    </View>
    <Copy style={local.hint}>Watch without taking a player slot, even after the match starts. Older 10-character room codes still work.</Copy>
  </View>;
}
const local=StyleSheet.create({group:{gap:8},label:{fontWeight:'800'},input:{minHeight:48,borderWidth:1,borderColor:colors.line,borderRadius:12,paddingHorizontal:12,paddingVertical:9,fontSize:18,color:colors.ink,backgroundColor:colors.paper},actions:{flexDirection:'row',flexWrap:'wrap',gap:8},action:{flexGrow:1,minWidth:128},hint:{fontSize:13,lineHeight:18,color:colors.muted},error:{color:'#923a20',fontSize:14,lineHeight:20}});
