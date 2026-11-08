import React from 'react';
import { Modal, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {DialogCloseButton} from './DialogCloseButton';
import { Button, Copy, colors } from '../ui';

export function BoardGameDialog({title,onClose,onBack,children,footer,closeLabel='Close',hideCloseButton=false,dismissible=true,closeIcon=false}: {
  title:string;onClose:()=>void;onBack?:()=>void;children:React.ReactNode;footer?:React.ReactNode;closeLabel?:string;hideCloseButton?:boolean;dismissible?:boolean;closeIcon?:boolean;
}) {
  return <Modal visible transparent animationType="none" onRequestClose={dismissible?(onBack??onClose):()=>undefined}>
    <SafeAreaView style={{flex:1,backgroundColor:'#18382dcc'}}>
      <View style={{flex:1,padding:12,alignItems:'center',justifyContent:'center'}}>
        <View testID="board-game-dialog" accessibilityViewIsModal onAccessibilityEscape={closeIcon?()=>{if(dismissible)onClose();}:undefined} style={{width:'100%',maxWidth:480,maxHeight:'100%',backgroundColor:colors.paper,borderRadius:18,overflow:'hidden'}}>
          {closeIcon&&<View testID="board-dialog-header" style={{flexDirection:'row',alignItems:'center',paddingLeft:16,paddingRight:4,minHeight:56,flexShrink:0,borderBottomWidth:1,borderBottomColor:colors.line}}>
            <Copy accessibilityRole="header" style={{flex:1,paddingVertical:8,fontSize:24,lineHeight:30,fontWeight:'800'}}>{title}</Copy>
            {dismissible&&!hideCloseButton&&<DialogCloseButton label={closeLabel} onPress={onClose}/>}
          </View>}
          <ScrollView style={closeIcon?{flexGrow:0,flexShrink:1,minHeight:0}:{flexGrow:0}} contentContainerStyle={{padding:16,gap:12}}>
            {!closeIcon&&<Copy accessibilityRole="header" style={{fontSize:24,lineHeight:30,fontWeight:'800'}}>{title}</Copy>}
            {children}
          </ScrollView>
          {footer?<View testID="board-dialog-footer" style={{padding:12,borderTopWidth:1,borderTopColor:colors.line,flexShrink:0}}>{footer}</View>
            :!hideCloseButton&&(!closeIcon||!dismissible)&&<View style={{padding:12,borderTopWidth:1,borderTopColor:colors.line,flexShrink:0}}><Button label={closeLabel} secondary onPress={onClose}/></View>}
        </View>
      </View>
    </SafeAreaView>
  </Modal>;
}
