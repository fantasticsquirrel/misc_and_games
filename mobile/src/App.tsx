import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, BackHandler, Platform, Pressable, ScrollView, StyleSheet, View, findNodeHandle, useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Button, Copy, colors, styles } from './components/ui';
import { isBreakoutScoreKey } from './games/breakout/engine';
import { isKaleidriftScoreKey } from './games/kaleidrift/engine';
import { gameModules } from './games/registry';
import { hasLibrarySave } from './games/libraryResume';
import { useCaptureLandscape } from './games/capture-globe/landscape';
import type { SessionParticipant, SessionRegistrar } from './games/session';
import { isSnakeDifficultyScoreKey } from './games/snake/modes';
import { createStore, type GameStore } from './storage/store';
import { createAppMultiplayerClient } from './multiplayer/client';
import type { LanMultiplayerClient } from '@little-game-hub/multiplayer-client';
import { GameHeaderActionsProvider, type GameHeaderAction, type GameHeaderActionsHost } from './components/GameHeaderActions';

const localStore = createStore(AsyncStorage);
function highestModeBest(best: Record<string, number>, legacyKey: string, isModeScoreKey: (id: string) => boolean) {
  return Math.max(0,...Object.entries(best).filter(([id]) => id === legacyKey || isModeScoreKey(id)).map(([,value]) => value));
}
function libraryBest(gameId: string, best: Record<string, number>) {
  if (gameId === 'snake') return highestModeBest(best,'snake',isSnakeDifficultyScoreKey);
  if (gameId === 'breakout') return highestModeBest(best,'breakout',isBreakoutScoreKey);
  if (gameId === 'kaleidrift') return highestModeBest(best,'kaleidrift',isKaleidriftScoreKey);
  return best[gameId] ?? 0;
}
export default function App({ store = localStore, multiplayer }: { store?: GameStore; multiplayer?: LanMultiplayerClient }) {
  const networkClient = useRef(multiplayer ?? createAppMultiplayerClient()).current;
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const [selection, setSelection] = useState<{ id: string; owner: number } | null>(null);
  const activeId = selection?.id ?? null;
  const owner = useRef(0);
  const participant = useRef<{ value: SessionParticipant; owner: number } | null>(null);
  const exitingOwner = useRef<number | null>(null);
  const [exiting, setExiting] = useState(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const registerSession = useCallback<SessionRegistrar>(value => {
    if (!selection || owner.current !== selection.owner) return () => {};
    const registration = { value, owner: selection.owner };
    participant.current = registration;
    return () => { if (participant.current === registration) participant.current = null; };
  }, [selection]);
  const exitGame = useCallback(() => {
    if (!selection || owner.current !== selection.owner || exitingOwner.current !== null) return;
    const exitOwner = selection.owner;
    exitingOwner.current = exitOwner;
    setExiting(true);
    // Freeze input/simulation synchronously; keep the screen alive until its write drains.
    participant.current?.value.suspendAndSave();
    void store.flush().then(() => {
      if (!mounted.current || owner.current !== exitOwner) return;
      participant.current = null;
      exitingOwner.current = null;
      setExiting(false);
      setSelection(null);
    });
  }, [selection, store]);
  const [systemBackSignal, setSystemBackSignal] = useState(0);
  const [headerRegistrations, setHeaderRegistrations] = useState<ReadonlyMap<symbol, { readonly owner: number; readonly actions: readonly GameHeaderAction[] }>>(() => new Map());
  const headerActionNodes = useRef(new Map<string, React.ElementRef<typeof Pressable>>());
  const active = gameModules.find(game => game.id === activeId);
  // Decode only while the library is visible, not on every gameplay checkpoint.
  const resumable = useMemo(()=>new Set(activeId===null&&snapshot.ready
    ?gameModules.filter(game=>hasLibrarySave(game,snapshot.data)).map(game=>game.id):[]),
    [activeId,snapshot.ready,snapshot.data.sessions,snapshot.data.progress2048]);
  const captureLandscape = useCaptureLandscape() && activeId === 'capture-globe';
  const immersive = active?.immersive === true;
  const fullMap = immersive || captureLandscape;
  const { width, fontScale } = useWindowDimensions();
  const wideGrid = width >= 680 && fontScale < 1.5;
  const headerHost = useMemo<GameHeaderActionsHost>(() => ({
    set(actionOwner, actions) {
      setHeaderRegistrations(current => {
        const next = new Map(current);
        next.set(actionOwner, { owner: owner.current, actions });
        return next;
      });
    },
    clear(actionOwner) {
      setHeaderRegistrations(current => {
        if (!current.has(actionOwner)) return current;
        const next = new Map(current);
        next.delete(actionOwner);
        return next;
      });
    },
    restoreFocus(id) {
      const node = headerActionNodes.current.get(id);
      if (!node) return;
      if (Platform.OS === 'web') node.focus();
      else {
        const handle = findNodeHandle(node);
        if (handle !== null) AccessibilityInfo.setAccessibilityFocus(handle);
      }
    },
  }), []);
  const gameHeaderActions = useMemo(() => Array.from(headerRegistrations.values())
    .filter(registration => registration.owner === selection?.owner)
    .flatMap(registration => registration.actions)
    .sort((left, right) => (left.order ?? 0) - (right.order ?? 0)), [headerRegistrations, selection?.owner]);
  const compactHeader = width < 600 || fontScale > 1.25;
  const battleshipHeader = activeId === 'battleship';
  useEffect(() => { void store.hydrate(); }, [store]);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (activeId !== null) {
        if (exitingOwner.current !== null) return true;
        const registered = participant.current;
        if (registered?.owner === owner.current && registered.value.handleBack?.()) return true;
        if (immersive) setSystemBackSignal(signal => signal + 1);
        else exitGame();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [activeId, immersive, exitGame]);
  function openGame(id: string) {
    participant.current = null;
    exitingOwner.current = null;
    setExiting(false);
    setSystemBackSignal(0);
    setSelection({ id, owner: ++owner.current });
  }
  return <SafeAreaProvider><SafeAreaView testID="app-safe" style={[local.safe, fullMap && local.immersiveSafe]}>
    <StatusBar style={fullMap ? "light" : "dark"}/>
    <View testID="app-page" style={[local.page, fullMap && local.immersivePage]}>
      {!fullMap && <View testID="game-header" style={[local.brand, battleshipHeader && local.battleshipBrand]}>
        {width >= 500 && <View accessible={false} style={local.mark}>{[colors.teal,'#ddb271','#97bda6','#d6e4e9'].map(c => <View key={c} style={{ width: 13, height: 13, borderRadius: 4, backgroundColor: c }}/>)}</View>}
        <Copy testID="app-brand-title" accessibilityRole="header" accessibilityLabel={battleshipHeader ? 'Battleship' : 'Little Game Hub'} numberOfLines={1} maxFontSizeMultiplier={1.15}
          style={[local.brandName, battleshipHeader && local.battleshipBrandName]}>{battleshipHeader ? 'Battleship' : 'Little Game Hub'}</Copy>
        {battleshipHeader && gameHeaderActions.map(action => <Pressable
          key={action.id}
          ref={node => { if (node) headerActionNodes.current.set(action.id, node); else headerActionNodes.current.delete(action.id); }}
          accessibilityRole="button"
          accessibilityLabel={action.label}
          accessibilityState={{ disabled: exiting || !!action.disabled }}
          disabled={exiting || action.disabled}
          onPress={() => {
            if (exitingOwner.current !== null || owner.current !== selection?.owner || activeId !== 'battleship') return;
            action.onPress();
          }}
          style={({ pressed }) => [local.headerAction, compactHeader && local.headerActionCompact, (exiting || action.disabled) && local.headerActionDisabled, pressed && !exiting && !action.disabled && local.headerActionPressed]}
        ><Copy numberOfLines={1} maxFontSizeMultiplier={1.05} style={[local.headerActionText, compactHeader && local.headerActionTextCompact]}>{compactHeader ? action.compactLabel : action.label}</Copy></Pressable>)}
        {battleshipHeader && <Pressable accessibilityRole="button" accessibilityLabel="All games" accessibilityState={{ disabled: exiting }} disabled={exiting}
          onPress={exitGame} style={({ pressed }) => [local.headerAction, compactHeader && local.headerActionCompact, exiting && local.headerActionDisabled, pressed && !exiting && local.headerActionPressed]}>
          <Copy numberOfLines={1} maxFontSizeMultiplier={1.05} style={[local.headerActionText, compactHeader && local.headerActionTextCompact]}>{compactHeader ? 'Games' : 'All games'}</Copy>
        </Pressable>}
        {active && !battleshipHeader && <Button label="All games" secondary disabled={exiting} onPress={exitGame}/>}
      </View>}
      {!snapshot.ready ? <Copy>Loading…</Copy> : <>
        {snapshot.error && <View style={local.warning}><Copy style={{ flexShrink: 1 }}>{snapshot.error}</Copy><Button label="Try saving again" secondary onPress={store.retrySave}/></View>}
        {active ? <GameHeaderActionsProvider host={headerHost}><View testID="session-input-boundary" style={local.session} pointerEvents={exiting ? 'none' : 'auto'} accessibilityElementsHidden={exiting} importantForAccessibility={exiting ? 'no-hide-descendants' : 'auto'}>
          <active.Screen key={selection!.owner} store={store} data={snapshot.data} onExit={exitGame} registerSession={registerSession} systemBackSignal={systemBackSignal} multiplayer={networkClient}/>
        </View></GameHeaderActionsProvider> :
          <ScrollView testID="library-scroll" contentContainerStyle={local.libraryScroll}>
            <View testID="library-grid" style={[local.library, wideGrid && local.libraryWide]}>
              {gameModules.map(game => <View key={game.id} testID={`game-card-${game.id}`} style={[local.card, wideGrid && local.wideCard]}>
                <View style={[local.art, { backgroundColor: game.accent }]}><game.Preview/></View>
                <View style={local.cardBody}>
                  <Copy accessibilityRole="header" style={styles.title}>{game.title}</Copy>
                  {game.description && <Copy style={styles.subtitle}>{game.description}</Copy>}
                  {game.showBest !== false && <View style={local.bestRow}><Copy style={styles.subtitle}>Best</Copy><Copy style={{ fontWeight: '800', fontSize: 21 }}>{libraryBest(game.id,snapshot.data.best)}</Copy></View>}
                  {resumable.has(game.id)&&<Copy style={styles.subtitle}>Saved game</Copy>}
                  <Button label={`${resumable.has(game.id)?'Continue':'Play'} ${game.title}`} onPress={() => openGame(game.id)}/>
                </View>
              </View>)}
            </View>
          </ScrollView>}
      </>}
    </View>
  </SafeAreaView></SafeAreaProvider>;
}
const local = StyleSheet.create({
  session: { flex: 1, minHeight: 0 },
  safe: { flex: 1, backgroundColor: colors.paper },
  immersiveSafe: { backgroundColor: '#07101e' },
  page: { flex: 1, minHeight: 0, padding: 12, width: '100%', maxWidth: 1168, alignSelf: 'center', gap: 12 },
  immersivePage: { padding: 0, width:'100%', maxWidth: '100%', alignSelf: 'stretch', gap: 0, backgroundColor: '#07101e' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
  battleshipBrand: { gap: 2 },
  brandName: { flex: 1, fontWeight: '800', fontSize: 16 },
  battleshipBrandName: { flexShrink: 0, minWidth: 90 },
  headerAction: { minWidth: 48, minHeight: 48, paddingHorizontal: 8, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  headerActionCompact: { minWidth: 40, paddingHorizontal: 4 },
  headerActionText: { fontSize: 14, lineHeight: 18, fontWeight: '800', textAlign: 'center' },
  headerActionTextCompact: { fontSize: 12, lineHeight: 15 },
  headerActionDisabled: { opacity: 0.45 },
  headerActionPressed: { opacity: 0.75 },
  mark: { width: 30, height: 30, flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  libraryScroll: { width:'100%', paddingBottom:12 },
  library: { width:'100%', gap:20 },
  libraryWide: { flexDirection:'row', flexWrap:'wrap', justifyContent:'space-between' },
  wideCard: { width:'48.5%', flexGrow:0, flexShrink:0 },
  card: { borderWidth: 1, borderColor: colors.line, borderRadius: 24, overflow: 'hidden', backgroundColor: colors.white },
  art: { height: 190, alignItems: 'center', justifyContent: 'center' },
  cardBody: { padding: 20, gap: 12 },
  bestRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  warning: { backgroundColor: '#f9e4cb', borderRadius: 12, padding: 8, gap: 8, flexDirection: 'row', alignItems: 'center' },
});
