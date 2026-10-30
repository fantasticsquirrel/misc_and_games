import React from 'react';
import {Pressable,View} from 'react-native';
import {Button,Copy} from '../../components/ui';
import {type CaptureMapStyle,type useCaptureMapStyle} from './mapStylePreference';

const OPTIONS:readonly {id:CaptureMapStyle;name:string;description:string;water:string;land:string;ink:string;accent:string}[]=[
 {id:'classic',name:'Classic',description:'Original colors and familiar map markers.',water:'#102c2e',land:'#a6b7a2',ink:'#173b3b',accent:'#fffdf0'},
 {id:'coastal-atlas',name:'Coastal Atlas',description:'Light seas, soft shorelines and quiet atlas colors.',water:'#b7ced0',land:'#cad3bd',ink:'#29444a',accent:'#f8f6e8'},
 {id:'night-command',name:'Night Command',description:'Dark seas, bright labels and gold selection cues.',water:'#102430',land:'#3f686c',ink:'#e5f0ef',accent:'#edc969'},
];
export function CaptureMapStylePicker({preference}:{preference:ReturnType<typeof useCaptureMapStyle>}){
 return <View testID="capture-map-style-picker" style={{gap:10}}>
  <Copy>Choose your map’s appearance. Saved on this device for local and LAN games, including spectating. Other players’ views and game rules stay unchanged.</Copy>
  {!preference.ready&&!preference.error&&<Copy>Loading your map style…</Copy>}
  {OPTIONS.map(option=>{const selected=preference.style===option.id;return <Pressable key={option.id} accessibilityRole="radio" accessibilityLabel={`${option.name} map style`} accessibilityState={{checked:selected,disabled:!preference.ready}} disabled={!preference.ready} onPress={()=>preference.setStyle(option.id)} style={{borderWidth:selected?2:1,borderColor:selected?'#34636a':'#aab8b3',borderRadius:12,padding:12,gap:8,opacity:preference.ready?1:.6,backgroundColor:'#f5f5eb'}}>
   <View style={{flexDirection:'row',alignItems:'center',gap:12}}>
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{width:64,height:52,borderRadius:8,backgroundColor:option.water,alignItems:'center',justifyContent:'center',overflow:'hidden'}}><View style={{width:45,height:33,borderRadius:option.id==='night-command'?5:14,backgroundColor:option.land,borderWidth:2,borderColor:option.accent,transform:[{rotate:'-12deg'}]}}/><View style={{position:'absolute',width:18,height:18,borderRadius:option.id==='night-command'?3:9,backgroundColor:option.water,borderWidth:2,borderColor:option.ink}}/></View>
    <View style={{flex:1,gap:3}}><Copy style={{fontWeight:'800'}}>{option.name}{selected?' · Selected':''}</Copy><Copy>{option.description}</Copy></View>
   </View>
  </Pressable>;})}
  {preference.saving&&<Copy>Saving your choice…</Copy>}
  {!!preference.error&&<><Copy accessibilityRole="alert">{preference.error}</Copy><Button label="Retry map style preference" secondary onPress={preference.retry}/></>}
 </View>;
}
