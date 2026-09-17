import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { DEBUG_ENEMY_LIMIT } from './debug';
interface Props { debug:{shotLimit:number;elapsedMs:number;spawnedEnemies:number}; shots:number; enemies:number; fps:number|null; frameMs:number|null }
export default function DebugHud({debug,shots,enemies,fps,frameMs}:Props) {
  const values=[
    ['FPS (JS)','fps',fps===null?'—':fps.toFixed(1)],
    ['FRAME','frame-ms',frameMs===null?'—':`${frameMs.toFixed(1)} ms`],
    ['SHOTS','shots',`${shots} / ${debug.shotLimit}`],
    ['ENEMIES','enemies',`${enemies} / ${DEBUG_ENEMY_LIMIT}`],
    ['SPAWNED','spawned',String(debug.spawnedEnemies)],
    ['SIM TIME','time',`${(debug.elapsedMs/1000).toFixed(1)} s`],
  ];
  return <View testID="polygon-panic-debug-hud" style={styles.hud}>
    <Text style={styles.title}>DEBUG · MAXED{ '\n' }INVULNERABLE</Text>
    {values.map(([label,id,value])=><View key={id} style={styles.stat}><Text maxFontSizeMultiplier={1.25} style={styles.label}>{label}</Text><Text testID={`polygon-panic-debug-${id}`} maxFontSizeMultiplier={1.25} style={styles.value}>{value}</Text></View>)}
  </View>;
}
const styles=StyleSheet.create({
  hud:{width:'100%',flexDirection:'row',flexWrap:'wrap',gap:4},title:{width:'100%',fontSize:10,lineHeight:13,color:'#a6efff',fontWeight:'800'},
  stat:{flexBasis:'46%',flexGrow:1,minWidth:0,padding:3,borderRadius:5,backgroundColor:'rgba(5,13,31,0.86)'},
  label:{fontSize:8,lineHeight:11,color:'#c1d8e7',fontWeight:'700'},value:{fontSize:12,lineHeight:16,color:'#ffffff',fontWeight:'800'},
});
