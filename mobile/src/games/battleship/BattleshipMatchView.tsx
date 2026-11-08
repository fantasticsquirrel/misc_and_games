import React, { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import type { BattleshipCell, BattleshipProjection } from '@little-game-hub/game-battleship';
import { Button, Copy, colors } from '../../components/ui';
import { BattleshipBoard, battleshipCoordinate } from './BattleshipBoard';
import { battleshipBoardLayout, type BattleshipLayoutSize } from './layout';

function PickerChoice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <Pressable
    accessibilityRole="radio"
    accessibilityLabel={label}
    accessibilityState={{ checked: selected }}
    onPress={onPress}
    style={[styles.pickerChoice, selected && styles.pickerSelected]}
  ><Copy style={styles.pickerText}>{label.replace(/^Target (?:row|column) /, '')}</Copy></Pressable>;
}

export function BattleshipMatchView({
  projection, pending = false, computerThinking = false, terminalStatus, onFire,
}: {
  projection: BattleshipProjection;
  pending?: boolean;
  computerThinking?: boolean;
  terminalStatus?: string;
  onFire?: (cell: BattleshipCell) => void;
}) {
  const window = useWindowDimensions();
  const [measured, setMeasured] = useState<BattleshipLayoutSize | null>(null);
  const [webScrollFallback, setWebScrollFallback] = useState(false);
  const { wide, size: boardSize } = battleshipBoardLayout(window, measured, webScrollFallback ? 76 : 520, webScrollFallback ? 64 : 96);
  const [tab, setTab] = useState<'targets' | 'fleet' | 'player-1' | 'player-2'>('targets');
  const [target, setTarget] = useState<{ row: number | null; col: number | null }>({ row: null, col: null });
  const viewer = projection.viewerActorId;
  const viewerIndex = viewer === null ? -1 : projection.players.findIndex(player => player.actorId === viewer);
  const viewerPlayer = projection.players[Math.max(0, viewerIndex)]!;
  const opponent = projection.players.find(player => player.actorId !== viewerPlayer.actorId) ?? projection.players[1]!;
  const fired = useMemo(() => new Set(viewerPlayer.shots.map(shot => `${shot.row}:${shot.col}`)), [viewerPlayer.shots]);
  const selected = target.row === null || target.col === null ? null : { row: target.row, col: target.col };
  const selectedWasFired = !!selected && fired.has(`${selected.row}:${selected.col}`);
  const canFire = !terminalStatus && !!viewer && projection.phase === 'combat' && projection.turnActorId === viewer && !pending && !!onFire;
  useEffect(() => {
    setTarget({ row: null, col: null });
  }, [projection.turnNumber, projection.viewerActorId, projection.phase]);
  useEffect(() => { setTab(viewer === null ? 'player-1' : 'targets'); }, [viewer]);
  const select = (cell: BattleshipCell) => {
    if (!canFire) return;
    setTarget(current => current.row === cell.row && current.col === cell.col
      ? { row: null, col: null } : { row: cell.row, col: cell.col });
  };
  const completedWinnerId = projection.outcome.status === 'completed' ? projection.outcome.winnerId : null;
  const completedWinnerIndex = completedWinnerId === null
    ? -1 : projection.players.findIndex(player => player.actorId === completedWinnerId);
  const status = terminalStatus ?? (projection.phase === 'completed'
    ? projection.outcome.status === 'completed' ? `${projection.outcome.winnerId === viewer ? 'You win' : viewer ? 'You lose' : `Player ${Math.max(1, completedWinnerIndex + 1)} wins`} · ${projection.outcome.reason === 'resignation' ? 'resignation' : 'fleet destroyed'}` : 'Game complete'
    : projection.phase === 'setup' ? `${projection.players.filter(player => player.ready).length} of 2 players ready`
    : projection.turnActorId === viewer ? 'Your turn · select a target'
    : computerThinking ? `Computer thinking · Player ${Math.max(1, projection.players.findIndex(player => player.actorId === projection.turnActorId) + 1)}`
    : `Player ${Math.max(1, projection.players.findIndex(player => player.actorId === projection.turnActorId) + 1)} to fire`);
  const shotPlayer = viewer === null
    ? projection.players[tab === 'player-2' ? 1 : 0]!
    : viewerPlayer;
  const board = tab !== 'fleet'
    ? <BattleshipBoard rules={projection.rules} mode="target" shots={shotPlayer.shots} selected={selected} onPress={viewer ? select : undefined} disabled={!canFire} size={boardSize} />
    : projection.ownFleet
      ? <BattleshipBoard rules={projection.rules} mode="own" fleet={projection.ownFleet} shots={opponent.shots} disabled size={boardSize} />
      : <View style={[styles.hiddenFleet, { width: boardSize, height: boardSize }]}><Copy>Fleet hidden for this view.</Copy></View>;
  const header = <>
    <Copy accessibilityRole="header" style={styles.title}>Battleship</Copy>
    <Copy accessibilityLiveRegion="polite" style={styles.status}>{status}</Copy>
    <View style={styles.tabs} accessibilityRole="tablist">
      {viewer ? <>
        <View style={styles.tab}><Button label="Targets" secondary={tab !== 'targets'} onPress={() => setTab('targets')} /></View>
        <View style={styles.tab}><Button label="My fleet" secondary={tab !== 'fleet'} onPress={() => setTab('fleet')} /></View>
      </> : <>
        <View style={styles.tab}><Button label="Player 1 targets" secondary={tab !== 'player-1'} onPress={() => setTab('player-1')} /></View>
        <View style={styles.tab}><Button label="Player 2 targets" secondary={tab !== 'player-2'} onPress={() => setTab('player-2')} /></View>
      </>}
    </View>
  </>;
  const measure = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (Platform.OS === 'web' && height < 96) setWebScrollFallback(true);
    setMeasured(previous => previous?.width === width && previous.height === height ? previous : { width, height });
  };
  return <View testID="battleship-match-root" style={[styles.root, webScrollFallback && styles.webScrollFallback]} onLayout={measure}>
    {!wide && header}
    <View style={[styles.body, wide && styles.bodyWide]}>
      <View style={{ width: boardSize, height: boardSize, alignSelf: wide ? 'flex-start' : 'center' }}>{board}</View>
      <ScrollView testID="battleship-controls" style={styles.controlScroll} contentContainerStyle={styles.controls} keyboardShouldPersistTaps="handled">
        {wide && header}
        {viewer !== null && tab === 'targets' && projection.phase === 'combat' && !terminalStatus && <>
          <Copy style={styles.label}>{selected ? `Selected ${battleshipCoordinate(selected)}` : canFire ? 'Select a target' : 'Targeting unavailable'}</Copy>
          {selectedWasFired && <Copy accessibilityLiveRegion="polite">{battleshipCoordinate(selected!)} already has a confirmed result. Change either row or column.</Copy>}
          <Copy>Grid taps select only. Confirm sends one shot.</Copy>
          <Copy style={styles.label}>Accessible target picker</Copy>
          <Copy>Row</Copy>
          <ScrollView horizontal contentContainerStyle={styles.pickerRow} showsHorizontalScrollIndicator>
            {Array.from({ length: projection.rules.boardSize }, (_, row) => <PickerChoice key={row} label={`Target row ${row + 1}`} selected={target.row === row} onPress={() => {
              if (canFire) setTarget(current => ({ ...current, row }));
            }} />)}
          </ScrollView>
          <Copy>Column</Copy>
          <ScrollView horizontal contentContainerStyle={styles.pickerRow} showsHorizontalScrollIndicator>
            {Array.from({ length: projection.rules.boardSize }, (_, col) => <PickerChoice key={col} label={`Target column ${String.fromCharCode(65 + col)}`} selected={target.col === col} onPress={() => {
              if (canFire) setTarget(current => ({ ...current, col }));
            }} />)}
          </ScrollView>
          <Button label={selected ? `Confirm ${battleshipCoordinate(selected)}` : 'Confirm shot'} disabled={!selected || selectedWasFired || !canFire} onPress={() => {
            if (!selected || selectedWasFired || !canFire) return;
            onFire?.(selected);
            setTarget({ row: null, col: null });
          }} />
        </>}
        <Copy style={styles.label}>{viewer === null ? `Player ${shotPlayer === projection.players[1] ? 2 : 1} confirmed shots` : 'Confirmed shots'} · {shotPlayer.shots.length}</Copy>
        {shotPlayer.shots.length === 0 ? <Copy>No confirmed shots yet.</Copy> : shotPlayer.shots.slice(-8).reverse().map(shot => <Copy key={`${shot.row}:${shot.col}`}>
          {battleshipCoordinate(shot)} · {shot.result}{shot.sunkShip ? ` · ${shot.sunkShip.id} sunk` : ''}
        </Copy>)}
        <Copy style={styles.legend}>○ miss · × hit · ■ sunk · ▰ your ship · ◎ selected</Copy>
      </ScrollView>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0, gap: 6 },
  webScrollFallback: { flexGrow: 0, flexShrink: 0, minHeight: 320 },
  title: { fontSize: 21, lineHeight: 25, fontWeight: '900' },
  status: { fontSize: 15, lineHeight: 20, fontWeight: '800' },
  tabs: { flexDirection: 'row', gap: 6 },
  tab: { flex: 1 },
  body: { flex: 1, minHeight: 0, gap: 8 },
  bodyWide: { flexDirection: 'row' },
  controlScroll: { flex: 1, minHeight: 0 },
  controls: { gap: 7, paddingBottom: 12 },
  label: { fontWeight: '900' },
  pickerRow: { gap: 5, paddingVertical: 2 },
  pickerChoice: { minWidth: 48, minHeight: 48, borderWidth: 2, borderRadius: 9, borderColor: colors.line, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  pickerSelected: { borderColor: colors.teal, backgroundColor: colors.mint },
  pickerText: { fontWeight: '900' },
  hiddenFleet: { alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.line, backgroundColor: '#eaf4f7' },
  legend: { color: colors.muted, fontWeight: '700' },
});
