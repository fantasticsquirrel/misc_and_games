import React from 'react';
import { View } from 'react-native';
import { Button, Copy, GameStage } from '../ui';

export function BoardGameLayout({title,status,board,onFlip,onNew,onHelp,onResume}: {
  title:string; status:string; board:(size:number)=>React.ReactNode;
  onFlip:()=>void; onNew:()=>void; onHelp:()=>void; onResume?:()=>void;
}) {
  return <GameStage title={title} board={board} stats={<Copy testID="board-game-status" accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.2} style={{fontWeight:'700',fontSize:16,lineHeight:20}}>{status}</Copy>}>
    <View style={{gap:8}}>
      <View style={{flexDirection:'row',gap:8}}>
        {onResume && <View style={{flex:1}}><Button label="Resume computer" secondary onPress={onResume}/></View>}
        <View style={{flex:1}}><Button label="Flip board" secondary onPress={onFlip}/></View>
      </View>
      <View style={{flexDirection:'row',gap:8}}>
        <View style={{flex:1}}><Button label="New game" secondary onPress={onNew}/></View>
        <View style={{flex:1}}><Button label="How to play" secondary onPress={onHelp}/></View>
      </View>
    </View>
  </GameStage>;
}
