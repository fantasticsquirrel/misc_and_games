import React from 'react';
import {Pressable,StyleSheet,View,Text} from 'react-native';

const PIPS:Readonly<Record<number,readonly number[]>>={1:[4],2:[0,8],3:[0,4,8],4:[0,2,6,8],5:[0,2,4,6,8],6:[0,2,3,5,6,8]};
/** Original, resolution-independent die artwork. Commander and fortress totals may reach 8. */
export function CaptureDie({face,attacker=false,size=26}:{face:number;attacker?:boolean;size?:number}){
  if(face===7||face===8)return <View testID={`capture-die-${attacker?'attacker':'defender'}-${face}`} accessible={false} style={[styles.die,{width:size,height:size,alignItems:'center',justifyContent:'center',borderRadius:size*.18,backgroundColor:attacker?'#ad282d':'#fffaf0'}]}><Text style={{fontWeight:'900',fontSize:size*.52,color:attacker?'#fffaf0':'#172b26'}}>{face}</Text></View>;
  if(!PIPS[face])return null;
  return <View testID={`capture-die-${attacker?'attacker':'defender'}-${face}`} accessible={false} style={[styles.die,{width:size,height:size,borderRadius:size*.18,backgroundColor:attacker?'#ad282d':'#fffaf0',borderColor:attacker?'#ffd3cf':'#25332f'}]}>
    {Array.from({length:9},(_,index)=><View key={index} testID={PIPS[face]!.includes(index)?'capture-die-pip':undefined} style={{position:'absolute',width:size*.14,height:size*.14,borderRadius:size*.07,left:size*(.19+(index%3)*.24),top:size*(.19+Math.floor(index/3)*.24),backgroundColor:PIPS[face]!.includes(index)?attacker?'#fffaf0':'#172b26':'transparent'}}/>)}
  </View>;
}

/** Count selection, not simulated roll faces. The first N dice are highlighted. */
export function CaptureDiceSelector({max,value,onChange,disabled=false}:{max:number;value:number;onChange:(count:number)=>void;disabled?:boolean}){
  const count=Math.max(0,Math.min(3,Math.floor(max))),selected=Math.max(1,Math.min(count,value));
  return <View accessibilityRole="radiogroup" accessibilityLabel="Attack dice count" style={styles.selector}>
    {Array.from({length:count},(_,index)=>{const amount=index+1,highlighted=amount<=selected;return <Pressable key={amount} testID={`capture-dice-select-${amount}`} accessibilityRole="radio" accessibilityLabel={`Select ${amount} attack ${amount===1?'die':'dice'}`} accessibilityHint={`Selects ${amount} ${amount===1?'die':'dice'} for one attack roll.`} accessibilityState={{checked:amount===selected,disabled}} disabled={disabled} onPress={()=>onChange(amount)} style={[styles.choice,highlighted&&styles.highlighted,disabled&&{opacity:.5}]}>
      <CaptureDie face={amount} attacker={highlighted} size={30}/>
    </Pressable>;})}
  </View>;
}
const styles=StyleSheet.create({
  die:{borderWidth:1.5,flexShrink:0},selector:{flexDirection:'row',gap:8,flexWrap:'wrap'},
  choice:{minWidth:48,minHeight:48,alignItems:'center',justifyContent:'center',borderWidth:2,borderColor:'#7a857f',borderRadius:10,backgroundColor:'#f5f0e1'},
  highlighted:{borderColor:'#8c2428',backgroundColor:'#f5d1c7'},
});
