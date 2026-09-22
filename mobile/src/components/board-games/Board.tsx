import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Copy } from '../ui';

export interface BoardCell {
  id: string;
  label: string;
  content?: React.ReactNode;
  dark: boolean;
  selected?: boolean;
  legal?: boolean;
  disabled?: boolean;
  lastMove?: readonly ('from' | 'to' | 'path')[];
  forcedOrigin?: boolean;
  forcedDestination?: boolean;
}
export function Board({gameId, size, cells, flipped, onPress, winner}: {
  gameId: string; size: number; cells: readonly BoardCell[]; flipped: boolean; onPress: (id: string) => void; winner?: string;
}) {
  const ordered = flipped ? [...cells].reverse() : cells;
  const cellSize = size / 8;
  return <View testID={`${gameId}-board`} style={{width:size,height:size,flexDirection:'row',flexWrap:'wrap',overflow:'hidden'}}>
    {ordered.map(cell => <Pressable key={cell.id} testID={`${gameId}-square-${cell.id}`}
      accessibilityRole="button" accessibilityLabel={[cell.label,
        ...(cell.lastMove ?? []).map(role=>`Last move ${role}`),
        cell.forcedOrigin?'Required capture piece':null,
        cell.forcedDestination?'Required jump destination':null,
      ].filter(Boolean).join(', ')}
      accessibilityHint={cell.legal ? 'Legal destination. Activate to move here.' : undefined}
      accessibilityState={{selected:!!cell.selected, disabled:!!cell.disabled}}
      {...(Platform.OS === 'web' ? {'aria-pressed':!!cell.selected} : {})}
      disabled={!!cell.disabled} onPress={() => onPress(cell.id)}
      style={({pressed}) => ({width:cellSize,height:cellSize,alignItems:'center',justifyContent:'center',backgroundColor:cell.dark?'#7d9b91':'#e9eedf',opacity:pressed?0.8:1})}>
      <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" aria-hidden style={StyleSheet.absoluteFill}>
        <View style={{flex:1,alignItems:'center',justifyContent:'center'}}>{cell.content}</View>
        {size >= 280 && <Copy allowFontScaling={false} style={{position:'absolute',left:2,top:0,fontSize:Math.min(11,cellSize*0.19),lineHeight:12,color:'#18382e'}}>{cell.id}</Copy>}
        {!!cell.lastMove?.length && <View testID={`${gameId}-last-move-${cell.id}`} style={{position:'absolute',inset:3,borderWidth:2,borderColor:'#123b83'}}>
          <View style={[StyleSheet.absoluteFill,{borderWidth:1,borderColor:'#fff'}]}/>
        </View>}
        {cell.forcedOrigin && <View testID={`${gameId}-forced-origin-${cell.id}`} style={{position:'absolute',inset:cellSize*0.09,borderRadius:cellSize,borderWidth:2,borderColor:'#733600'}}>
          <View style={[StyleSheet.absoluteFill,{borderRadius:cellSize,borderWidth:1,borderColor:'#fff'}]}/>
        </View>}
        {cell.forcedDestination && <View testID={`${gameId}-forced-destination-${cell.id}`} style={{position:'absolute',alignSelf:'center',top:cellSize*0.23,width:cellSize*0.3,height:cellSize*0.3,transform:[{rotate:'45deg'}],backgroundColor:'#733600',borderWidth:2,borderColor:'#fff'}}/>}
        {cell.selected && <View testID={`${gameId}-selection-${cell.id}`} style={[StyleSheet.absoluteFill,{borderWidth:3,borderColor:'#173e35'}]}/>}
        {cell.legal && <View testID={`${gameId}-hint-${cell.id}`} style={{position:'absolute',bottom:cellSize*0.12,alignSelf:'center',width:Math.max(5,cellSize*0.14),height:Math.max(5,cellSize*0.14),borderRadius:20,backgroundColor:'#163f36',borderWidth:1,borderColor:'#fff'}}/>}
      </View>
    </Pressable>)}
    {winner && <View testID={`${gameId}-winner-banner`} pointerEvents="none" style={{position:'absolute',left:0,right:0,top:'35%',minHeight:size*0.3,justifyContent:'center',paddingHorizontal:size*0.04,paddingVertical:size*0.03,backgroundColor:'#18332d',borderTopWidth:2,borderBottomWidth:2,borderColor:'#fff9e9'}}>
      <Text accessibilityRole="header" accessibilityLiveRegion="assertive" accessibilityLabel={winner}
        adjustsFontSizeToFit numberOfLines={2} maxFontSizeMultiplier={1.2}
        style={{fontSize:Math.min(48,size/8),lineHeight:Math.min(58,size/7),fontWeight:'900',color:'#fff9e9',textAlign:'center'}}>{winner}</Text>
    </View>}
  </View>;
}
