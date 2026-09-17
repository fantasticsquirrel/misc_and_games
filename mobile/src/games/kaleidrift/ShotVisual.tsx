import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { Shot } from './engine';

export interface ShotVisualProps {
  shot: Shot;
  scale: number;
  effects: 'full' | 'reduced';
}

/** Weapon identity is carried by the body, never only by optional effects. */
export function ShotVisual({shot, scale, effects}: ShotVisualProps) {
  const heading = (shot.angle ?? Math.atan2(shot.vy, shot.vx)) * 180 / Math.PI;
  const transform = [{rotate:`${heading}deg`}];
  if (shot.kind === 'laser') return <View pointerEvents="none" testID={`polygon-panic-shot-${shot.id}`} style={[styles.laser,{left:shot.x*scale,top:shot.y*scale-Math.max(1,2*scale),width:(shot.laserLength ?? 110)*scale,height:Math.max(3,4*scale),transform}]}/>;
  const rapid = shot.weapon === 'rapid';
  const width = rapid ? Math.max(8,12*scale) : shot.radius*2*scale;
  const height = rapid ? Math.max(3,4*scale) : shot.radius*2*scale;
  const tailLength = Math.max(8,16*scale);
  return <>
    {effects === 'full' && <View pointerEvents="none" testID={`polygon-panic-shot-tail-${shot.id}`} style={[styles.tail,{left:shot.x*scale-tailLength/2,top:shot.y*scale-Math.max(1,scale),width:tailLength,height:Math.max(2,2*scale),transform},rapid && styles.rapidTail]}/>}
    <View pointerEvents="none" testID={`polygon-panic-shot-${shot.id}`} style={[styles.shot,{left:shot.x*scale-width/2,top:shot.y*scale-height/2,width,height,backgroundColor:shot.kind==='rocket'?'#ffb36d':'#f9f4c4'},rapid && styles.rapid,rapid && {transform}]}/>
  </>;
}

const styles = StyleSheet.create({
  shot: {position:'absolute',borderRadius:100},
  rapid: {backgroundColor:'#62e8ff',borderRadius:1},
  tail: {position:'absolute',borderRadius:100,backgroundColor:'rgba(249,244,196,0.34)'},
  rapidTail: {backgroundColor:'rgba(98,232,255,0.34)'},
  laser: {position:'absolute',borderRadius:100,transformOrigin:'left center',backgroundColor:'#ff8bf5',shadowColor:'#ff8bf5',shadowOpacity:0.85,shadowRadius:5},
});
