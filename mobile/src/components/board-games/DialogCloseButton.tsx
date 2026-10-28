import React from 'react';
import {Pressable,StyleSheet,Text} from 'react-native';

/** Small window-style mark with a full accessible touch target. */
export function DialogCloseButton({onPress,label='Close'}:{onPress:()=>void;label?:string}){
  return <Pressable testID="dialog-close-x" accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.target}>
    <Text accessible={false} allowFontScaling={false} style={styles.mark}>×</Text>
  </Pressable>;
}
const styles=StyleSheet.create({
  target:{minWidth:48,minHeight:48,width:48,height:48,flexShrink:0,alignItems:'center',justifyContent:'center'},
  mark:{fontSize:26,lineHeight:30,fontWeight:'500',color:'#24302b'},
});
