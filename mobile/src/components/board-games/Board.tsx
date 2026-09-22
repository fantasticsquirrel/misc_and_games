import React from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Copy } from '../ui';

export interface BoardCell {
  id: string;
  label: string;
  content?: React.ReactNode;
  dark: boolean;
  selected?: boolean;
  legal?: boolean;
  disabled?: boolean;
}
export function Board({gameId, size, cells, flipped, onPress}: {
  gameId: string; size: number; cells: readonly BoardCell[]; flipped: boolean; onPress: (id: string) => void;
}) {
  const ordered = flipped ? [...cells].reverse() : cells;
  const cellSize = size / 8;
  return <View testID={`${gameId}-board`} style={{width:size,height:size,flexDirection:'row',flexWrap:'wrap',overflow:'hidden'}}>
    {ordered.map(cell => <Pressable key={cell.id} testID={`${gameId}-square-${cell.id}`}
      accessibilityRole="button" accessibilityLabel={cell.label}
      accessibilityHint={cell.legal ? 'Legal destination. Activate to move here.' : undefined}
      accessibilityState={{selected:!!cell.selected, disabled:!!cell.disabled}}
      {...(Platform.OS === 'web' ? {'aria-pressed':!!cell.selected} : {})}
      disabled={!!cell.disabled} onPress={() => onPress(cell.id)}
      style={({pressed}) => ({width:cellSize,height:cellSize,alignItems:'center',justifyContent:'center',backgroundColor:cell.dark?'#7d9b91':'#e9eedf',opacity:pressed?0.8:1})}>
      <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" aria-hidden style={StyleSheet.absoluteFill}>
        <View style={{flex:1,alignItems:'center',justifyContent:'center'}}>{cell.content}</View>
        {size >= 280 && <Copy allowFontScaling={false} style={{position:'absolute',left:2,top:0,fontSize:Math.min(11,cellSize*0.19),lineHeight:12,color:'#18382e'}}>{cell.id}</Copy>}
        {cell.selected && <View testID={`${gameId}-selection-${cell.id}`} style={[StyleSheet.absoluteFill,{borderWidth:3,borderColor:'#173e35'}]}/>}
        {cell.legal && <View testID={`${gameId}-hint-${cell.id}`} style={{position:'absolute',bottom:cellSize*0.12,alignSelf:'center',width:Math.max(5,cellSize*0.14),height:Math.max(5,cellSize*0.14),borderRadius:20,backgroundColor:'#163f36',borderWidth:1,borderColor:'#fff'}}/>}
      </View>
    </Pressable>)}
  </View>;
}
