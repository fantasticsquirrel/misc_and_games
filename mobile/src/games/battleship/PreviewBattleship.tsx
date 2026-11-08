import React from 'react';
import { View } from 'react-native';
import { Copy } from '../../components/ui';
import { battleshipColors } from './theme';

export function PreviewBattleship() {
  return <View accessible={false} importantForAccessibility="no-hide-descendants" aria-hidden style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 }}>
    <View style={{ width: 190, height: 112, flexDirection: 'row', flexWrap: 'wrap', borderLeftWidth: 2, borderTopWidth: 2, borderColor: battleshipColors.grid }}>
      {Array.from({ length: 40 }, (_, index) => <View key={index} style={{ width: '12.5%', height: '20%', borderRightWidth: 1, borderBottomWidth: 1, borderColor: battleshipColors.grid, backgroundColor: [10, 11, 12, 20, 28, 36].includes(index) ? battleshipColors.sunk : battleshipColors.water }} />)}
    </View>
    <Copy style={{ fontWeight: '900', color: '#24444f' }}>SELECT · CONFIRM · FIRE</Copy>
  </View>;
}
