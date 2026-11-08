import React from 'react';
import { View } from 'react-native';
import { Copy } from '../../components/ui';

export function PreviewBattleship() {
  return <View accessible={false} importantForAccessibility="no-hide-descendants" aria-hidden style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 }}>
    <View style={{ width: 190, height: 112, flexDirection: 'row', flexWrap: 'wrap', borderLeftWidth: 2, borderTopWidth: 2, borderColor: '#5d7a86' }}>
      {Array.from({ length: 40 }, (_, index) => <View key={index} style={{ width: '12.5%', height: '20%', borderRightWidth: 1, borderBottomWidth: 1, borderColor: '#78919a', backgroundColor: [10, 11, 12, 20, 28, 36].includes(index) ? '#9dabae' : '#eaf4f7' }} />)}
    </View>
    <Copy style={{ fontWeight: '900', color: '#24444f' }}>SELECT · CONFIRM · FIRE</Copy>
  </View>;
}
