import {
  applyCaptureAction, availableCaptureActions, captureTradeSets, createCaptureGame,
  currentCaptureActor, validateCaptureState,
} from './engine';
import { captureGlobeGameModule } from './module';
import type { CaptureAction, CaptureMapId, CaptureState } from './types';

const context = { commandId: 'turn-progression', nowMs: 0, random: { integer: () => 0 } };
const create = (mapId: CaptureMapId = 'earth-classic-v1') => createCaptureGame({ mapId, seed: 91 }, ['seat_1', 'seat_2', 'seat_3'], context);
function perform(state: CaptureState, action: CaptureAction) {
  const before = JSON.stringify(state), result = applyCaptureAction(state, 'seat_1', action, context);
  expect(JSON.stringify(state)).toBe(before);
  if (!result.accepted) throw new Error(`${action.type}: ${result.rejection.code}`);
  expect(validateCaptureState(result.state).valid).toBe(true);
  return result;
}
const owned = (state: CaptureState) => Object.keys(state.territories).filter(id => state.territories[id]!.owner === 'seat_1');

// Both offline play and the authoritative LAN adapter use this same action.
test.each(['earth-classic-v1', 'globe', 'archipelago'] as const)('%s final placement atomically enters attack exactly once, including split deployment', mapId => {
  const initial = create(mapId), deployed = perform(initial, { type: 'begin-deploy' }).state;
  const [first, second] = owned(deployed);
  const partial = perform(deployed, { type: 'deploy', territoryId: first!, troops: deployed.reinforcements - 1 });
  expect(partial.state).toMatchObject({ phase: 'deploy', reinforcements: 1 });
  const final = perform(partial.state, { type: 'deploy', territoryId: second!, troops: 1 });
  expect(final.state).toMatchObject({ phase: 'attack', resumePhase: null, reinforcements: 0, turnNumber: initial.turnNumber, turnIndex: initial.turnIndex });
  expect(currentCaptureActor(final.state)).toBe('seat_1');
  expect(final.events).toEqual([{ type: 'troops.deployed', actorId: 'seat_1', territoryId: second, troops: 1 }]);
  expect(availableCaptureActions(final.state, 'seat_1').some(action => action.type === 'finish-deploy')).toBe(false);
  expect(captureGlobeGameModule.projectState(final.state, { kind: 'actor', actorId: 'seat_1' })).toMatchObject({ phase: 'attack', reinforcements: 0 });
  expect(applyCaptureAction(final.state, 'seat_1', { type: 'deploy', territoryId: second!, troops: 1 }, context)).toMatchObject({ accepted: false });
  expect(applyCaptureAction(final.state, 'seat_1', { type: 'finish-deploy' }, context)).toMatchObject({ accepted: false });
  expect(perform(final.state, { type: 'end-attack' }).state.phase).toBe('fortify');
});

test('an all-at-once deployment changes the saved phase immediately, without requiring an extra command', () => {
  const state = perform(create(), { type: 'begin-deploy' }).state, territoryId = owned(state)[0]!;
  const result = perform(state, { type: 'deploy', territoryId, troops: state.reinforcements });
  expect(result.state.territories[territoryId]!.troops).toBe(state.territories[territoryId]!.troops + state.reinforcements);
  const restored = captureGlobeGameModule.deserializeState(captureGlobeGameModule.serializeState(result.state));
  expect(restored).toMatchObject({ valid: true, state: { phase: 'attack', resumePhase: null, reinforcements: 0 } });
});

test('multiple mandatory elimination trades keep deployment required, then automatically resume the same attack turn', () => {
  const initial = create();
  const cards = initial.deck.slice(0, 9);
  let state: CaptureState = { ...initial, phase: 'trade', resumePhase: 'attack', reinforcements: 0, conqueredThisTurn: true,
    deck: initial.deck.slice(9), players: initial.players.map((player, index) => index === 0 ? { ...player, cards } : player) };
  expect(validateCaptureState(state).valid).toBe(true);
  for (let trade = 0; trade < 2; trade += 1) {
    const cardIds = captureTradeSets(state.players[0]!.cards)[0]!;
    const bonusTerritoryId = state.cardBonusesThisTurn === 0 ? state.players[0]!.cards
      .filter(card => cardIds.includes(card.id)).map(card => card.territoryId)
      .find(id => id !== null && state.territories[id]!.owner === 'seat_1') ?? null : null;
    state = perform(state, { type: 'trade', cardIds, bonusTerritoryId }).state;
    expect(state.phase).toBe(trade === 0 ? 'trade' : 'deploy');
    expect(state.resumePhase).toBe('attack');
  }
  expect(state.reinforcements).toBe(10);
  expect(applyCaptureAction(state, 'seat_1', { type: 'end-attack' }, context)).toMatchObject({ accepted: false });
  const territoryId = owned(state)[0]!;
  state = perform(state, { type: 'deploy', territoryId, troops: 9 }).state;
  expect(state).toMatchObject({ phase: 'deploy', resumePhase: 'attack', reinforcements: 1 });
  state = perform(state, { type: 'deploy', territoryId, troops: 1 }).state;
  expect(state).toMatchObject({ phase: 'attack', resumePhase: null, reinforcements: 0, turnNumber: initial.turnNumber, conqueredThisTurn: true });
});

test('legacy zero-reinforcement saves remain valid and resumable without changing their stored map', () => {
  const legacy: CaptureState = { ...create('globe'), phase: 'deploy', resumePhase: 'attack', reinforcements: 0 };
  const decoded = captureGlobeGameModule.deserializeState(captureGlobeGameModule.serializeState(legacy));
  expect(decoded).toMatchObject({ valid: true, state: { phase: 'deploy', mapId: 'globe', resumePhase: 'attack' } });
  expect(perform(legacy, { type: 'finish-deploy' }).state).toMatchObject({ phase: 'attack', mapId: 'globe', resumePhase: null });
  expect(perform({ ...legacy, phase: 'trade' }, { type: 'begin-deploy' }).state).toMatchObject({ phase: 'attack', mapId: 'globe', resumePhase: null });
});
