import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { validateBattleshipProjection, type BattleshipPlacement, type BattleshipProjection } from '@little-game-hub/game-battleship';
import type { LanMultiplayerClient, LifecycleActionType, MatchView, PendingCommand } from '@little-game-hub/multiplayer-client';
import { BoardGameDialog } from '../components/board-games/BoardGameDialog';
import { Button, Copy, colors } from '../components/ui';
import { BattleshipMatchView } from '../games/battleship/BattleshipMatchView';
import { FleetSetup } from '../games/battleship/FleetSetup';

function useAutomaticBattleshipComputer({ match, pending, connectivity, client }: {
  match: MatchView;
  pending: PendingCommand | null;
  connectivity: string;
  client: Pick<LanMultiplayerClient, 'advanceComputers'>;
}) {
  const actor = match.viewer.kind === 'actor' ? match.viewer.actorId : null;
  const key = `${match.matchId}:${actor}:${match.revision}:${match.computerTurn?.actorId ?? ''}`;
  const eligible = match.lifecycle === 'active' && actor !== null && !!match.computerTurn
    && connectivity === 'connected' && pending === null;
  const attempted = useRef('');
  const [pausedKey, setPausedKey] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!eligible || attempted.current === key) return;
    const timer = setTimeout(() => {
      attempted.current = key;
      void client.advanceComputers().catch(() => undefined).finally(() => setPausedKey(key));
    }, 120);
    return () => clearTimeout(timer);
  }, [client, eligible, key, retry]);
  return {
    paused: eligible && pausedKey === key,
    retry() {
      if (!eligible || pausedKey !== key) return;
      attempted.current = ''; setPausedKey(''); setRetry(value => value + 1);
    },
  };
}

