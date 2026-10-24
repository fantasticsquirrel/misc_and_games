import {
  applyCaptureAction,
  availableCaptureActions,
  createCaptureGame,
  currentCaptureActor,
  resignCapturePlayer,
  validateCaptureState,
  type CaptureAction,
  type CaptureState,
} from '@little-game-hub/game-capture-globe';
import { createStore } from '../../storage/store';
import { readSavedGame } from '../session';
import { captureGlobeSessionCodec, type CaptureSavedGame } from './session';

// Reuse the literal, test-only browser fixture so this rules/storage journey
// remains runnable without Chromium or the PostgreSQL integration harness.
const fixture = require('../../../../qa/fixtures/capture-globe-lifecycle.cjs') as {
  offlineSave(): { sessions: Record<string, { version: number; state: unknown }> };
};
const random = { integer: () => 31337 };
const context = { commandId: 'lifecycle', nowMs: 1, random };

test('a saved game completes trade, deployment, fortification, conquest, victory and a clean new match', async () => {
  const initial = fixture.offlineSave();
  initial.sessions.chess = { version: 1, state: { preserved: true } };
  let raw: string | null = JSON.stringify(initial);
  const driver = {
    getItem: async () => raw,
    setItem: async (_key: string, value: string) => { raw = value; },
  };
  let store = createStore(driver);
  await store.hydrate();
  const saved = readSavedGame(store.getSnapshot().data.sessions, captureGlobeSessionCodec)!;
  expect(saved).not.toBeNull();
  let state = saved.state;
  const phases = new Set([state.phase]);

  async function checkpoint(next: CaptureState) {
    expect(validateCaptureState(next).valid).toBe(true);
    expect(store.saveSession(captureGlobeSessionCodec, { ...saved, state: next })).toBe(true);
    await store.flush();
    expect(store.getSnapshot().error).toBeNull();
    // Reconstruct the store, not just the in-memory codec, after every action.
    store = createStore(driver);
    await store.hydrate();
    const restored = readSavedGame(store.getSnapshot().data.sessions, captureGlobeSessionCodec)!;
    expect(restored).toEqual({ ...saved, state: next });
    expect(restored.state).not.toBe(next);
    expect(store.getSnapshot().data.sessions.chess).toEqual({ version: 1, state: { preserved: true } });
    state = restored.state;
    phases.add(state.phase);
  }

  async function perform(actor: string, action: CaptureAction) {
    const before = JSON.stringify(state);
    const result = applyCaptureAction(state, actor, action, context);
    expect(result.accepted).toBe(true);
    expect(JSON.stringify(state)).toBe(before);
    if (!result.accepted) throw new Error(`${action.type} rejected: ${result.rejection.code}`);
    // A restored checkpoint must yield identical dice, cards and next state.
    expect(applyCaptureAction(JSON.parse(before), actor, action, context)).toEqual(result);
    await checkpoint(result.state);
    return result.events;
  }

  function reject(actor: string, action: CaptureAction, code: string) {
    const before = JSON.stringify(state), diskBefore = raw;
    expect(applyCaptureAction(state, actor, action, context)).toMatchObject({ accepted: false, rejection: { code } });
    expect(JSON.stringify(state)).toBe(before);
    expect(raw).toBe(diskBefore);
  }

  reject('seat_2', { type: 'begin-deploy' }, 'not-eligible');
  await perform('seat_1', { type: 'trade', cardIds: [0, 3, 6], bonusTerritoryId: 'northreach-4' });
  expect(state.tradeCount).toBe(1);
  expect(state.players[0]!.cards).toHaveLength(0);
  expect(state.reinforcements).toBe(10);
  await perform('seat_1', { type: 'begin-deploy' });
  reject('seat_1', { type: 'finish-deploy' }, 'deployment-required');
  reject('seat_1', { type: 'deploy', territoryId: 'northreach-5', troops: 1 }, 'invalid-deployment');
  await perform('seat_1', { type: 'deploy', territoryId: 'northreach-4', troops: state.reinforcements });
  await perform('seat_1', { type: 'finish-deploy' });
  reject('seat_1', { type: 'attack', from: 'northreach-4', to: 'northreach-1', dice: 3 }, 'invalid-attack');
  await perform('seat_1', { type: 'end-attack' });
  await perform('seat_1', { type: 'fortify', from: 'northreach-1', to: 'northreach-3', troops: 3 });
  expect(currentCaptureActor(state)).toBe('seat_2');
  expect(state.turnNumber).toBe(8);
  expect(state.players[0]!.cards).toHaveLength(0);
  reject('seat_1', { type: 'end-turn' }, 'not-eligible');

  await perform('seat_2', { type: 'begin-deploy' });
  await perform('seat_2', { type: 'deploy', territoryId: 'northreach-5', troops: state.reinforcements });
  await perform('seat_2', { type: 'finish-deploy' });
  await perform('seat_2', { type: 'end-attack' });
  await perform('seat_2', { type: 'end-turn' });
  expect(currentCaptureActor(state)).toBe('seat_1');
  expect(state.turnNumber).toBe(9);

  await perform('seat_1', { type: 'begin-deploy' });
  await perform('seat_1', { type: 'deploy', territoryId: 'northreach-4', troops: state.reinforcements });
  await perform('seat_1', { type: 'finish-deploy' });
  for (let battle = 0; battle < 10 && state.phase === 'attack'; battle += 1) {
    await perform('seat_1', { type: 'attack', from: 'northreach-4', to: 'northreach-5', dice: 3 });
  }
  expect(state.phase).toBe('occupy');
  reject('seat_1', { type: 'end-attack' }, 'invalid-action');
  reject('seat_1', { type: 'occupy', troops: 0 }, 'occupation-required');
  const victory = await perform('seat_1', { type: 'occupy', troops: state.pendingOccupation!.minimum });
  expect(victory).toEqual(expect.arrayContaining([
    expect.objectContaining({ type: 'player.eliminated', actorId: 'seat_2', transferredCards: 2 }),
    { type: 'game.won', actorId: 'seat_1' },
  ]));
  expect(state.winner).toBe('seat_1');
  expect(state.players[0]!.cards.map(card => card.id)).toEqual([1, 2]);
  expect(state.players[1]!.cards).toHaveLength(0);
  expect(currentCaptureActor(state)).toBeNull();
  expect(availableCaptureActions(state, 'seat_1')).toEqual([]);
  expect(phases).toEqual(new Set(['trade', 'deploy', 'attack', 'fortify', 'occupy', 'completed']));
  reject('seat_1', { type: 'begin-deploy' }, 'game-over');

  const completed = JSON.stringify(state);
  const fresh = createCaptureGame({ mapId: 'globe', seed: 31337 }, ['seat_1', 'seat_2'], { random });
  expect(JSON.stringify(state)).toBe(completed);
  await checkpoint(fresh);
  expect(state).toMatchObject({ phase: 'trade', turnNumber: 1, winner: null, tradeCount: 0, pendingOccupation: null });
  expect(state.players.every(player => !player.eliminated && player.cards.length === 0)).toBe(true);
  expect(state.deck).toHaveLength(50);
  expect(state.discard).toEqual([]);
  expect(state.resignedActors).toEqual([]);
});

