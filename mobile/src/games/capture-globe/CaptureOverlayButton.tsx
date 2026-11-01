import React, { forwardRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Copy } from '../../components/ui';
import { capturePlayerDarkColor, useCapturePlayerColor } from './CapturePlayerTheme';

/** A touch-sized control that leaves the map visible around (and beneath) it. */
export const CaptureOverlayButton=forwardRef<View,{
  label:string;onPress:()=>void;accessibilityLabel?:string;accessibilityHint?:string;selected?:boolean;disabled?:boolean;testID?:string;color?:string;
}>(function CaptureOverlayButton({label,onPress,accessibilityLabel=label,accessibilityHint,selected,disabled=false,testID,color},ref){
  const themeColor=useCapturePlayerColor(),baseColor=color??themeColor,playerColor=baseColor&&baseColor!=='#112b2b'?capturePlayerDarkColor(baseColor):'#112b2b';
  return <Pressable ref={ref} testID={testID} accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityHint={accessibilityHint}
    accessibilityState={{disabled,selected}} disabled={disabled} onPress={onPress}
    style={({pressed})=>[styles.button,{backgroundColor:`${playerColor}${pressed&&!disabled?'f2':'d9'}`},selected&&{borderColor:'#fff8e7',borderWidth:2},disabled&&styles.disabled]}>
    <Copy maxFontSizeMultiplier={1.3} style={styles.label}>{label}</Copy>
  </Pressable>;
});

const styles=StyleSheet.create({
  button:{minWidth:48,minHeight:48,paddingHorizontal:13,paddingVertical:10,borderRadius:14,borderWidth:1,borderColor:'#dfd9bb66',backgroundColor:'#112b2bd9',alignItems:'center',justifyContent:'center'},
  label:{maxWidth:'100%',flexShrink:1,textAlign:'center',fontSize:14,lineHeight:20,fontWeight:'800',color:'#fff8e7'},
  disabled:{opacity:.5},
});
