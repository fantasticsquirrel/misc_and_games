import React, { useEffect, useRef } from 'react';
import { AppState, ScrollView, StyleSheet, Text, View } from 'react-native';
import {captureWebFocusRestorer,focusCaptureElement,subscribeCapturePanelBack} from './panelPlatform';
import {DialogCloseButton} from '../../components/board-games/DialogCloseButton';
import { Button, colors, styles as uiStyles } from '../../components/ui';

/** Android Capture dialogs stay in the Activity window so blur remains observable. */
export function CaptureInWindowDialog({title,onClose,onBack,children,closeLabel='Close',hideCloseButton=false,dismissible=true,compact=false}: {
  title:string;onClose:()=>void;onBack?:()=>void;children:React.ReactNode;closeLabel?:string;hideCloseButton?:boolean;dismissible?:boolean;compact?:boolean;closeIcon?:boolean;
}) {
  const current=useRef({onClose,onBack,dismissible});current.current={onClose,onBack,dismissible};
  const heading=useRef<Text|null>(null),focused=useRef(false),panelRoot=useRef<View|null>(null);
  const focusHeading=()=>{
    if(focused.current||AppState.currentState!=='active')return;
    if(focusCaptureElement(heading.current))focused.current=true;
  };
  useEffect(()=>{
    let live=true;
    const restoreFocus=captureWebFocusRestorer(panelRoot.current);
    const unsubscribe=subscribeCapturePanelBack(()=>{
      if(!live)return false;
      if(current.current.dismissible)(current.current.onBack??current.current.onClose)();
      return true;
    });
    // A concealed panel may lay out while inactive. Foreground may focus its
    // heading, but never closes the panel, reveals a hand, or resumes work.
    const foreground=AppState.addEventListener('change',state=>{if(live&&state==='active')focusHeading();});
    return()=>{live=false;unsubscribe();foreground.remove();restoreFocus();};
  },[]);
  return <View ref={panelRoot} testID="capture-private-overlay" style={[styles.overlay,compact&&{padding:6}]}>
    <View testID="capture-private-dialog" accessibilityViewIsModal onAccessibilityEscape={()=>{if(dismissible)onClose();}} style={styles.dialog}>
      <View testID="capture-dialog-header" style={[styles.header,compact&&{paddingLeft:8}]}>
        <Text ref={heading} testID="capture-private-heading" accessibilityRole="header" onLayout={focusHeading} style={[uiStyles.copy,styles.heading,compact&&{fontSize:18,lineHeight:24}]}>{title}</Text>
        {dismissible&&!hideCloseButton&&<DialogCloseButton label={closeLabel} onPress={onClose}/>}
      </View>
      <ScrollView testID="capture-private-scroll" style={{flexGrow:0,flexShrink:1,minHeight:0}} contentContainerStyle={[styles.content,compact&&{padding:8,gap:8}]} showsVerticalScrollIndicator>
        {children}
      </ScrollView>
      {!hideCloseButton&&!dismissible&&<View testID="capture-dialog-footer" style={[styles.footer,compact&&{padding:6}]}><Button label={closeLabel} secondary onPress={onClose}/></View>}
    </View>
  </View>;
}

const styles=StyleSheet.create({
  overlay:{position:'absolute',top:0,right:0,bottom:0,left:0,zIndex:10,padding:12,alignItems:'center',justifyContent:'center',backgroundColor:'#18382dcc'},
  dialog:{width:'100%',maxWidth:480,maxHeight:'100%',minHeight:0,backgroundColor:colors.paper,borderRadius:18,overflow:'hidden'},
  header:{flexDirection:'row',alignItems:'center',paddingLeft:16,paddingRight:4,minHeight:56,flexShrink:0,borderBottomWidth:1,borderBottomColor:colors.line},
  content:{padding:16,gap:12},heading:{flex:1,paddingVertical:8,fontSize:24,lineHeight:30,fontWeight:'800'},
  footer:{padding:12,borderTopWidth:1,borderTopColor:colors.line,flexShrink:0},
});
