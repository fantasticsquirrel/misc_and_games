import React from 'react';
import { Platform, Switch, View } from 'react-native';
import { Copy } from '../../components/ui';
import { captureAlertCapabilities, unlockCaptureTurnSound, useCaptureAlertSettings } from './turnAlerts';

export function CaptureTurnAlertSettings(){
  const {settings,ready,set}=useCaptureAlertSettings();
  const supported=captureAlertCapabilities();
  return <View testID="capture-turn-alert-settings" style={{gap:6}}>
    <Copy style={{fontWeight:'800'}}>Turn preferences</Copy>
    <Copy>Quiet by default. Alerts only while playing in the foreground.</Copy>
    {(['sound','vibration'] as const).map(kind=><View key={kind} style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8}}>
      <Copy>{kind==='sound'?'Short sound':'Vibration'}{!supported[kind]?' (unavailable here)':''}</Copy>
      <Switch accessible accessibilityLabel={`Your-turn ${kind}`} value={settings[kind]} disabled={!ready||!supported[kind]}
        onValueChange={value=>{if(kind==='sound'&&value)unlockCaptureTurnSound();set({[kind]:value});}}/>
    </View>)}
    {Platform.OS==='web'&&settings.sound&&<Copy>If browser sound is quiet after reopening, switch sound off and on once.</Copy>}
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8}}>
      <Copy style={{flex:1}}>Warn before skipping a legal fortification</Copy>
      <Switch accessible accessibilityLabel="Warn about unused fortification" value={settings.warnUnusedFortify} disabled={!ready}
        onValueChange={warnUnusedFortify=>set({warnUnusedFortify})}/>
    </View>
  </View>;
}
