import React from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { BoardGameDialog } from '../../components/board-games/BoardGameDialog';
import { Copy } from '../../components/ui';
import { CaptureInWindowDialog } from './CaptureInWindowDialog';

/** Only mounted after a real local turn transition and when no reader is open. */
export function CaptureTurnNotice({playerNumber,color,onClose}:{
  playerNumber:number;color:string;detail:string;onClose:()=>void;
}) {
  const Dialog=Platform.OS==='android'?CaptureInWindowDialog:BoardGameDialog;
  return <Dialog closeIcon hideCloseButton {...(Platform.OS==='android'?{compact:true}:{})} title="Your turn" onClose={onClose}>
    <View testID="capture-your-turn" style={[styles.identity,{backgroundColor:color}]}>
      <Copy style={styles.player}>Player {playerNumber}</Copy>
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel="Okay" onPress={onClose} style={({pressed})=>[styles.okay,pressed&&{opacity:.8}]}><Copy style={styles.okayText}>Okay</Copy></Pressable>
  </Dialog>;
}
const styles=StyleSheet.create({
  okay:{minHeight:56,alignItems:'center',justifyContent:'center',borderRadius:12,backgroundColor:'#276f65',padding:12},
  okayText:{fontSize:20,lineHeight:26,fontWeight:'900',color:'#ffffff'},
  identity:{padding:10,borderRadius:14,borderWidth:2,borderColor:'#fff9e8',gap:5},
  player:{fontSize:28,lineHeight:34,fontWeight:'900',color:'#ffffff',textShadowColor:'#000000',textShadowRadius:2},
});
