import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, findNodeHandle, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DEBUG_DEFAULT_SHOT_LIMIT, DEBUG_ENEMY_LIMIT, DEBUG_MAX_SHOT_LIMIT, DEBUG_MIN_SHOT_LIMIT, isDebugPinValid, parseDebugShotLimit } from './debug';

interface Props { visible:boolean; canStart:boolean; onStart:(limit:number)=>void; onClose:()=>void }
function Action({label,onPress,secondary=false,disabled=false}:{label:string;onPress:()=>void;secondary?:boolean;disabled?:boolean}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} accessibilityState={{disabled}} onPress={onPress} style={[styles.button,secondary&&styles.secondary,disabled&&styles.disabled]}>
    <Text style={[styles.buttonText,secondary&&styles.secondaryText]}>{label}</Text>
  </Pressable>;
}

/** Local convenience gate, not authentication or a secret-storage boundary. */
export default function DebugMenu({visible,canStart,onStart,onClose}:Props) {
  const [unlocked,setUnlocked]=useState(false);
  const [pin,setPin]=useState('');
  const [limit,setLimit]=useState(String(DEBUG_DEFAULT_SHOT_LIMIT));
  const [error,setError]=useState('');
  const heading=useRef<Text>(null);
  useEffect(()=>{setPin('');setError('');},[visible]);
  function focusHeading() {
    if(Platform.OS==='web'||AppState.currentState==='background'||AppState.currentState==='inactive')return;
    const node=findNodeHandle(heading.current);if(node!=null)AccessibilityInfo.setAccessibilityFocus(node);
  }
  function close() {
    Keyboard.dismiss();setPin('');setError('');setUnlocked(false);setLimit(String(DEBUG_DEFAULT_SHOT_LIMIT));onClose();
  }
  function unlock() {
    const valid=isDebugPinValid(pin);setPin('');
    if(!valid){setError('Enter the correct four-digit PIN.');return;}
    Keyboard.dismiss();setError('');setUnlocked(true);
  }
  function start() {
    const parsed=parseDebugShotLimit(limit);
    if(parsed===null){setError(`Enter a whole number from ${DEBUG_MIN_SHOT_LIMIT} to ${DEBUG_MAX_SHOT_LIMIT}.`);return;}
    if(!canStart)return;
    Keyboard.dismiss();setError('');onStart(parsed);
  }
  return <Modal transparent animationType="none" visible={visible} onShow={focusHeading} onRequestClose={close}>
    <SafeAreaView style={styles.safe}><KeyboardAvoidingView style={styles.safe} behavior={Platform.OS==='ios'?'padding':undefined}>
      <View style={styles.scrim}><View accessibilityViewIsModal testID="polygon-panic-debug-menu" style={styles.dialog}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content} showsVerticalScrollIndicator>
          <Text ref={heading} accessibilityRole="header" style={styles.title}>{unlocked?'Debug menu':'Debug mode'}</Text>
          {!unlocked ? <>
            <Text style={styles.copy}>Enter the four-digit PIN to open performance testing.</Text>
            <Text style={styles.label}>Debug PIN</Text>
            <TextInput accessibilityLabel="Debug PIN" testID="polygon-panic-debug-pin" value={pin} onChangeText={setPin} keyboardType="number-pad" inputMode="numeric" secureTextEntry maxLength={4} autoComplete="off" autoCorrect={false} returnKeyType="done" onSubmitEditing={unlock} style={styles.input}/>
            {!!error&&<Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
            <Action label="Unlock debug menu" onPress={unlock}/>
          </> : <>
            <Text style={styles.copy}>All weapons maxed. No score or Campaign progress saved. Your player is invulnerable so the test keeps running.</Text>
            <Text style={styles.label}>Projectile slot limit</Text>
            <TextInput accessibilityLabel="Projectile slot limit" value={limit} onChangeText={setLimit} keyboardType="number-pad" inputMode="numeric" maxLength={5} autoComplete="off" autoCorrect={false} returnKeyType="done" onSubmitEditing={start} style={styles.input}/>
            <Text style={styles.copy}>{DEBUG_MIN_SHOT_LIMIT}–{DEBUG_MAX_SHOT_LIMIT} slots. High limits may cause severe stutter. These are test settings, not verified safe capacities.</Text>
            <View style={styles.presets}>{[96,192,384,768,1536,3072].map(value=><Pressable key={value} accessibilityRole="button" accessibilityLabel={`Use ${value} slots`} onPress={()=>{setLimit(String(value));setError('');}} style={styles.preset}><Text style={styles.secondaryText}>{value}</Text></Pressable>)}</View>
            <Text style={styles.copy}>2 moving enemies per simulation second. Up to {DEBUG_ENEMY_LIMIT} live enemies; the oldest is replaced when full. Aim and move with the usual sticks.</Text>
            <Text style={styles.copy}>Uses the same per-weapon slot allocation as Campaign. FPS measures animation callbacks, not GPU frames.</Text>
            {!!error&&<Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
            <Action label="Start debug game" onPress={start} disabled={!canStart}/>
          </>}
          <Action label="Back to game" secondary onPress={close}/>
        </ScrollView>
      </View></View>
    </KeyboardAvoidingView></SafeAreaView>
  </Modal>;
}
const styles=StyleSheet.create({
  safe:{flex:1},scrim:{flex:1,alignItems:'center',justifyContent:'center',padding:12,backgroundColor:'rgba(0,6,16,0.86)'},
  dialog:{width:'100%',maxWidth:520,maxHeight:'100%',minHeight:0,borderRadius:16,backgroundColor:'#102139',borderWidth:1,borderColor:'#527f97'},
  content:{padding:18,gap:12},title:{fontSize:24,fontWeight:'800',color:'#edfaff'},copy:{fontSize:14,lineHeight:20,color:'#c1d8e7'},label:{fontSize:15,fontWeight:'700',color:'#edfaff'},
  input:{minHeight:48,borderWidth:1,borderColor:'#7bbbd3',backgroundColor:'#07101e',borderRadius:8,padding:12,color:'#ffffff',fontSize:20},
  error:{color:'#ffb8b8',fontSize:15,lineHeight:21},button:{minHeight:48,justifyContent:'center',alignItems:'center',backgroundColor:'#70d3ef',borderRadius:10,padding:12},
  secondary:{backgroundColor:'#edfaff'},buttonText:{fontWeight:'800',fontSize:16,color:'#07101e',textAlign:'center'},secondaryText:{color:'#092239',fontSize:15,fontWeight:'700'},disabled:{opacity:0.45},
  presets:{flexDirection:'row',flexWrap:'wrap',gap:8},preset:{minHeight:48,minWidth:64,paddingHorizontal:12,alignItems:'center',justifyContent:'center',borderRadius:8,backgroundColor:'#d8eef6'},
});
