import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import type { BattleshipCell, BattleshipProjection } from '@little-game-hub/game-battleship';
import { Button, Copy, colors } from '../../components/ui';
import { BattleshipBoard, battleshipCoordinate } from './BattleshipBoard';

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
  projection, pending = false, computerThinking = false, onFire,
}: {
  projection: BattleshipProjection;
  pending?: boolean;
  computerThinking?: boolean;
  onFire?: (cell: BattleshipCell) => void;
}) {
  const window = useWindowDimensions();
  const wide = window.width >= 600 && window.width > window.height;
  const boardSize = Math.max(120, Math.min(520, window.width - (wide ? 300 : 24), window.height - (wide ? 150 : 330)));
  const [tab, setTab] = useState<'targets' | 'fleet'>('targets');
  const [selected, setSelected] = useState<BattleshipCell | null>(null);
  const [notice, setNotice] = useState('');
  const viewer = projection.viewerActorId;
  const viewerPlayer = projection.players.find(player => player.actorId === viewer) ?? projection.players[0]!;
  const opponent = projection.players.find(player => player.actorId !== viewerPlayer.actorId) ?? projection.players[1]!;
  const fired = useMemo(() => new Set(viewerPlayer.shots.map(shot => `${shot.row}:${shot.col}`)), [viewerPlayer.shots]);
  const canFire = !!viewer && projection.phase === 'combat' && projection.turnActorId === viewer && !pending && !!onFire;
  useEffect(() => {
    setSelected(null);
    setNotice('');
  }, [projection.turnNumber, projection.viewerActorId, projection.phase]);
  const select = (cell: BattleshipCell) => {
    if (!canFire) return;
    if (fired.has(`${cell.row}:${cell.col}`)) {
      setNotice(`${battleshipCoordinate(cell)} already has a confirmed result. Choose an unknown cell.`);
      return;
    }
    setNotice('');
    setSelected(current => current?.row === cell.row && current.col === cell.col ? null : cell);
  };
  const status = projection.phase === 'completed'
    ? projection.outcome.status === 'completed' ? `${projection.outcome.winnerId === viewer ? 'You win' : viewer ? 'You lose' : `${projection.outcome.winnerId} wins`} · ${projection.outcome.reason === 'resignation' ? 'resignation' : 'fleet destroyed'}` : 'Game complete'
    : projection.phase === 'setup' ? `${projection.players.filter(player => player.ready).length} of 2 players ready`
    : projection.turnActorId === viewer ? 'Your turn · select a target'
    : computerThinking ? `Computer thinking · Player ${Math.max(1, projection.players.findIndex(player => player.actorId === projection.turnActorId) + 1)}`
    : `Player ${Math.max(1, projection.players.findIndex(player => player.actorId === projection.turnActorId) + 1)} to fire`;
  const board = tab === 'targets'
    ? <BattleshipBoard rules={projection.rules} mode="target" shots={viewerPlayer.shots} selected={selected} onPress={select} disabled={!canFire} size={boardSize} />
    : projection.ownFleet
      ? <BattleshipBoard rules={projection.rules} mode="own" fleet={projection.ownFleet} shots={opponent.shots} disabled size={boardSize} />
      : <View style={[styles.hiddenFleet, { width: boardSize, height: boardSize }]}><Copy>Fleet hidden for this view.</Copy></View>;
  const header = <>
    <Copy accessibilityRole="header" style={styles.title}>Battleship</Copy>
    <Copy accessibilityLiveRegion="polite" style={styles.status}>{status}</Copy>
    <View style={styles.tabs} accessibilityRole="tablist">
      <View style={styles.tab}><Button label="Targets" secondary={tab !== 'targets'} onPress={() => setTab('targets')} /></View>
      <View style={styles.tab}><Button label="My fleet" secondary={tab !== 'fleet'} disabled={!viewer} onPress={() => setTab('fleet')} /></View>
    </View>
  </>;
  return <View style={styles.root}>
    {!wide && header}
    <View style={[styles.body, wide && styles.bodyWide]}>
      <View style={{ width: boardSize, height: boardSize, alignSelf: wide ? 'flex-start' : 'center' }}>{board}</View>
      <ScrollView testID="battleship-controls" style={styles.controlScroll} contentContainerStyle={styles.controls} keyboardShouldPersistTaps="handled">
        {wide && header}
        {tab === 'targets' && <>
          <Copy style={styles.label}>{selected ? `Selected ${battleshipCoordinate(selected)}` : canFire ? 'Select a target' : 'Targeting unavailable'}</Copy>
          {!!notice && <Copy accessibilityLiveRegion="polite">{notice}</Copy>}
          <Copy>Grid taps select only. Confirm sends one shot.</Copy>
          <Copy style={styles.label}>Accessible target picker</Copy>
          <Copy>Row</Copy>
          <ScrollView horizontal contentContainerStyle={styles.pickerRow} showsHorizontalScrollIndicator>
            {Array.from({ length: projection.rules.boardSize }, (_, row) => <PickerChoice key={row} label={`Target row ${row + 1}`} selected={selected?.row === row} onPress={() => {
              const col = selected?.col ?? 0;
              select({ row, col });
            }} />)}
          </ScrollView>
          <Copy>Column</Copy>
          <ScrollView horizontal contentContainerStyle={styles.pickerRow} showsHorizontalScrollIndicator>
            {Array.from({ length: projection.rules.boardSize }, (_, col) => <PickerChoice key={col} label={`Target column ${String.fromCharCode(65 + col)}`} selected={selected?.col === col} onPress={() => {
              const row = selected?.row ?? 0;
              select({ row, col });
            }} />)}
          </ScrollView>
          <Button label={selected ? `Confirm ${battleshipCoordinate(selected)}` : 'Confirm shot'} disabled={!selected || !canFire} onPress={() => {
            if (!selected || !canFire) return;
            onFire?.(selected);
            setSelected(null);
          }} />
        </>}
        <Copy style={styles.label}>Confirmed shots · {viewerPlayer.shots.length}</Copy>
        {viewerPlayer.shots.length === 0 ? <Copy>No confirmed shots yet.</Copy> : viewerPlayer.shots.slice(-8).reverse().map(shot => <Copy key={`${shot.row}:${shot.col}`}>
          {battleshipCoordinate(shot)} · {shot.result}{shot.sunkShip ? ` · ${shot.sunkShip.id} sunk` : ''}
        </Copy>)}
        <Copy style={styles.legend}>○ miss · × hit · ■ sunk · ▰ your ship · ◎ selected</Copy>
      </ScrollView>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0, gap: 6 },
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
