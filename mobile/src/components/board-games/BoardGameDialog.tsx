import React from 'react';
import { Modal, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Copy, colors } from '../ui';

export function BoardGameDialog({title,onClose,children,closeLabel='Close',dismissible=true}: {
  title:string;onClose:()=>void;children:React.ReactNode;closeLabel?:string;dismissible?:boolean;
}) {
  return <Modal visible transparent animationType="none" onRequestClose={dismissible?onClose:()=>undefined}>
    <SafeAreaView style={{flex:1,backgroundColor:'#18382dcc'}}>
      <View style={{flex:1,padding:12,alignItems:'center',justifyContent:'center'}}>
        <View testID="board-game-dialog" accessibilityViewIsModal style={{width:'100%',maxWidth:480,maxHeight:'100%',backgroundColor:colors.paper,borderRadius:18,overflow:'hidden'}}>
          <ScrollView style={{flexGrow:0}} contentContainerStyle={{padding:16,gap:12}}>
            <Copy accessibilityRole="header" style={{fontSize:24,lineHeight:30,fontWeight:'800'}}>{title}</Copy>
            {children}
          </ScrollView>
          <View style={{padding:12,borderTopWidth:1,borderTopColor:colors.line}}><Button label={closeLabel} secondary onPress={onClose}/></View>
        </View>
      </View>
    </SafeAreaView>
  </Modal>;
}
