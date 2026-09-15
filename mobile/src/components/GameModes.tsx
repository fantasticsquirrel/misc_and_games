import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Copy, colors } from './ui';

export function ModeButton({label,testID,onPress}:{label:string;testID:string;onPress:()=>void}) {
 return <Pressable accessibilityRole="button" accessibilityLabel="Modes" accessibilityHint={`Current mode: ${label}`} onPress={onPress} style={{minHeight:48,paddingHorizontal:10,paddingVertical:4,borderRadius:12,borderWidth:1,borderColor:colors.line,backgroundColor:colors.white,alignItems:'center',justifyContent:'center'}}>
  <Copy maxFontSizeMultiplier={1.2} style={{fontSize:16,lineHeight:20,fontWeight:'800'}}>Modes</Copy><Copy testID={testID} maxFontSizeMultiplier={1.2} style={{fontSize:12,lineHeight:16}}>{label}</Copy>
 </Pressable>;
}

export function GameModes<T extends string>({title,modes,value,onStart,onClose,children}:{title:string;modes:readonly {id:T;label:string;detail:string}[];value:T;onStart:(mode:T)=>void;onClose:()=>void;children?:React.ReactNode}) {
 const [selected,setSelected]=useState(value);
 return <Modal transparent animationType="none" visible onRequestClose={onClose}>
  <View style={local.scrim}><View testID="game-modes" accessibilityViewIsModal style={local.dialog}>
   <Copy accessibilityRole="header" style={local.title}>{title}</Copy>
   <ScrollView style={{flexShrink:1}} contentContainerStyle={{gap:10,paddingHorizontal:16,paddingBottom:12}}>
    <Copy>Starting a new game resets this run.</Copy>
    <View accessibilityRole="radiogroup" accessibilityLabel={title} style={{gap:8}}>
     {modes.map(mode=><Pressable key={mode.id} accessibilityRole="radio" accessibilityLabel={mode.label} accessibilityHint={mode.detail} aria-checked={selected===mode.id} accessibilityState={{checked:selected===mode.id}} onPress={()=>setSelected(mode.id)} style={[local.option,selected===mode.id && {backgroundColor:colors.mint,borderColor:colors.teal}]}>
      <Copy style={{fontWeight:'800'}}>{selected===mode.id?'●':'○'} {mode.label}</Copy><Copy>{mode.detail}</Copy>
     </Pressable>)}
    </View>{children}
   </ScrollView>
   <View style={local.actions}><View style={{flex:1}}><Button label="Cancel" secondary onPress={onClose}/></View><View style={{flex:1}}><Button label="Start new game" onPress={()=>onStart(selected)}/></View></View>
  </View></View>
 </Modal>;
}
const local=StyleSheet.create({
 scrim:{flex:1,padding:12,backgroundColor:'rgba(20,35,35,0.35)',alignItems:'center',justifyContent:'center'},
 dialog:{width:'100%',maxWidth:480,maxHeight:'100%',borderRadius:18,backgroundColor:colors.paper,overflow:'hidden'},
 title:{fontSize:22,fontWeight:'800',padding:16},
 option:{minHeight:48,borderRadius:12,borderWidth:1,borderColor:colors.line,padding:10,gap:2,backgroundColor:colors.white},
 actions:{flexDirection:'row',gap:8,padding:12,borderTopWidth:1,borderTopColor:colors.line},
});
