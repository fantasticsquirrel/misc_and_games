import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import {
  applyBattleshipAction,
  battleshipGameModule,
  createBattleshipGame,
  projectBattleshipState,
  validateFleetPlacements,
  type BattleshipAiLevel,
  type BattleshipCell,
  type BattleshipPlacement,
  type BattleshipPreset,
  type BattleshipState,
} from '@little-game-hub/game-battleship';
import { BoardGameDialog } from '../../components/board-games/BoardGameDialog';
import { AI_LEVELS, BoardPlayOptions } from '../../components/board-games/BoardMatchSetup';
import { Button, Copy, colors } from '../../components/ui';
import { readSavedGame } from '../session';
import type { GameProps } from '../types';
import { useGameSession } from '../useGameSession';
import { BattleshipHelp } from './BattleshipHelp';
import { BattleshipMatchView } from './BattleshipMatchView';
import { FleetSetup } from './FleetSetup';
import { PreviewBattleship } from './PreviewBattleship';
import { battleshipSessionCodec, type BattleshipSavedGame, type BattleshipSeatOption } from './session';
import { LocalNetworkScreen } from '../../multiplayer/LocalNetworkScreen';
import { useGameHeaderActions } from '../../components/GameHeaderActions';

type Dialog = 'new' | 'new-local' | 'help' | null;
interface LocalSession extends BattleshipSavedGame { readonly dialog: Dialog; readonly matchKey: number }
interface SetupDraft {
  readonly preset: BattleshipPreset;
  readonly opponent: 'human' | 'computer';
  readonly level: BattleshipAiLevel;
}

const actors = ['player_1', 'player_2'] as const;
const random = { integer: (maximum: number) => Math.floor(Math.random() * maximum) };
let commandSequence = 0;
const actionContext = () => ({ commandId: `local_battleship_${++commandSequence}`, nowMs: Date.now(), random });
const defaultSeats = (): [BattleshipSeatOption, BattleshipSeatOption] => [
  { kind: 'human', level: 3 }, { kind: 'computer', level: 3 },
];
const newState = (preset: BattleshipPreset) => createBattleshipGame(
  { preset, rulesVersion: 'naval-1' }, actors, { random },
);

function eligibleComputer(state: BattleshipState, seats: readonly BattleshipSeatOption[]): number {
  const eligible = new Set(battleshipGameModule.getPhase(state).eligibleActors);
  return state.players.findIndex((player, index) => eligible.has(player.actorId) && seats[index]?.kind === 'computer');
}

function firstHuman(seats: readonly BattleshipSeatOption[]): 0 | 1 {
  return seats[0]?.kind === 'human' ? 0 : 1;
}

function Choice({ label, checked, onPress }: { label: string; checked: boolean; onPress: () => void }) {
  return <Pressable
    accessibilityRole="radio"
    accessibilityLabel={label}
    accessibilityState={{ checked }}
    onPress={onPress}
    style={[styles.choice, checked && styles.choiceSelected]}
  ><Copy style={{ fontWeight: checked ? '900' : '700' }}>{checked ? '✓ ' : ''}{label}</Copy></Pressable>;
}