test('resignation remains terminal after a save/load without mutating the original match', async () => {
  let raw: string | null = null;
  const driver = { getItem: async () => raw, setItem: async (_key: string, value: string) => { raw = value; } };
  const store = createStore(driver);
  await store.hydrate();
  const initial = createCaptureGame({ mapId: 'shattered-reaches-v1', seed: 31337 }, ['seat_1', 'seat_2'], { random });
  const resigned = resignCapturePlayer(initial, 'seat_1', context);
  expect(resigned.accepted).toBe(true);
  if (!resigned.accepted) throw new Error('Resignation rejected');
  const saved: CaptureSavedGame = { state: resigned.state, seats: [{ kind: 'human', level: 3 }, { kind: 'computer', level: 3 }], held: true };
  expect(store.saveSession(captureGlobeSessionCodec, saved)).toBe(true);
  await store.flush();
  const restoredStore = createStore(driver);
  await restoredStore.hydrate();
  expect(readSavedGame(restoredStore.getSnapshot().data.sessions, captureGlobeSessionCodec)).toEqual(saved);
  expect(resigned.state).toMatchObject({ phase: 'completed', winner: 'seat_2', resignedActors: ['seat_1'] });
  expect(resignCapturePlayer(resigned.state, 'seat_1', context)).toMatchObject({ accepted: false });
  expect(initial).toMatchObject({ phase: 'trade', winner: null, resignedActors: [] });
});
