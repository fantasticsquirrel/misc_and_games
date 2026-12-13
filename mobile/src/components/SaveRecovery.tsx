import React, { useState } from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { GameStore, Snapshot } from '../storage/store';
import { Button, Copy, colors } from './ui';

export function SaveWarning({snapshot,store,playing=false}:{snapshot:Snapshot;store:GameStore;playing?:boolean}) {
  const [confirm,setConfirm] = useState<'reset'|'reload'|null>(null);
  if (!snapshot.error) return null;
  if (!snapshot.loadProblem) return <View style={styles.warning}>
    <Copy accessibilityRole="alert" style={{flexShrink:1}}>{snapshot.error}</Copy>
    <Button label="Try saving again" secondary disabled={snapshot.saving} onPress={store.retrySave}/>
  </View>;
  // Never rehydrate underneath a live game: its cleanup would checkpoint the
  // temporary position over the just-recovered file.
  if (playing) return <Copy accessibilityRole="alert" style={styles.notice}>Not saved. Return to the library to retry loading.</Copy>;
  const close = () => setConfirm(null);
  return <View style={styles.notice}>
    <Copy accessibilityRole="alert">{snapshot.error}</Copy>
    <View style={styles.buttons}>
      <Button label="Retry loading" onPress={()=>snapshot.temporary ? setConfirm('reload') : void store.retryLoad()}/>
      <Button label="Reset local saves" secondary onPress={()=>setConfirm('reset')}/>
    </View>
    {confirm && <Modal visible transparent onRequestClose={close}>
      <SafeAreaView style={styles.scrim}>
        <ScrollView style={styles.dialog} contentContainerStyle={styles.content} accessibilityViewIsModal>
          <Copy accessibilityRole="header" style={styles.title}>{confirm==='reset' ? 'Reset all local saves?' : 'Reload from storage?'}</Copy>
          <Copy>{confirm==='reset'
            ? 'This erases all games, records, settings and temporary progress on this device. It cannot be undone.'
            : 'A successful reload replaces your temporary progress with the saved games on this device.'}</Copy>
          <Button label="Cancel" onPress={close}/>
          <Button label={confirm==='reset' ? 'Erase all local saves' : 'Discard temporary progress and reload'} secondary
            onPress={()=>{close(); if (confirm==='reset') store.resetAfterLoadError(); else void store.retryLoad();}}/>
        </ScrollView>
      </SafeAreaView>
    </Modal>}
  </View>;
}

export function SessionRecovery({name,reason,replace}:{name:string;reason:'unsupported'|'damaged';replace:()=>void}) {
  const [confirm,setConfirm] = useState(false);
  return <ScrollView testID="session-recovery" contentContainerStyle={styles.content}>
    <Copy accessibilityRole="header" style={styles.title}>{name}</Copy>
    <Copy>{reason==='unsupported' ? 'This saved version is unsupported.' : 'This save is damaged.'} It has not been replaced.</Copy>
    {confirm ? <>
      <Copy>Replace this save? This cannot be undone. Other games and best scores stay intact.</Copy>
      <Button label="Cancel" onPress={()=>setConfirm(false)}/>
      <Button label="Confirm replacement" secondary onPress={replace}/>
    </> : <Button label="Replace saved game" secondary onPress={()=>setConfirm(true)}/>}
  </ScrollView>;
}
const styles = StyleSheet.create({
  warning:{backgroundColor:'#f9e4cb',borderRadius:12,padding:8,gap:8,flexDirection:'row',alignItems:'center'},
  notice:{backgroundColor:'#f9e4cb',borderRadius:12,padding:10,gap:8},
  buttons:{flexDirection:'row',flexWrap:'wrap',gap:8},
  title:{fontSize:22,fontWeight:'800',lineHeight:28},
  scrim:{flex:1,backgroundColor:'#18382dcc',alignItems:'center',justifyContent:'center',padding:16},
  dialog:{width:'100%',maxWidth:420,flexGrow:0,backgroundColor:colors.paper,borderRadius:18},
  content:{padding:16,gap:12},
});