function BattleshipLocalSetup({ draft, onChange, onBack }: {
  draft: SetupDraft;
  onChange: (draft: SetupDraft) => void;
  onBack: () => void;
}) {
  return <>
    <Button label="Back" secondary onPress={onBack} />
    <Copy>Starting replaces only this saved Battleship match.</Copy>
    <Copy style={styles.label}>Fleet</Copy>
    <View accessibilityRole="radiogroup" accessibilityLabel="Fleet preset" style={styles.options}>
      <Choice label="Classic · 10×10 · five ships" checked={draft.preset === 'classic'} onPress={() => onChange({ ...draft, preset: 'classic' })} />
      <Choice label="Quick Fleet · 7×7 · three ships" checked={draft.preset === 'quick-fleet'} onPress={() => onChange({ ...draft, preset: 'quick-fleet' })} />
    </View>
    <Copy style={styles.label}>Opponent</Copy>
    <View accessibilityRole="radiogroup" accessibilityLabel="Opponent" style={styles.options}>
      <Choice label="Two players on this device" checked={draft.opponent === 'human'} onPress={() => onChange({ ...draft, opponent: 'human' })} />
      <Choice label="Play offline computer" checked={draft.opponent === 'computer'} onPress={() => onChange({ ...draft, opponent: 'computer' })} />
    </View>
    {draft.opponent === 'computer' && <>
      <Copy style={styles.label}>Computer level</Copy>
      <View accessibilityRole="radiogroup" accessibilityLabel="Computer level" style={styles.options}>
        {AI_LEVELS.map(({ level, name }) => <Choice key={level} label={`${level} · ${name}`} checked={draft.level === level} onPress={() => onChange({ ...draft, level })} />)}
      </View>
      <Copy>Choose how the computer places ships and searches for hits.</Copy>
    </>}
  </>;
}