export function RemoteBattleshipMatch({ match, pending, connectivity, client, onLeave, viewerMembership = false }: {
  match: MatchView;
  pending: PendingCommand | null;
  connectivity: string;
  client: LanMultiplayerClient;
  onLeave: () => void;
  viewerMembership?: boolean;
}) {
  const checked = useMemo(() => validateBattleshipProjection(match.state), [match.state]);
  if (!checked.valid) throw new Error('Validated Battleship projection was not retained');
  const projection: BattleshipProjection = checked.state;
  const actor = match.viewer.kind === 'actor' ? match.viewer.actorId : null;
  const own = actor === null ? null : projection.players.find(player => player.actorId === actor) ?? null;
  const [draft, setDraft] = useState<readonly BattleshipPlacement[]>([]);
  const [dialog, setDialog] = useState<'resign' | 'leave' | null>(null);
  const dimensions = useWindowDimensions();
  const wide = dimensions.width >= 600 && dimensions.width > dimensions.height;
  const setupSize = Math.max(120, Math.min(500, dimensions.width - (wide ? 300 : 24), dimensions.height - (wide ? 150 : 350)));
  const connected = connectivity === 'connected';
  const canSetup = match.lifecycle === 'active' && actor !== null && own?.ready === false
    && match.phase.eligibleActors.includes(actor) && connected && pending === null && !match.computerTurn;
  const canFire = match.lifecycle === 'active' && actor !== null && projection.phase === 'combat'
    && projection.turnActorId === actor && connected && pending === null && !match.computerTurn;
  const computer = useAutomaticBattleshipComputer({ match, pending, connectivity, client });
  const controls = match.controls;
  const available = (type: LifecycleActionType) => actor !== null && controls.available.includes(type);
  useEffect(() => { setDraft([]); setDialog(null); }, [match.matchId, projection.rules.preset]);
  useEffect(() => { if (own?.ready) setDraft([]); }, [own?.ready]);

  const sendLifecycle = (type: LifecycleActionType) => {
    if (!connected || pending || !available(type)) return;
    void client.sendLifecycle(type === 'rematch.offer' ? { type, swapSeats: false } : { type });
  };
  return <View style={styles.root}>
    <View style={styles.toolbar}>
      {pending?.state === 'uncertain' && <Button label="Retry same request" onPress={() => void client.retryPending()} />}
      {!connected && <Button label="Reconnect" onPress={() => void client.reconnect().catch(() => undefined)} />}
      {computer.paused && <Button label="Retry computer" onPress={computer.retry} />}
      <Button label="Refresh" secondary onPress={() => void client.reconcile().catch(() => undefined)} />
    </View>
    {projection.phase === 'setup' && actor !== null && own?.ready === false
      ? <FleetSetup playerNumber={projection.players.findIndex(player => player.actorId === actor) + 1}
          rules={projection.rules} draft={draft} size={setupSize} disabled={!canSetup}
          onChange={setDraft} onReady={() => {
            if (!canSetup) return;
            void client.sendAction({ type: 'place_fleet', ships: draft as unknown as import('@little-game-hub/multiplayer-client').Json });
          }} />
      : <BattleshipMatchView projection={projection} pending={!!pending || !connected || !!match.computerTurn}
          computerThinking={!!match.computerTurn}
          onFire={canFire ? cell => void client.sendAction({ type: 'fire', row: cell.row, col: cell.col }) : undefined} />}
    <View style={styles.actions}>
      {available('draw.offer') && <Button label="Offer draw" secondary disabled={!connected || !!pending} onPress={() => sendLifecycle('draw.offer')} />}
      {controls.drawOffer && available('draw.accept') && <><Copy>The other player offered a draw.</Copy><Button label="Accept draw" disabled={!connected || !!pending} onPress={() => sendLifecycle('draw.accept')} /><Button label="Decline draw" secondary disabled={!connected || !!pending} onPress={() => sendLifecycle('draw.decline')} /></>}
      {available('resign') && <Button label="Resign match" secondary disabled={!connected || !!pending} onPress={() => setDialog('resign')} />}
      {available('rematch.offer') && <Button label="Offer rematch" disabled={!connected || !!pending} onPress={() => sendLifecycle('rematch.offer')} />}
      {controls.rematchOffer && available('rematch.accept') && <><Copy>The other player offered a rematch.</Copy><Button label="Accept rematch" disabled={!connected || !!pending} onPress={() => sendLifecycle('rematch.accept')} /><Button label="Decline rematch" secondary disabled={!connected || !!pending} onPress={() => sendLifecycle('rematch.decline')} /></>}
      {(actor || viewerMembership) && controls.rematchMatchId && <Button label={actor ? 'Open rematch' : 'Watch rematch'} onPress={() => void (actor ? client.openMatch(controls.rematchMatchId!) : client.watchRematch())} />}
      {(match.lifecycle !== 'active' || viewerMembership) && <Button label={viewerMembership ? 'Stop watching' : 'Leave room'} secondary onPress={() => setDialog('leave')} />}
      <Button label={viewerMembership ? 'Back without leaving room' : 'Leave match screen'} secondary onPress={onLeave} />
      <Copy style={styles.fine}>{viewerMembership ? 'Going back keeps your viewer access. Stop watching removes only your access.' : 'Leaving this screen keeps your room membership. Resume later from this server.'}</Copy>
    </View>
    {dialog === 'resign' && <BoardGameDialog title="Resign this match?" onClose={() => setDialog(null)}><Copy>The other player will win. Closing this message does not resign.</Copy><Button label="Confirm resignation" onPress={() => { setDialog(null); sendLifecycle('resign'); }} /><Button label="Keep playing" secondary onPress={() => setDialog(null)} /></BoardGameDialog>}
    {dialog === 'leave' && <BoardGameDialog title={viewerMembership ? 'Stop watching?' : 'Leave this room?'} onClose={() => setDialog(null)}><Copy>{viewerMembership ? 'Only your viewer access is removed.' : 'Your completed-match room membership is removed.'}</Copy><Button label={viewerMembership ? 'Confirm stop watching' : 'Confirm leave room'} onPress={() => { setDialog(null); void client.leaveRoom(); }} /><Button label="Cancel" secondary onPress={() => setDialog(null)} /></BoardGameDialog>}
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0, gap: 6, backgroundColor: '#e6eff1' },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  actions: { gap: 7, paddingTop: 4, borderTopWidth: 1, borderTopColor: colors.line },
  fine: { fontSize: 13, lineHeight: 18, color: colors.muted },
});
