import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import type { BattleshipCell, BattleshipProjectedPlayer, BattleshipProjection } from '@little-game-hub/game-battleship';
import { BoardGameDialog } from '../../components/board-games/BoardGameDialog';
import { useGameHeaderActions } from '../../components/GameHeaderActions';
import { Button, Copy, colors } from '../../components/ui';
import { BattleshipBoard, battleshipCoordinate } from './BattleshipBoard';
import type { BattleshipLayoutSize } from './layout';

function ShotHistory({ player }: { player: BattleshipProjectedPlayer }) {
  return player.shots.length === 0
    ? <Copy>No confirmed shots yet.</Copy>
    : <View style={styles.historyList}>{player.shots.slice().reverse().map(shot => <Copy key={`${shot.row}:${shot.col}`}>
      {battleshipCoordinate(shot)} · {shot.result}{shot.sunkShip ? ` · ${shot.sunkShip.id} sunk` : ''}
    </Copy>)}</View>;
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
  const [target, setTarget] = useState<BattleshipCell | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [spectatorHistory, setSpectatorHistory] = useState<0 | 1>(0);
  const [statusHeight, setStatusHeight] = useState(0);
  const [confirmHeight, setConfirmHeight] = useState(0);
  const viewer = projection.viewerActorId;
  const viewerIndex = viewer === null ? -1 : projection.players.findIndex(player => player.actorId === viewer);
  const viewerPlayer = projection.players[Math.max(0, viewerIndex)]!;
  const opponent = projection.players.find(player => player.actorId !== viewerPlayer.actorId) ?? projection.players[1]!;
  const fired = useMemo(() => new Set(viewerPlayer.shots.map(shot => `${shot.row}:${shot.col}`)), [viewerPlayer.shots]);
  const selectedWasFired = !!target && fired.has(`${target.row}:${target.col}`);
  const canFire = !terminalStatus && !!viewer && projection.phase === 'combat' && projection.turnActorId === viewer && !pending && !!onFire;
  useEffect(() => { setTarget(null); }, [projection.turnNumber, projection.viewerActorId, projection.phase]);
  const completedWinnerId = projection.outcome.status === 'completed' ? projection.outcome.winnerId : null;
  const completedWinnerIndex = completedWinnerId === null ? -1 : projection.players.findIndex(player => player.actorId === completedWinnerId);
  const status = terminalStatus ?? (projection.phase === 'completed'
    ? projection.outcome.status === 'completed'
      ? `${projection.outcome.winnerId === viewer ? 'You win' : viewer ? 'You lose' : `Player ${Math.max(1, completedWinnerIndex + 1)} wins`} · ${projection.outcome.reason === 'resignation' ? 'resignation' : 'fleet destroyed'}`
      : 'Game complete'
    : projection.phase === 'setup' ? `${projection.players.filter(player => player.ready).length} of 2 ready`
    : projection.turnActorId === viewer ? pending
      ? target ? `${battleshipCoordinate(target)} selected · confirmation unavailable` : 'Your turn · confirmation unavailable'
      : target ? `${battleshipCoordinate(target)} selected` : 'Your turn'
    : computerThinking ? `Computer thinking · Player ${Math.max(1, projection.players.findIndex(player => player.actorId === projection.turnActorId) + 1)}`
    : pending ? `Player ${Math.max(1, projection.players.findIndex(player => player.actorId === projection.turnActorId) + 1)} turn · waiting`
    : `Player ${Math.max(1, projection.players.findIndex(player => player.actorId === projection.turnActorId) + 1)} to fire`);
  const historyPlayer = viewer === null ? projection.players[spectatorHistory]! : viewerPlayer;
  const historyActions = useMemo(() => [{
    id: 'battleship-history',
    label: 'Shot history',
    compactLabel: 'History',
    order: 30,
    onPress: () => setHistoryOpen(true),
  }], []);
  const header = useGameHeaderActions(historyActions, projection.phase !== 'setup' || terminalStatus !== undefined);
  const closeHistory = () => {
    setHistoryOpen(false);
    setTimeout(() => header.restoreFocus('battleship-history'), 0);
  };

  const availableWidth = measured ? Math.max(0, measured.width) : window.width;
  const availableHeight = measured ? Math.max(0, measured.height) : Math.max(0, window.height - 88);
  const showConfirm = viewer !== null && projection.phase === 'combat' && !terminalStatus;
  const statusReserve = Math.max(24, statusHeight);
  const confirmReserve = showConfirm ? Math.max(selectedWasFired ? 68 : 52, confirmHeight) : 0;
  const boardBudget = Math.max(0, availableHeight - statusReserve - confirmReserve - 12);
  const spectatorLabelHeight = 22;
  const spectatorBoardGap = 8;
  const spectatorWide = viewer === null && availableWidth >= 600 && availableWidth >= availableHeight * 1.15;
  const spectatorContentHeight = Math.max(0, availableHeight - statusReserve - 4);
  const spectatorSize = viewer === null ? Math.max(0, spectatorWide
    ? Math.min((availableWidth - spectatorBoardGap) / 2, spectatorContentHeight - spectatorLabelHeight)
    : Math.min(availableWidth, (spectatorContentHeight - spectatorLabelHeight * 2 - spectatorBoardGap) / 2)) : 0;
  const compactSpectatorLabels = spectatorSize < 190;
  const targetSize = viewer === null
    ? spectatorSize
    : Math.min(availableWidth, boardBudget * 0.66);
  const ownSize = viewer === null
    ? spectatorSize
    : projection.ownFleet ? Math.min(availableWidth * 0.72, boardBudget - targetSize) : 0;
  const select = (cell: BattleshipCell) => {
    if (!canFire) return;
    setTarget(current => current?.row === cell.row && current.col === cell.col ? null : cell);
  };
  const measure = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setMeasured(previous => previous?.width === width && previous.height === height ? previous : { width, height });
  };

  const targetBoard = <BattleshipBoard
    rules={projection.rules}
    mode="target"
    accessibilityLabel={viewer === null ? `Player 1 shots at Player 2, public target board, ${projection.rules.boardSize} by ${projection.rules.boardSize}` : undefined}
    shots={viewer === null ? projection.players[0]!.shots : viewerPlayer.shots}
    selected={viewer === null ? null : target}
    onPress={viewer !== null ? select : undefined}
    disabled={!canFire}
    size={targetSize}
  />;
  return <View testID="battleship-match-root" style={styles.root} onLayout={measure}>
    <Copy testID="battleship-status" accessibilityLiveRegion="polite" numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.status} onLayout={event => {
      const height = event.nativeEvent.layout.height;
      setStatusHeight(previous => Math.abs(previous - height) < 0.5 ? previous : height);
    }}>{status}</Copy>
    {viewer === null ? <View testID="battleship-spectator-boards" style={[styles.spectatorBoards, spectatorWide ? styles.spectatorBoardsWide : styles.spectatorBoardsPortrait]}>
      <View testID="battleship-target-board-slot" style={[styles.spectatorBoardSlot, { width: targetSize, height: targetSize + spectatorLabelHeight }]}>
        <Copy testID="battleship-player-1-board-label" accessibilityRole="header" accessibilityLabel="Player 1 shots at Player 2 target board" numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.spectatorBoardLabel}>{compactSpectatorLabels ? 'P1 shots → P2' : 'Player 1 shots · Player 2 target board'}</Copy>
        {targetBoard}
      </View>
      <View testID="battleship-player-2-target-board-slot" style={[styles.spectatorBoardSlot, { width: ownSize, height: ownSize + spectatorLabelHeight }]}>
        <Copy testID="battleship-player-2-board-label" accessibilityRole="header" accessibilityLabel="Player 2 shots at Player 1 target board" numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.spectatorBoardLabel}>{compactSpectatorLabels ? 'P2 shots → P1' : 'Player 2 shots · Player 1 target board'}</Copy>
        <BattleshipBoard testID="battleship-board-player-2-targets" cellTestIDPrefix="battleship-player-2-cell" accessibilityLabel={`Player 2 shots at Player 1, public target board, ${projection.rules.boardSize} by ${projection.rules.boardSize}`} rules={projection.rules} mode="target" shots={projection.players[1]!.shots} disabled size={ownSize} />
      </View>
    </View> : <View testID="battleship-target-board-slot" style={{ width: targetSize, height: targetSize, alignSelf: 'center' }}>{targetBoard}</View>}
    {showConfirm && <View testID="battleship-confirm-row" style={styles.confirmRow} onLayout={event => {
      const height = event.nativeEvent.layout.height;
      setConfirmHeight(previous => Math.abs(previous - height) < 0.5 ? previous : height);
    }}>
      <Button
        label={target ? `Confirm ${battleshipCoordinate(target)}` : 'Confirm shot'}
        disabled={!target || selectedWasFired || !canFire}
        onPress={() => {
          if (!target || selectedWasFired || !canFire) return;
          onFire?.(target);
          setTarget(null);
        }}
      />
      {selectedWasFired && <Copy accessibilityLiveRegion="polite" numberOfLines={1} maxFontSizeMultiplier={1.15} style={styles.invalid}>Already confirmed · choose another cell</Copy>}
    </View>}
    {viewer !== null && projection.ownFleet && ownSize > 0 && <View testID="battleship-own-board-slot" style={{ width: ownSize, height: ownSize, alignSelf: 'center' }}>
      <BattleshipBoard cellTestIDPrefix="battleship-own-cell" rules={projection.rules} mode="own" fleet={projection.ownFleet} shots={opponent.shots} disabled size={ownSize} />
    </View>}
    {!header.inAppHeader && <Pressable accessibilityRole="button" accessibilityLabel="Shot history" onPress={() => setHistoryOpen(true)} style={styles.floatingHistory}>
      <Copy maxFontSizeMultiplier={1.15} style={styles.floatingHistoryText}>History</Copy>
    </Pressable>}
    {historyOpen && <BoardGameDialog closeIcon title="Shot history" onClose={closeHistory} onBack={closeHistory}>
      {viewer === null && <View accessibilityRole="radiogroup" accessibilityLabel="History player" style={styles.historyTabs}>
        {[0, 1].map(index => <View key={index} style={styles.historyTab}><Button label={`Player ${index + 1}`} secondary={spectatorHistory !== index} onPress={() => setSpectatorHistory(index as 0 | 1)} /></View>)}
      </View>}
      <Copy style={styles.historyTitle}>{viewer === null ? `Player ${spectatorHistory + 1} confirmed shots` : 'Your confirmed shots'} · {historyPlayer.shots.length}</Copy>
      <ShotHistory player={historyPlayer} />
      <Copy style={styles.legend}>○ miss · × hit · ■ sunk</Copy>
    </BoardGameDialog>}
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0, gap: 4, alignItems: 'stretch' },
  status: { minHeight: 20, fontSize: 15, lineHeight: 20, fontWeight: '900' },
  confirmRow: { minHeight: 48, gap: 2 },
  invalid: { fontSize: 12, lineHeight: 14, color: '#7a2f19', fontWeight: '800', textAlign: 'center' },
  spectatorBoards: { alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 0 },
  spectatorBoardsWide: { flexDirection: 'row' },
  spectatorBoardsPortrait: { flexDirection: 'column' },
  spectatorBoardSlot: { alignItems: 'center', minWidth: 0 },
  spectatorBoardLabel: { height: 22, fontSize: 13, lineHeight: 18, fontWeight: '900', textAlign: 'center', color: colors.ink },
  floatingHistory: { position: 'absolute', right: 0, top: 0, minWidth: 48, minHeight: 48, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.line, borderRadius: 12, backgroundColor: colors.white, zIndex: 10 },
  floatingHistoryText: { fontSize: 13, lineHeight: 16, fontWeight: '900' },
  historyList: { gap: 6 },
  historyTabs: { flexDirection: 'row', gap: 6 },
  historyTab: { flex: 1 },
  historyTitle: { fontWeight: '900' },
  legend: { color: colors.muted, fontWeight: '700' },
});