export default function BattleshipScreen({ store, data, registerSession, multiplayer }: GameProps) {
  const [remote, setRemote] = useState(false);
  const [networkIntent, setNetworkIntent] = useState<'host' | 'join'>('join');
  const [saved] = useState(() => readSavedGame(data.sessions, battleshipSessionCodec));
  const [recoveryRequired, setRecoveryRequired] = useState(() =>
    Object.prototype.hasOwnProperty.call(data.sessions, battleshipSessionCodec.id) && saved === null,
  );
  const [session, setSession] = useState<LocalSession>(() => {
    const state = saved?.state ?? newState('classic');
    const seats = saved?.seats ?? defaultSeats();
    const viewerIndex = saved?.viewerIndex ?? firstHuman(seats);
    const restoredComputer = !!saved && eligibleComputer(state, seats) >= 0;
    return {
      state,
      seats,
      viewerIndex,
      handoff: !!saved,
      held: !!saved && (saved.held || restoredComputer),
      drafts: saved?.drafts ?? [[], []],
      matchKey: 0,
      dialog: null,
    };
  });
  const [setupDraft, setSetupDraft] = useState<SetupDraft>(() => ({
    preset: session.state.rules.preset,
    opponent: session.seats[1].kind,
    level: session.seats[1].level,
  }));
  const setupDraftRef = useRef(setupDraft);
  setupDraftRef.current = setupDraft;
  const current = useRef(session);
  const transientNetworkCover = useRef(false);
  current.current = session;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const generation = useRef(0);
  const clearWork = () => {
    generation.current += 1;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const update = (next: LocalSession, durable = true) => {
    current.current = next;
    setSession(next);
    if (durable) checkpoint();
  };
  const snapshot = (value: LocalSession): BattleshipSavedGame => ({
    state: value.state,
    seats: value.seats,
    viewerIndex: value.viewerIndex,
    handoff: value.handoff,
    held: value.held,
    drafts: value.drafts,
  });
  const { checkpoint } = useGameSession({
    store,
    codec: battleshipSessionCodec,
    registerSession,
    intervalMs: 0,
    enabled: !recoveryRequired,
    handleBack: () => {
      const value = current.current;
      if (value.handoff) return true;
      if (!value.dialog) return false;
      update({ ...value, dialog: value.dialog === 'new-local' ? 'new' : null }, false);
      return true;
    },
    getSnapshot: () => snapshot(current.current),
    suspend: () => {
      clearWork();
      const value = current.current;
      const computer = eligibleComputer(value.state, value.seats) >= 0;
      update({ ...value, handoff: true, held: value.held || computer, dialog: null });
    },
    // Android native Modals can emit blur. Their opaque backdrop already hides
    // the board; only an unowned blur should arm the separate handoff cover.
    suspendOnBlur: () => current.current.dialog === null && !remote,
  });
  const previousRecovery = useRef(recoveryRequired);
  useEffect(() => {
    if (previousRecovery.current && !recoveryRequired) checkpoint();
    previousRecovery.current = recoveryRequired;
  }, [checkpoint, recoveryRequired]);

  const afterAction = (value: LocalSession, state: BattleshipState, actingIndex: number): LocalSession => {
    const drafts: [readonly BattleshipPlacement[], readonly BattleshipPlacement[]] = [value.drafts[0], value.drafts[1]];
    if (state.players[actingIndex]!.fleet) drafts[actingIndex] = [];
    if (state.phase === 'setup') {
      const nextHuman = state.players.findIndex((player, index) => !player.fleet && value.seats[index]?.kind === 'human');
      if (nextHuman >= 0) return {
        ...value, state, drafts, viewerIndex: nextHuman as 0 | 1,
        handoff: nextHuman !== value.viewerIndex, held: false,
      };
      return { ...value, state, drafts, held: false };
    }
    if (state.phase === 'combat') {
      const turnIndex = state.turnIndex;
      if (value.seats[turnIndex]!.kind === 'human') {
        const multipleHumans = value.seats.every(seat => seat.kind === 'human');
        return {
          ...value, state, drafts, viewerIndex: turnIndex,
          handoff: multipleHumans && turnIndex !== value.viewerIndex, held: false,
        };
      }
      return { ...value, state, drafts, handoff: false, held: false };
    }
    return { ...value, state, drafts, handoff: false, held: false };
  };

  useEffect(() => {
    const value = current.current;
    const computerIndex = eligibleComputer(value.state, value.seats);
    if (recoveryRequired || computerIndex < 0 || value.held || value.handoff || value.dialog) return;
    const ownedGeneration = ++generation.current;
    const ownedState = value.state;
    timer.current = setTimeout(() => {
      timer.current = null;
      const latest = current.current;
      if (generation.current !== ownedGeneration || latest.state !== ownedState
        || latest.held || latest.handoff || latest.dialog || eligibleComputer(latest.state, latest.seats) !== computerIndex) return;
      const action = battleshipGameModule.chooseComputerAction(ownedState, ownedState.players[computerIndex]!.actorId, latest.seats[computerIndex]!.level);
      if (!action) {
        update({ ...latest, held: true });
        return;
      }
      const result = applyBattleshipAction(ownedState, ownedState.players[computerIndex]!.actorId, action, actionContext());
      if (!result.accepted || generation.current !== ownedGeneration || current.current.state !== ownedState) {
        update({ ...current.current, held: true });
        return;
      }
      update(afterAction(latest, result.state, computerIndex));
    }, 80);
    return () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      generation.current += 1;
    };
  }, [session.state, session.held, session.handoff, session.dialog, session.seats, recoveryRequired]);

  const viewerPlayer = session.state.players[session.viewerIndex]!;
  const viewerReady = viewerPlayer.fleet !== null;
  const projection = projectBattleshipState(session.state, { kind: 'actor', actorId: viewerPlayer.actorId });
  const computerPaused = eligibleComputer(session.state, session.seats) >= 0 && session.held;
  const computerThinking = eligibleComputer(session.state, session.seats) >= 0 && !session.held;

  const changeDraft = (draft: readonly BattleshipPlacement[]) => {
    const value = session;
    if (current.current !== value || recoveryRequired || value.handoff || value.held
      || value.dialog || value.state.phase !== 'setup' || value.state.players[value.viewerIndex]!.fleet) return;
    const drafts: [readonly BattleshipPlacement[], readonly BattleshipPlacement[]] = [value.drafts[0], value.drafts[1]];
    drafts[value.viewerIndex] = draft;
    update({ ...value, drafts });
  };
  const readyFleet = () => {
    const value = session;
    if (current.current !== value || recoveryRequired || value.handoff || value.held || value.dialog || value.state.phase !== 'setup') return;
    const actorIndex = value.viewerIndex;
    const fleet = validateFleetPlacements(value.drafts[actorIndex], value.state.rules);
    if (!fleet || value.state.players[actorIndex]!.fleet) return;
    const result = applyBattleshipAction(
      value.state, value.state.players[actorIndex]!.actorId,
      { type: 'place_fleet', ships: fleet }, actionContext(),
    );
    if (result.accepted) update(afterAction(value, result.state, actorIndex));
  };
  const fire = (cell: BattleshipCell) => {
    const value = session;
    if (current.current !== value || recoveryRequired || value.dialog) return;
    if (value.handoff || value.held || value.state.phase !== 'combat' || value.state.turnIndex !== value.viewerIndex) return;
    const result = applyBattleshipAction(
      value.state, value.state.players[value.viewerIndex]!.actorId,
      { type: 'fire', row: cell.row, col: cell.col }, actionContext(),
    );
    if (result.accepted) update(afterAction(value, result.state, value.viewerIndex));
  };
  const openNew = () => {
    const value = session;
    if (current.current !== value || recoveryRequired || value.handoff) return;
    clearWork();
    setSetupDraft({ preset: value.state.rules.preset, opponent: value.seats[1].kind, level: value.seats[1].level });
    update({ ...value, dialog: 'new' }, false);
  };
  const closeDialog = () => {
    if (current.current !== session || !session.dialog) return;
    update({ ...session, dialog: null }, false);
  };
  const startMatch = () => {
    if (current.current !== session || session.dialog !== 'new-local' || setupDraftRef.current !== setupDraft) return;
    const seats: [BattleshipSeatOption, BattleshipSeatOption] = [
      { kind: 'human', level: 3 },
      { kind: setupDraft.opponent, level: setupDraft.level },
    ];
    if (recoveryRequired && store.discardProtectedSession(battleshipSessionCodec, data.sessions[battleshipSessionCodec.id]) !== true) return;
    clearWork();
    setRecoveryRequired(false);
    update({
      state: newState(setupDraft.preset),
      matchKey: session.matchKey + 1,
      seats,
      viewerIndex: 0,
      handoff: false,
      held: false,
      drafts: [[], []],
      dialog: null,
    });
  };
  const dialog = session.dialog ? <BoardGameDialog
    title={session.dialog === 'help' ? 'How to play Battleship' : session.dialog === 'new' ? 'New match' : 'Single device setup'}
    onClose={closeDialog}
    onBack={() => {
      if (current.current !== session || !session.dialog) return;
      update({ ...session, dialog: session.dialog === 'new-local' ? 'new' : null }, false);
    }}
    footer={session.dialog === 'new-local' ? <View style={styles.footerActions}>
      <View style={styles.footerButton}><Button label="Cancel" secondary onPress={closeDialog} /></View>
      <View style={styles.footerButton}><Button label="Start new match" onPress={startMatch} /></View>
    </View> : undefined}
  >
    {session.dialog === 'help' ? <BattleshipHelp /> : session.dialog === 'new' ? <BoardPlayOptions
      onCancel={closeDialog}
      onSingleDevice={() => {
        if (current.current === session && session.dialog === 'new') update({ ...session, dialog: 'new-local' }, false);
      }}
      onLocalNetwork={multiplayer ? intent => {
        if (current.current !== session || session.dialog !== 'new') return;
        clearWork();
        const value = session;
        transientNetworkCover.current = true;
        update({ ...value, handoff: true, held: value.held || eligibleComputer(value.state, value.seats) >= 0, dialog: 'new' }, false);
        setNetworkIntent(intent); setRemote(true);
      } : undefined}
    /> : <BattleshipLocalSetup
      draft={setupDraft}
      onChange={next => {
        if (current.current !== session || session.dialog !== 'new-local' || setupDraftRef.current !== setupDraft) return;
        setupDraftRef.current = next;
        setSetupDraft(next);
      }}
      onBack={() => {
        if (current.current === session && session.dialog === 'new-local') update({ ...session, dialog: 'new' }, false);
      }}
    />}
  </BoardGameDialog> : null;

  const gameHeader = useGameHeaderActions([
    {
      id: 'battleship-new', label: 'New game', compactLabel: 'New', order: 10,
      onPress: openNew,
    },
    {
      id: 'battleship-help', label: 'How to play', compactLabel: 'Help', order: 20,
      onPress: () => {
        if (current.current === session && !session.dialog && !session.handoff) update({ ...session, dialog: 'help' }, false);
      },
    },
    ...(computerPaused ? [{
      id: 'battleship-resume', label: 'Resume computer', compactLabel: 'Resume', order: 25,
      onPress: () => {
        if (current.current === session && session.held && !session.handoff && !session.dialog) update({ ...session, held: false });
      },
    }] : []),
  ], !remote && !session.handoff && !recoveryRequired);

  if (remote && multiplayer) return <LocalNetworkScreen initialIntent={networkIntent} client={multiplayer}
    gameId="battleship.naval.v1" closeLabel="Back to play options" onClose={fromMatch => {
      setRemote(false);
      const value = current.current;
      update({ ...value, handoff: true, held: value.held || eligibleComputer(value.state, value.seats) >= 0, dialog: fromMatch ? null : 'new' }, false);
    }} />;

  if (recoveryRequired) return <View testID="battleship-save-recovery" style={styles.cover}>
    <Copy accessibilityRole="header" style={styles.coverTitle}>Saved match unavailable</Copy>
    <Copy>This saved Battleship version is unsupported or damaged. It has not been replaced.</Copy>
    <Button label="Start a replacement match" onPress={() => {
      if (current.current === session) update({ ...session, dialog: 'new' }, false);
    }} />
    <Button label="How to play" secondary onPress={() => {
      if (current.current === session) update({ ...session, dialog: 'help' }, false);
    }} />
    {dialog}
  </View>;

  if (session.handoff) return <View testID="battleship-privacy-cover" style={styles.cover}>
    <Copy accessibilityRole="header" style={styles.coverTitle}>Pass to Player {session.viewerIndex + 1}</Copy>
    <Copy>Private fleet and targeting are hidden.</Copy>
    <Button label={`Reveal Player ${session.viewerIndex + 1}`} onPress={() => {
      if (current.current !== session || !session.handoff) return;
      const durable = !transientNetworkCover.current;
      transientNetworkCover.current = false;
      update({ ...session, handoff: false }, durable);
    }} />
  </View>;

  return <View testID="battleship-screen" style={styles.screen}>
    {!gameHeader.inAppHeader && <View style={styles.toolbar}>
      <View style={styles.toolbarButton}><Button label="New game" secondary onPress={openNew} /></View>
      <View style={styles.toolbarButton}><Button label="How to play" secondary onPress={() => {
        if (current.current === session && !session.dialog && !session.handoff) update({ ...session, dialog: 'help' }, false);
      }} /></View>
      {computerPaused && <View style={styles.toolbarButton}><Button label="Resume computer" onPress={() => {
        if (current.current === session && session.held && !session.handoff && !session.dialog) update({ ...session, held: false });
      }} /></View>}
    </View>}
    {!viewerReady && session.state.phase === 'setup'
      ? <FleetSetup
          key={session.matchKey}
          playerNumber={session.viewerIndex + 1}
          rules={session.state.rules}
          draft={session.drafts[session.viewerIndex]}
          size={500}
          onChange={changeDraft}
          onReady={readyFleet}
        />
      : <BattleshipMatchView projection={projection} pending={computerPaused} computerThinking={computerThinking} onFire={fire} />}
    {dialog}
  </View>;
}

export { PreviewBattleship };

const styles = StyleSheet.create({
  screen: { flex: 1, minHeight: 0, gap: 7, backgroundColor: '#e6eff1' },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  toolbarButton: { flexGrow: 1, minWidth: 110 },
  cover: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24, backgroundColor: '#dbe8e8' },
  coverTitle: { fontSize: 26, lineHeight: 32, fontWeight: '900', color: colors.ink },
  choice: { minHeight: 48, padding: 10, borderWidth: 2, borderColor: colors.line, borderRadius: 10, backgroundColor: colors.white, justifyContent: 'center' },
  choiceSelected: { borderColor: colors.teal, backgroundColor: colors.mint },
  options: { gap: 7 },
  label: { fontWeight: '900' },
  footerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  footerButton: { flex: 1, minWidth: 120 },
});
