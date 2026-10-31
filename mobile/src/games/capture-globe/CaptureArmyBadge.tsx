import React from 'react';
import {StyleSheet,Text,View,type StyleProp,type ViewStyle} from 'react-native';
import Svg,{Path} from 'react-native-svg';
import {captureArmyBadgeMetrics,captureBadgeTextColor} from './armyBadgePresentation';
import type {CaptureMapStyle} from './mapStyleTheme';

/** Native text stays at screen resolution, with explicit line boxes and no inherited Copy padding. */
export const CaptureArmyBadge=React.memo(function CaptureArmyBadge({territoryId,ownerLabel,troops,color,mapStyle,size=24,compact=false,style}:{territoryId:string;ownerLabel:string;troops:number;color:string;mapStyle:CaptureMapStyle;size?:number;compact?:boolean;style?:StyleProp<ViewStyle>}){
  const m=captureArmyBadgeMetrics(size,ownerLabel,troops,mapStyle,compact),ink=captureBadgeTextColor(color),hex=mapStyle==='night-command';
  const text={color:ink,fontWeight:'900' as const,textAlign:'center' as const,includeFontPadding:false,textShadowRadius:0,padding:0,margin:0,flexShrink:0};
  return <View testID={`capture-marker-${territoryId}`} pointerEvents="none" style={[styles.root,{width:m.width,height:m.height,flexDirection:compact?'row':'column',gap:compact?2:0,borderRadius:mapStyle==='coastal-atlas'?m.height/2:5,borderWidth:hex?0:1,borderColor:'#000000',backgroundColor:hex?'transparent':color},style]}>
    {hex&&<Svg testID={`capture-hex-${territoryId}`} pointerEvents="none" width={m.width} height={m.height} viewBox={`0 0 ${m.width} ${m.height}`} style={StyleSheet.absoluteFill}><Path d={`M8 .5 L${m.width-8} .5 L${m.width-.5} ${m.height/2} L${m.width-8} ${m.height-.5} L8 ${m.height-.5} L.5 ${m.height/2} Z`} fill={color} stroke="#000000" strokeWidth={1}/></Svg>}
    {(!compact||ownerLabel==='N'||ownerLabel==='?')&&<Text testID={`capture-owner-${territoryId}`} allowFontScaling={false} numberOfLines={1} style={[text,{fontSize:m.ownerFont,lineHeight:m.ownerLine}]}>{ownerLabel}</Text>}
    <Text testID={`capture-troops-${territoryId}`} allowFontScaling={false} numberOfLines={1} style={[text,{fontSize:m.troopFont,lineHeight:m.troopLine}]}>{troops}</Text>
  </View>;
});
const styles=StyleSheet.create({root:{alignItems:'center',justifyContent:'center',overflow:'visible',flexShrink:0}});
