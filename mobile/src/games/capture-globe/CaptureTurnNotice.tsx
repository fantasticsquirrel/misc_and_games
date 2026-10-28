import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { BoardGameDialog } from '../../components/board-games/BoardGameDialog';
import { Copy } from '../../components/ui';
import { CaptureInWindowDialog } from './CaptureInWindowDialog';

/** Only mounted after a real local turn transition and when no reader is open. */
export function CaptureTurnNotice({playerNumber,color,detail,onClose}:{
  playerNumber:number;color:string;detail:string;onClose:()=>void;
}) {
  const Dialog=Platform.OS==='android'?CaptureInWindowDialog:BoardGameDialog;
  return <Dialog closeIcon title="Your turn" closeLabel="Let's play" onClose={onClose}>
    <View testID="capture-your-turn" style={[styles.identity,{backgroundColor:color}]}>
      <Copy style={styles.player}>Player {playerNumber}</Copy>
      <Copy style={styles.ready}>Ready for your move.</Copy>
    </View>
    <Copy accessibilityLiveRegion="assertive" style={styles.detail}>{detail}</Copy>
    <Copy>Take your time. Close this message when you’re ready to play.</Copy>
  </Dialog>;
}
const styles=StyleSheet.create({
  identity:{padding:18,borderRadius:14,borderWidth:2,borderColor:'#fff9e8',gap:5},
  player:{fontSize:28,lineHeight:34,fontWeight:'900',color:'#ffffff',textShadowColor:'#000000',textShadowRadius:2},
  ready:{fontSize:16,lineHeight:22,fontWeight:'800',color:'#ffffff',textShadowColor:'#000000',textShadowRadius:2},
  detail:{fontSize:18,lineHeight:24,fontWeight:'800'},
});
