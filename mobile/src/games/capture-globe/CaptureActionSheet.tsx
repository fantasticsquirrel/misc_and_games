import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,ScrollView,StyleSheet,Text,View,useWindowDimensions} from 'react-native';
import {DialogCloseButton} from '../../components/board-games/DialogCloseButton';
import {captureWebFocusRestorer,focusCaptureElement,subscribeCapturePanelBack} from './panelPlatform';
import {Copy,colors} from '../../components/ui';

/** Compact, nonmodal action surface. Never blocks map inspection or submits a move on dismissal. */
export function captureActionSheetLayout(width:number,height:number){
  const landscape=width>height&&width>=560;
  return {landscape,width:Math.max(1,Math.min(landscape?360:480,landscape?Math.max(280,width*.45):width-16,width-16)),maxHeight:Math.max(48,height-16)};
}
export function CaptureActionSheet({title,onClose,onBack,children,closeLabel='Close',hideCloseButton=false,dismissible=true,onMinimize,minimized=false,onRestore,footer,onPanelLayout}: {
  title:string;onClose:()=>void;onBack?:()=>void;children:React.ReactNode;closeLabel?:string;hideCloseButton?:boolean;dismissible?:boolean;closeIcon?:boolean;
  onMinimize?:()=>void;minimized?:boolean;onRestore?:()=>void;footer?:React.ReactNode;onPanelLayout?:(size:{width:number;height:number})=>void;
}){
  const window=useWindowDimensions(),[space,setSpace]=useState<{width:number;height:number}|null>(null),layout=captureActionSheetLayout(space?.width??window.width,space?.height??window.height);
  const measure=({nativeEvent:{layout:value}}:{nativeEvent:{layout:{width:number;height:number}}})=>setSpace(current=>current?.width===value.width&&current.height===value.height?current:{width:value.width,height:value.height});
  const [panelSize,setPanelSize]=useState<{width:number;height:number}|null>(null);
  const reportPanel=useRef(onPanelLayout);reportPanel.current=onPanelLayout;
  useEffect(()=>{
    // Wait for the safe-area container and its final width before consuming a battle camera request.
    if(space&&panelSize&&Math.abs(panelSize.width-layout.width)<1&&panelSize.height<=layout.maxHeight+1)
      reportPanel.current?.(panelSize);
  },[space,panelSize,layout.width,layout.maxHeight,minimized]);
  const heading=useRef<Text|null>(null),restore=useRef<View|null>(null),panelRoot=useRef<View|null>(null);
  const current=useRef({onClose,onBack,dismissible,onMinimize,minimized});current.current={onClose,onBack,dismissible,onMinimize,minimized};
  const focus=()=>{if(AppState.currentState!=='active')return;focusCaptureElement(minimized?restore.current:heading.current);};
  useEffect(()=>{
    const restoreFocus=captureWebFocusRestorer(panelRoot.current);
    const unsubscribe=subscribeCapturePanelBack(()=>{
      const value=current.current;
      // A mandatory response stays pending when minimized; Back must not dismiss it.
      if(value.minimized)return !value.dismissible;
      if(value.onMinimize)value.onMinimize();else if(value.dismissible)(value.onBack??value.onClose)();
      return true;
    });return()=>{unsubscribe();restoreFocus();};
  },[]);
  useEffect(()=>{focus();},[minimized]);
  if(minimized)return <View ref={panelRoot} testID="capture-action-minimized" onLayout={measure} pointerEvents="box-none" style={styles.overlay}>
    <Pressable ref={restore} testID="capture-action-restore" accessibilityRole="button" accessibilityLabel="Resume battle response" onLayout={focus} onPress={onRestore} style={styles.restore}>
      <Copy style={styles.restoreText}>Battle awaiting response</Copy><Copy style={styles.restoreAction}>Resume ↑</Copy>
    </Pressable>
  </View>;
  return <View ref={panelRoot} testID="capture-action-overlay" onLayout={measure} pointerEvents="box-none" style={[styles.overlay,layout.landscape?styles.landscape:styles.portrait]}>
    <View testID="capture-action-sheet" onLayout={({nativeEvent:{layout}})=>setPanelSize(current=>current?.width===layout.width&&current.height===layout.height?current:{width:layout.width,height:layout.height})} accessibilityViewIsModal={false} onAccessibilityEscape={()=>{if(onMinimize)onMinimize();else if(dismissible)onClose();}} style={[styles.sheet,{width:layout.width,maxHeight:layout.maxHeight}]}>
      <View style={styles.header}>
        <Text ref={heading} testID="capture-action-heading" accessibilityRole="header" onLayout={focus} style={styles.heading}>{title}</Text>
        {onMinimize&&<Pressable testID="capture-action-minimize" accessibilityRole="button" accessibilityLabel="Minimize battle response" onPress={onMinimize} style={styles.headerButton}><Text accessible={false} allowFontScaling={false} style={styles.mark}>−</Text></Pressable>}
        {dismissible&&!hideCloseButton&&<DialogCloseButton label={closeLabel} onPress={onClose}/>}
      </View>
      <ScrollView testID="capture-action-scroll" style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator>{children}</ScrollView>
      {footer&&<View testID="capture-action-footer" style={styles.footer}>{footer}</View>}
    </View>
  </View>;
}
const styles=StyleSheet.create({
  overlay:{position:'absolute',top:0,right:0,bottom:0,left:0,zIndex:12,padding:8},
  landscape:{alignItems:'flex-end',justifyContent:'center'},portrait:{alignItems:'center',justifyContent:'flex-end'},
  sheet:{minHeight:0,backgroundColor:colors.paper,borderRadius:12,borderWidth:1,borderColor:'#607169',overflow:'hidden',elevation:7,shadowColor:'#000',shadowOpacity:.22,shadowRadius:8},
  header:{flexDirection:'row',alignItems:'center',paddingLeft:10,minHeight:48,borderBottomWidth:1,borderBottomColor:colors.line,flexShrink:0},
  heading:{flex:1,minWidth:0,paddingVertical:6,fontSize:18,lineHeight:22,fontWeight:'800',color:colors.ink},
  headerButton:{width:48,minHeight:48,alignItems:'center',justifyContent:'center'},mark:{fontSize:28,lineHeight:30,color:colors.ink},
  scroll:{flexGrow:0,flexShrink:1,minHeight:0},content:{padding:10,gap:6},footer:{padding:10,paddingTop:6,flexShrink:0},
  restore:{position:'absolute',right:8,bottom:8,minHeight:48,maxWidth:300,paddingVertical:8,paddingHorizontal:12,backgroundColor:colors.paper,borderRadius:10,borderWidth:2,borderColor:colors.teal,elevation:7,flexDirection:'row',alignItems:'center',gap:12},
  restoreText:{flexShrink:1,fontSize:14,lineHeight:18,fontWeight:'700'},restoreAction:{fontSize:15,lineHeight:20,fontWeight:'900',color:colors.teal},
});
