import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { BackHandler, Platform, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Button, Copy, colors, styles } from './components/ui';
import { gameModules } from './games/registry';
import { createStore, type GameStore } from './storage/store';

const localStore = createStore(AsyncStorage);
export default function App({ store = localStore }: { store?: GameStore }) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const [activeId, setActiveId] = useState<string | null>(null);
  const active = gameModules.find(game => game.id === activeId);
  const { width, fontScale } = useWindowDimensions();
  const columns = width >= 680 && fontScale < 1.5;
  useEffect(() => { void store.hydrate(); }, [store]);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (activeId !== null) { setActiveId(null); return true; }
      return false;
    });
    return () => sub.remove();
  }, [activeId]);
  return <SafeAreaProvider><SafeAreaView style={local.safe}>
    <StatusBar style="dark"/>
    <ScrollView contentContainerStyle={local.page}>
      <View style={local.brand}>
        <View accessible={false} style={local.mark}>{[colors.teal,'#ddb271','#97bda6','#d6e4e9'].map(c => <View key={c} style={{ width: 13, height: 13, borderRadius: 4, backgroundColor: c }}/>)}</View>
        <Copy style={{ fontWeight: '800', fontSize: 16, letterSpacing: 0.4 }}>Little Game Hub</Copy>
        <View style={{ flex: 1 }}/>
        {width >= 500 && <View style={local.badge}><Copy style={styles.eyebrow}>OFFLINE · NO ADS</Copy></View>}
      </View>
      {!snapshot.ready ? <Copy accessibilityRole="header" style={styles.title}>Opening your game shelf…</Copy> : <>
        {snapshot.error && <View style={local.warning}><Copy>{snapshot.error}</Copy><Button label="Try saving again" secondary onPress={store.retrySave}/></View>}
        {active ? <>
          <View testID="game-header" style={[local.gameHeader, (width < 500 || fontScale >= 1.5) && { flexDirection: 'column', alignItems: 'flex-start' }]}>
            <Button label="All games" secondary onPress={() => setActiveId(null)}/>
            <View style={{ flex: 1 }}><Copy accessibilityRole="header" style={styles.title}>{active.title}</Copy><Copy style={styles.subtitle}>{active.description}</Copy></View>
          </View>
          <active.Screen key={active.id} store={store} data={snapshot.data}/>
        </> : <>
          <View style={local.hero}><Copy style={styles.eyebrow}>YOUR LITTLE POCKET OF PLAY</Copy><Copy accessibilityRole="header" style={local.headline}>Let's play.</Copy><Copy style={[styles.subtitle, { fontSize: 19, lineHeight: 29 }]}>Pick a classic. Make it your own best.</Copy></View>
          <View style={[local.library, { flexDirection: columns ? 'row' : 'column' }]}>
            {gameModules.map(game => <View key={game.id} testID={`game-card-${game.id}`} style={[local.card, columns && { flex: 1 }]}>
              <View style={[local.art, { backgroundColor: game.accent }]}><game.Preview/></View>
              <View style={local.cardBody}>
                <Copy style={styles.eyebrow}>{game.category}</Copy>
                <Copy accessibilityRole="header" style={styles.title}>{game.title}</Copy>
                <Copy style={styles.subtitle}>{game.description}</Copy>
                <View style={local.bestRow}><Copy style={{ color: colors.muted, fontSize: 14 }}>PERSONAL BEST</Copy><Copy style={{ fontWeight: '800', fontSize: 21 }}>{snapshot.data.best[game.id] ?? 0}</Copy></View>
                <Button label={`Play ${game.title}`} onPress={() => setActiveId(game.id)}/>
              </View>
            </View>)}
          </View>
          <View style={local.footer}><View style={styles.dot}/><Copy style={[styles.subtitle, { fontSize: 14 }]}>No rush. No ads. Just one more go.</Copy></View>
        </>}
        <Copy style={local.saveStatus}>{snapshot.error ? 'Playing on this device · save needs attention' : snapshot.saving ? 'Saving on this device…' : 'Progress stays on this device'}</Copy>
      </>}
    </ScrollView>
  </SafeAreaView></SafeAreaProvider>;
}
const local = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  page: { padding: 24, paddingBottom: 32, width: '100%', maxWidth: 1168, alignSelf: 'center', gap: 24 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 42 },
  mark: { width: 30, height: 30, flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  badge: { paddingHorizontal: 15, paddingVertical: 8, borderRadius: 50, borderWidth: 1, borderColor: colors.line },
  hero: { gap: 10, marginTop: 8, marginBottom: 8 },
  headline: { fontSize: 54, lineHeight: 66, fontWeight: '800' },
  library: { gap: 24 },
  card: { borderWidth: 1, borderColor: colors.line, borderRadius: 26, overflow: 'hidden', backgroundColor: colors.white },
  art: { minHeight: 220, alignItems: 'center', justifyContent: 'center' },
  cardBody: { padding: 24, gap: 10 },
  bestRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 12, marginTop: 4, flexWrap: 'wrap' },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, flexWrap: 'wrap', marginTop: 2 },
  gameHeader: { flexDirection: 'row', gap: 20, alignItems: 'center' },
  warning: { backgroundColor: '#f9e4cb', borderRadius: 16, padding: 16, gap: 12 },
  saveStatus: { color: colors.muted, fontSize: 12, textAlign: 'center', marginTop: 4 },
});
