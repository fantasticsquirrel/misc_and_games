import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import { validateBattleshipProjection, validateFleetPlacements, type BattleshipPlacement, type BattleshipProjection } from '@little-game-hub/game-battleship';
import type { LanMultiplayerClient, LifecycleActionType, MatchView, PendingCommand } from '@little-game-hub/multiplayer-client';
import { BoardGameDialog } from '../components/board-games/BoardGameDialog';
import { Button, Copy, colors } from '../components/ui';
import { BattleshipMatchView } from '../games/battleship/BattleshipMatchView';
import { BattleshipHelp } from '../games/battleship/BattleshipHelp';
import { FleetSetup } from '../games/battleship/FleetSetup';
import { useServerNotices } from './ServerNotice';
import { useGameHeaderActions } from '../components/GameHeaderActions';
import { useBattleshipWatcherOrientation } from './watcherOrientation';

function useAutomaticBattleshipComputer({ match, pending, connectivity, client, enabled }: {
  match: MatchView;
  pending: PendingCommand | null;
  connectivity: string;
  client: Pick<LanMultiplayerClient, 'advanceComputers'>;
  enabled: boolean;
}) {
  const actor = match.viewer.kind === 'actor' ? match.viewer.actorId : null;
  const key = `${match.matchId}:${actor}:${match.revision}:${match.computerTurn?.actorId ?? ''}`;
  const eligible = enabled && match.lifecycle === 'active' && actor !== null && !!match.computerTurn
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

export function RemoteBattleshipMatch({ match, pending, connectivity, client, onLeave, viewerMembership = false, error, notice }: {
  match: MatchView;
  pending: PendingCommand | null;
  connectivity: string;
  client: LanMultiplayerClient;
  onLeave: () => void;
  viewerMembership?: boolean;
  error?: string | null;
  notice?: string | null;
}) {
  const checked = useMemo(() => validateBattleshipProjection(match.state), [match.state]);
  if (!checked.valid) throw new Error('Validated Battleship projection was not retained');
  const projection: BattleshipProjection = checked.state;
  const actor = match.viewer.kind === 'actor' ? match.viewer.actorId : null;
  const releaseWatcherOrientation = useBattleshipWatcherOrientation(
    actor === null,
    `${match.matchId}:${connectivity}`,
  );
  const leaveMatchScreen = () => {
    releaseWatcherOrientation();
    onLeave();
  };
  const own = actor === null ? null : projection.players.find(player => player.actorId === actor) ?? null;
  const [draft, setDraft] = useState<readonly BattleshipPlacement[]>([]);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [dialog, setDialog] = useState<'menu' | 'help' | 'resign' | 'leave' | null>(null);
  const [covered, setCovered] = useState(actor !== null);
  const [operation, setOperation] = useState<'open-rematch' | 'leave-room' | 'lifecycle' | 'action' | null>(null);
  const operationGeneration = useRef(0);
  const activeOperation = useRef<number | null>(null);
  const [failure, setFailure] = useState<null | {
    kind: 'open-rematch' | 'leave-room' | 'lifecycle' | 'action';
    message: string;
    action?: LifecycleActionType;
  }>(null);
  const connected = connectivity === 'connected';
  const canSetup = match.lifecycle === 'active' && actor !== null && own?.ready === false
    && match.phase.eligibleActors.includes(actor) && connected && pending === null && operation === null && !match.computerTurn && !covered;
  const canFire = match.lifecycle === 'active' && actor !== null && projection.phase === 'combat'
    && projection.turnActorId === actor && connected && pending === null && operation === null && !match.computerTurn && !covered;
  const computer = useAutomaticBattleshipComputer({ match, pending, connectivity, client, enabled: !covered });
  const controls = match.controls;
  const outerOutcome = match.outcome && typeof match.outcome === 'object' && !Array.isArray(match.outcome)
    ? match.outcome as Record<string, import('@little-game-hub/multiplayer-client').Json>
    : {};
  const winnerIds = Array.isArray(outerOutcome.winners)
    ? outerOutcome.winners.filter((value): value is string => typeof value === 'string')
    : [];
  const winnerIndex = projection.players.findIndex(player => winnerIds.includes(player.actorId));
  const terminalStatus = match.lifecycle === 'active' || projection.phase === 'completed' ? undefined
    : match.lifecycle === 'abandoned' ? 'Match abandoned'
    : outerOutcome.result === 'draw' ? 'Draw · agreed'
    : outerOutcome.result === 'win' && winnerIds.length > 0
      ? actor !== null ? winnerIds.includes(actor) ? 'You win · resignation' : 'You lose · resignation'
        : `Player ${Math.max(1, winnerIndex + 1)} wins · resignation`
      : 'Match complete';
  const serverNotices = useServerNotices(error, notice, match.matchId, 72, () => setDialog(null));
  const available = (type: LifecycleActionType) => actor !== null && controls.available.includes(type);
  const ownerKey = `${match.matchId}:${match.revision}:${actor ?? 'spectator'}`;
  const currentOwner = useRef(ownerKey);
  currentOwner.current = ownerKey;
  const privacyGeneration = useRef(0);
  const callbackGeneration = privacyGeneration.current;
  const privacy = useRef({ actor, dialog, covered });
  privacy.current = { actor, dialog, covered };
  const identityKey = `${match.matchId}:${actor ?? 'spectator'}:${projection.rules.preset}`;
  const previousIdentity = useRef(identityKey);
  const owns = () => currentOwner.current === ownerKey && privacyGeneration.current === callbackGeneration;
  const conceal = () => {
    if (privacy.current.actor === null) return;
    privacyGeneration.current += 1;
    operationGeneration.current += 1;
    activeOperation.current = null;
    privacy.current = { ...privacy.current, dialog: null, covered: true };
    draftRef.current = [];
    setDialog(null); setDraft([]); setCovered(true); setFailure(null); setOperation(null);
  };
  useEffect(() => {
    if (previousIdentity.current === identityKey) return;
    previousIdentity.current = identityKey;
    draftRef.current = [];
    setDraft([]); setDialog(null); setFailure(null); setOperation(null);
    privacyGeneration.current += 1;
    operationGeneration.current += 1;
    activeOperation.current = null;
    privacy.current = { actor, dialog: null, covered: actor !== null };
    setCovered(actor !== null);
  }, [actor, identityKey]);
  useEffect(() => { if (own?.ready) { draftRef.current = []; setDraft([]); } }, [own?.ready]);
  useEffect(() => {
    let live = true;
    const hide = () => { if (live) conceal(); };
    const change = AppState.addEventListener('change', state => { if (state !== 'active') hide(); });
    const blur = Platform.OS === 'android' ? AppState.addEventListener('blur', () => {
      // Opening our own opaque native Modal can blur the Activity. It already
      // hides private play, so only an unowned blur arms the separate cover.
      if (privacy.current.dialog === null) hide();
    }) : undefined;
    const browser = typeof window === 'undefined' ? undefined : window;
    const documentTarget = typeof document === 'undefined' ? undefined : document;
    const visibility = () => { if (documentTarget?.visibilityState === 'hidden') hide(); };
    browser?.addEventListener?.('pagehide', hide);
    documentTarget?.addEventListener?.('visibilitychange', visibility);
    return () => {
      live = false; change.remove(); blur?.remove();
      browser?.removeEventListener?.('pagehide', hide);
      documentTarget?.removeEventListener?.('visibilitychange', visibility);
    };
  }, []);

  const run = (kind: NonNullable<typeof operation>, task: () => Promise<void>, action?: LifecycleActionType) => {
    if (!owns() || activeOperation.current !== null || pending || covered) return;
    const operationOwner = ++operationGeneration.current;
    activeOperation.current = operationOwner;
    setOperation(kind); setFailure(null);
    void task().then(() => { if (operationGeneration.current === operationOwner) setFailure(null); }).catch(() => {
      if (!owns() || operationGeneration.current !== operationOwner) return;
      setFailure({ kind, action, message: kind === 'leave-room'
        ? 'Leaving was not confirmed. Your room access is unchanged.'
        : kind === 'open-rematch' ? 'The rematch did not open. The current match is unchanged.'
        : kind === 'action' ? 'The move was not confirmed. Check the connection and retry the same selection.'
        : 'The match request was not confirmed. Check the connection and retry.' });
    }).finally(() => {
      if (activeOperation.current !== operationOwner) return;
      activeOperation.current = null;
      setOperation(null);
    });
  };
  const sendLifecycle = (type: LifecycleActionType) => {
    if (!owns() || !connected || pending || !available(type) || covered) return;
    run('lifecycle', () => client.sendLifecycle(type === 'rematch.offer' ? { type, swapSeats: false } : { type }), type);
  };
  const openRematch = () => {
    if (!controls.rematchMatchId || !owns()) return;
    run('open-rematch', () => actor ? client.openMatch(controls.rematchMatchId!) : client.watchRematch());
  };
  const leaveRoom = () => run('leave-room', () => client.leaveRoom());
  const retryFailure = () => {
    if (!failure || !owns()) return;
    if (failure.kind === 'open-rematch') openRematch();
    else if (failure.kind === 'leave-room') leaveRoom();
    else if (failure.kind === 'lifecycle' && failure.action) sendLifecycle(failure.action);
  };
  const gameHeader = useGameHeaderActions([
    {
      id: 'battleship-help', label: 'How to play', compactLabel: 'Help', order: 10,
      onPress: () => { if (owns()) setDialog('help'); },
    },
    {
      id: 'battleship-options', label: failure ? 'Match options, action needed' : 'Match options', compactLabel: 'Options', order: 20,
      onPress: () => { if (owns()) setDialog('menu'); },
    },
  ], !covered);

  if (actor !== null && covered) return <View testID="remote-battleship-privacy-cover" style={styles.cover}>
    <Copy accessibilityRole="header" style={styles.coverTitle}>Private network match</Copy>
    <Copy>Your fleet and targeting are hidden.</Copy>
    <Button label="Reveal my board" onPress={() => {
      if (!owns() || privacy.current.actor !== actor || !privacy.current.covered) return;
      privacy.current = { ...privacy.current, covered: false };
      setCovered(false);
    }} />
    <Button label="Leave match screen" secondary onPress={leaveMatchScreen} />
  </View>;

  return <View testID="remote-battleship-root" style={styles.root}>
    {serverNotices.toast}
    {(pending?.state === 'uncertain' || !connected || computer.paused || !gameHeader.inAppHeader) && <View style={styles.toolbar}>
      {pending?.state === 'uncertain' && <Button label="Retry same request" onPress={() => void client.retryPending()} />}
      {!connected && <Button label="Reconnect" onPress={() => void client.reconnect().catch(() => undefined)} />}
      {computer.paused && <Button label="Retry computer" onPress={computer.retry} />}
      {!gameHeader.inAppHeader && <><Button label="Refresh" secondary onPress={() => void client.reconcile().catch(() => undefined)} />
        <Button label="How to play" secondary onPress={() => { if (owns()) setDialog('help'); }} />
        <Button label={failure ? 'Match options · action needed' : 'Match options'} secondary onPress={() => { if (owns()) setDialog('menu'); }} /></>}
    </View>}
    {failure && <View style={styles.failure}><Copy accessibilityRole="alert" accessibilityLiveRegion="assertive">{failure.message}</Copy>
      {failure.kind !== 'action' && dialog !== 'menu' && <Button label={failure.kind === 'leave-room' ? 'Retry leave room' : failure.kind === 'open-rematch' ? 'Retry open rematch' : 'Retry match request'} disabled={!!operation || !!pending} onPress={retryFailure} />}
    </View>}
    {match.lifecycle === 'active' && projection.phase === 'setup' && actor !== null && own?.ready === false
      ? <FleetSetup playerNumber={projection.players.findIndex(player => player.actorId === actor) + 1}
          rules={projection.rules} draft={draft} size={500} disabled={!canSetup}
          onChange={next => {
            if (!owns() || !canSetup || draftRef.current !== draft) return;
            draftRef.current = next;
            setDraft(next);
          }} onReady={() => {
            const fleet = validateFleetPlacements(draft, projection.rules);
            if (!owns() || !canSetup || draftRef.current !== draft || !fleet) return;
            run('action', () => client.sendAction({ type: 'place_fleet', ships: fleet as unknown as import('@little-game-hub/multiplayer-client').Json }));
          }} />
      : <BattleshipMatchView projection={projection} pending={!!pending || !connected || !!match.computerTurn || operation === 'action'}
          terminalStatus={terminalStatus}
          computerThinking={!!match.computerTurn}
          onFire={canFire ? cell => {
            if (owns() && canFire) run('action', () => client.sendAction({ type: 'fire', row: cell.row, col: cell.col }));
          } : undefined} />}
    {dialog === 'help' && <BoardGameDialog title="How to play Battleship" onClose={() => { if (owns()) setDialog(null); }}><BattleshipHelp /></BoardGameDialog>}
    {dialog === 'menu' && <BoardGameDialog title="Match options" onClose={() => { if (owns()) setDialog(null); }}>
      <Button label="Refresh match" secondary disabled={!!operation} onPress={() => void client.reconcile().catch(() => undefined)} />
      {serverNotices.historyButton}
      {failure && <Copy>{failure.message}</Copy>}
      {failure?.kind === 'lifecycle' && <Button label="Retry match request" disabled={!!operation || !!pending} onPress={retryFailure} />}
      {available('draw.offer') && <Button label="Offer draw" secondary disabled={!connected || !!pending || !!operation} onPress={() => sendLifecycle('draw.offer')} />}
      {controls.drawOffer && available('draw.accept') && <><Copy>The other player offered a draw.</Copy><Button label="Accept draw" disabled={!connected || !!pending || !!operation} onPress={() => sendLifecycle('draw.accept')} /><Button label="Decline draw" secondary disabled={!connected || !!pending || !!operation} onPress={() => sendLifecycle('draw.decline')} /></>}
      {available('resign') && <Button label="Resign match" secondary disabled={!connected || !!pending} onPress={() => { if (owns()) setDialog('resign'); }} />}
      {available('rematch.offer') && <Button label="Offer rematch" disabled={!connected || !!pending || !!operation} onPress={() => sendLifecycle('rematch.offer')} />}
      {controls.rematchOffer && available('rematch.accept') && <><Copy>The other player offered a rematch.</Copy><Button label="Accept rematch" disabled={!connected || !!pending || !!operation} onPress={() => sendLifecycle('rematch.accept')} /><Button label="Decline rematch" secondary disabled={!connected || !!pending || !!operation} onPress={() => sendLifecycle('rematch.decline')} /></>}
      {(actor || viewerMembership) && controls.rematchMatchId && <Button label={failure?.kind === 'open-rematch' ? actor ? 'Retry open rematch' : 'Retry watch rematch' : actor ? 'Open rematch' : 'Watch rematch'} disabled={!!operation || !!pending} onPress={openRematch} />}
      {(match.lifecycle !== 'active' || viewerMembership) && <Button label={failure?.kind === 'leave-room' ? viewerMembership ? 'Retry stop watching' : 'Retry leave room' : viewerMembership ? 'Stop watching' : 'Leave room'} secondary disabled={!!operation || !!pending} onPress={() => { if (owns()) setDialog('leave'); }} />}
      <Button label={viewerMembership ? 'Back without leaving room' : 'Leave match screen'} secondary onPress={leaveMatchScreen} />
      <Copy style={styles.fine}>{viewerMembership ? 'Going back keeps your viewer access. Stop watching removes only your access.' : 'Leaving this screen keeps your room membership. Resume later from this server.'}</Copy>
    </BoardGameDialog>}
    {dialog === 'resign' && <BoardGameDialog title="Resign this match?" onClose={() => { if (owns()) setDialog(null); }}><Copy>The other player will win. Closing this message does not resign.</Copy><Button label="Confirm resignation" disabled={!!operation || !!pending} onPress={() => { if (owns()) { setDialog(null); sendLifecycle('resign'); } }} /><Button label="Keep playing" secondary onPress={() => { if (owns()) setDialog(null); }} /></BoardGameDialog>}
    {dialog === 'leave' && <BoardGameDialog title={viewerMembership ? 'Stop watching?' : 'Leave this room?'} onClose={() => { if (owns()) setDialog(null); }}><Copy>{viewerMembership ? 'Only your viewer access is removed.' : 'Your completed-match room membership is removed.'}</Copy><Button label={viewerMembership ? 'Confirm stop watching' : 'Confirm leave room'} disabled={!!operation || !!pending} onPress={() => { if (owns()) { setDialog(null); leaveRoom(); } }} /><Button label="Cancel" secondary onPress={() => { if (owns()) setDialog(null); }} /></BoardGameDialog>}
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0, gap: 6, backgroundColor: '#e6eff1' },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  failure: { gap: 6, padding: 8, borderWidth: 2, borderColor: '#8b3f19', borderRadius: 10, backgroundColor: '#fff0c7' },
  cover: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24, backgroundColor: '#dbe8e8' },
  coverTitle: { fontSize: 26, lineHeight: 32, fontWeight: '900', color: colors.ink },
  fine: { fontSize: 13, lineHeight: 18, color: colors.muted },
});
