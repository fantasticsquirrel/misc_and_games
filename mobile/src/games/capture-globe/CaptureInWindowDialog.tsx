import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, AppState, BackHandler, findNodeHandle, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, colors, styles as uiStyles } from '../../components/ui';

/** Android Capture dialogs stay in the Activity window so blur remains observable. */
export function CaptureInWindowDialog({title,onClose,children,closeLabel='Close',dismissible=true,compact=false}: {
  title:string;onClose:()=>void;children:React.ReactNode;closeLabel?:string;dismissible?:boolean;compact?:boolean;
}) {
  const current=useRef({onClose,dismissible});current.current={onClose,dismissible};
  const heading=useRef<Text|null>(null),focused=useRef(false);
  const focusHeading=()=>{
    if(focused.current||AppState.currentState!=='active')return;
    const node=findNodeHandle(heading.current);
    if(node!=null){focused.current=true;AccessibilityInfo.setAccessibilityFocus(node);}
  };
  useEffect(()=>{
    let live=true;
    const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{
      if(!live)return false;
      if(current.current.dismissible)current.current.onClose();
      return true;
    });
    // A concealed panel may lay out while inactive. Foreground may focus its
    // heading, but never closes the panel, reveals a hand, or resumes work.
    const foreground=AppState.addEventListener('change',state=>{if(live&&state==='active')focusHeading();});
    return()=>{live=false;subscription.remove();foreground.remove();};
  },[]);
  return <View testID="capture-private-overlay" style={[styles.overlay,compact&&{padding:6}]}>
    <View testID="capture-private-dialog" accessibilityViewIsModal onAccessibilityEscape={()=>{if(dismissible)onClose();}} style={styles.dialog}>
      <ScrollView testID="capture-private-scroll" style={{flexGrow:0,flexShrink:1,minHeight:0}} contentContainerStyle={[styles.content,compact&&{padding:8,gap:8}]} showsVerticalScrollIndicator>
        <Text ref={heading} testID="capture-private-heading" accessibilityRole="header" onLayout={focusHeading} style={[uiStyles.copy,styles.heading,compact&&{fontSize:18,lineHeight:24}]}>{title}</Text>
        {children}
      </ScrollView>
      <View testID="capture-dialog-footer" style={[styles.footer,compact&&{padding:6}]}><Button label={closeLabel} secondary onPress={onClose}/></View>
    </View>
  </View>;
}

const styles=StyleSheet.create({
  overlay:{position:'absolute',top:0,right:0,bottom:0,left:0,zIndex:10,padding:12,alignItems:'center',justifyContent:'center',backgroundColor:'#18382dcc'},
  dialog:{width:'100%',maxWidth:480,maxHeight:'100%',minHeight:0,backgroundColor:colors.paper,borderRadius:18,overflow:'hidden'},
  content:{padding:16,gap:12},heading:{fontSize:24,lineHeight:30,fontWeight:'800'},
  footer:{padding:12,borderTopWidth:1,borderTopColor:colors.line,flexShrink:0},
});
