import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, BackHandler, Platform, Pressable, StyleSheet, View, findNodeHandle, useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Copy, colors } from './components/ui';
import { GameLibrary } from './components/GameLibrary';
import { SaveWarning, SessionRecovery } from './components/SaveRecovery';
import { gameModules } from './games/registry';
import type { GameModule, LibrarySummary } from './games/types';
import { summarize } from './games/libraryResume';
import type { SessionParticipant, SessionRegistrar } from './games/session';
import { createStore, type GameStore } from './storage/store';
import { createAppMultiplayerClient } from './multiplayer/client';
import type { LanMultiplayerClient } from '@little-game-hub/multiplayer-client';
import { GameHeaderActionsProvider, type GameHeaderAction, type GameHeaderActionsHost } from './components/GameHeaderActions';

const localStore = createStore(AsyncStorage);
interface Selection { id: string; owner: number; recovery?: LibrarySummary }
export default function App({ store = localStore, multiplayer }: { store?: GameStore; multiplayer?: LanMultiplayerClient }) {
  const [networkClient] = useState(()=>multiplayer ?? createAppMultiplayerClient());
  const returnId = useRef<string | null>(null);
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const [selection, setSelection] = useState<Selection | null>(null);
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
  const { width, height, fontScale } = useWindowDimensions();
  const recovery = selection?.recovery;
  const layout = recovery ? 'standard' : active?.layout?.(width,height) ?? (active?.immersive ? 'immersive' : 'standard');
  const immersive = layout === 'immersive';
  const fullMap = immersive || layout === 'overlay';
  const titled = layout === 'titled';
  const title = active && titled ? active.title : 'Little Game Hub';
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
  function openGame(game:GameModule, summary:LibrarySummary) {
    const id = game.id;
    returnId.current = id;
    const blocked = !game.ownsRecovery && (summary.status==='unsupported' || summary.status==='damaged');
    participant.current = null;
    exitingOwner.current = null;
    setExiting(false);
    setSystemBackSignal(0);
    setSelection({ id, owner: ++owner.current, recovery:blocked ? summary : undefined });
  }
  return <SafeAreaProvider><SafeAreaView testID="app-safe" style={[local.safe, fullMap && local.immersiveSafe]}>
    <StatusBar style={fullMap ? "light" : "dark"}/>
    <View testID="app-page" style={[local.page, fullMap && local.immersivePage]}>
      {!fullMap && <View testID="game-header" style={[local.brand, titled && local.titledBrand]}>
        {width >= 500 && <View accessible={false} style={local.mark}>{[colors.teal,'#ddb271','#97bda6','#d6e4e9'].map(c => <View key={c} style={{ width: 13, height: 13, borderRadius: 4, backgroundColor: c }}/>)}</View>}
        <Copy testID="app-brand-title" accessibilityRole="header" accessibilityLabel={title} numberOfLines={1} maxFontSizeMultiplier={1.15}
          style={[local.brandName, titled && local.titledBrandName]}>{title}</Copy>
        {active && [...gameHeaderActions, {
          id:'library-exit',label:'All games',compactLabel:titled ? 'Games' : 'All games',onPress:exitGame,disabled:exiting,
        }].map(action => <Pressable
          key={action.id}
          ref={node => { if (node) headerActionNodes.current.set(action.id, node); else headerActionNodes.current.delete(action.id); }}
          accessibilityRole="button"
          accessibilityLabel={action.label}
          accessibilityState={{ disabled: exiting || !!action.disabled }}
          disabled={exiting || action.disabled}
          onPress={() => {
            if (exitingOwner.current !== null || owner.current !== selection?.owner) return;
            action.onPress();
          }}
          style={({ pressed }) => [local.headerAction, compactHeader && local.headerActionCompact, (exiting || action.disabled) && local.headerActionDisabled, pressed && !exiting && !action.disabled && local.headerActionPressed]}
        ><Copy numberOfLines={1} maxFontSizeMultiplier={1.05} style={[local.headerActionText, compactHeader && local.headerActionTextCompact]}>{compactHeader ? action.compactLabel : action.label}</Copy></Pressable>)}
      </View>}
      {!snapshot.ready ? <Copy>Loading…</Copy> : active && selection ? <>
        <SaveWarning store={store} snapshot={snapshot} playing/>
        {recovery && (recovery.status==='unsupported'||recovery.status==='damaged') ?
          <SessionRecovery key={selection.owner} reason={recovery.status}
            name={[active.title,recovery.mode].filter(Boolean).join(' · ')}
            replace={()=>{
              if (exitingOwner.current !== null || owner.current !== selection.owner) return;
              const codec = recovery.slot ?? active.session;
              if (store.discardProtectedSession(codec,snapshot.data.sessions[codec.id])) {
                openGame(active,summarize(active,store.getSnapshot().data));
              }
            }}/>
          : <GameHeaderActionsProvider host={headerHost}>
            <View testID="session-input-boundary" style={local.session} pointerEvents={exiting ? 'none' : 'auto'} accessibilityElementsHidden={exiting} importantForAccessibility={exiting ? 'no-hide-descendants' : 'auto'}>
              <active.Screen key={selection.owner} store={store} data={snapshot.data} onExit={exitGame} registerSession={registerSession} systemBackSignal={systemBackSignal} multiplayer={networkClient}/>
            </View>
          </GameHeaderActionsProvider>}
      </> : <GameLibrary store={store} snapshot={snapshot} returnId={returnId.current} open={openGame}/>}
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
  titledBrand: { gap: 2 },
  brandName: { flex: 1, fontWeight: '800', fontSize: 16 },
  titledBrandName: { flexShrink: 0, minWidth: 90 },
  headerAction: { minWidth: 48, minHeight: 48, paddingHorizontal: 8, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  headerActionCompact: { minWidth: 48, paddingHorizontal: 4 },
  headerActionText: { fontSize: 14, lineHeight: 18, fontWeight: '800', textAlign: 'center' },
  headerActionTextCompact: { fontSize: 12, lineHeight: 15 },
  headerActionDisabled: { opacity: 0.45 },
  headerActionPressed: { opacity: 0.75 },
  mark: { width: 30, height: 30, flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
});
