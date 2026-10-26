import { CAPTURE_AI_BUDGETS, chooseCaptureAiAction, runCaptureAiTurn } from './ai';
import { applyCaptureAction, availableCaptureActions, CAPTURE_NEUTRAL_ACTOR, createCaptureGame, currentCaptureActor, validateCaptureState } from './engine';
import { captureGlobeGameModule } from './module';
import { CAPTURE_AI_PERSONALITIES } from './personality';
import type { CaptureAiLevel, CaptureAiPersonality, CaptureState } from './types';

const actor = 'seat_1';
const levels = [1, 2, 3, 4, 5] as const;
const tacticalLevels = [2, 3, 4, 5] as const;
const context = { commandId: 'strategy-regression', nowMs: 0, random: { integer: () => 0 } };
const mutable = (state: CaptureState): any => JSON.parse(JSON.stringify(state));
function base(personality: CaptureAiPersonality = 'planner'): any {
  const state = mutable(createCaptureGame({ mapId: 'earth-classic-v1', seed: 79 }, [actor, 'seat_2', 'seat_3'], context));
  state.phase = 'attack'; state.reinforcements = 0; state.aiPersonalities[actor] = personality;
  for (const territory of Object.values(state.territories) as Array<{ owner: string; troops: number }>) {
    territory.owner = CAPTURE_NEUTRAL_ACTOR; territory.troops = 40;
  }
  state.territories.alaska = { owner: actor, troops: 8 };
  state.territories.alberta = { owner: 'seat_2', troops: 1 };
  state.territories.japan = { owner: 'seat_2', troops: 1 };
  state.territories.madagascar = { owner: 'seat_3', troops: 1 };
  return state;
}
function valid(state: CaptureState): void { expect(validateCaptureState(state)).toMatchObject({ valid: true }); }
function action(state: CaptureState, level: CaptureAiLevel = 4) {
  const choice = chooseCaptureAiAction(state, actor, level);
  expect(choice).not.toBeNull();
  expect(choice!.candidatesEvaluated).toBeLessThanOrEqual(CAPTURE_AI_BUDGETS[level].maxCandidates);
  expect(choice!.rolloutActions).toBeLessThanOrEqual(CAPTURE_AI_BUDGETS[level].maxRolloutActions);
  return choice!.action;
}

// These cases intentionally retain legal attacks; ending is a strategic choice,
// not a side effect of having no troops or of exhausted action/RNG counters.
test.each(CAPTURE_AI_PERSONALITIES)('%s stops at every difficulty instead of abandoning a threatened source', personality => {
  const state = base(personality);
  state.territories.kamchatka = { owner: 'seat_3', troops: 35 };
  valid(state);
  expect(availableCaptureActions(state, actor).some(hint => hint.type === 'attack')).toBe(true);
  for (const level of levels) expect(action(state, level)).toEqual({ type: 'end-attack' });
});

test.each(CAPTURE_AI_PERSONALITIES)('%s stops at every difficulty before capturing an indefensible new border', personality => {
  const state = base(personality);
  state.territories.ontario = { owner: 'seat_3', troops: 35 };
  valid(state);
  expect(availableCaptureActions(state, actor).some(hint => hint.type === 'attack')).toBe(true);
  for (const level of levels) expect(action(state, level)).toEqual({ type: 'end-attack' });
});

test.each(CAPTURE_AI_PERSONALITIES)('%s does not mistake non-attacking neutral armies for a hostile reserve requirement', personality => {
  const state = base(personality);
  // Every other neighbor is a large neutral buffer, not an attacking opponent.
  valid(state);
  for (const level of tacticalLevels) expect(action(state, level)).toMatchObject({ type: 'attack', from: 'alaska', to: 'alberta' });
});

test.each(CAPTURE_AI_PERSONALITIES)('%s finishes a safe region rather than stopping just because a card was already earned', personality => {
  const state = base(personality);
  state.territories.alaska = { owner: CAPTURE_NEUTRAL_ACTOR, troops: 40 };
  for (const id of ['western-australia', 'eastern-australia', 'new-guinea']) state.territories[id] = { owner: actor, troops: 1 };
  state.territories['western-australia'].troops = 12;
  state.territories.indonesia = { owner: 'seat_2', troops: 1 };
  state.conqueredThisTurn = true;
  valid(state);
  for (const level of tacticalLevels) expect(action(state, level)).toMatchObject({ type: 'attack', from: 'western-australia', to: 'indonesia' });
});

test.each(CAPTURE_AI_PERSONALITIES)('%s pursues a safe public-card elimination opportunity', personality => {
  const state = base(personality);
  state.territories.alaska = { owner: CAPTURE_NEUTRAL_ACTOR, troops: 40 };
  state.territories.alberta = { owner: CAPTURE_NEUTRAL_ACTOR, troops: 40 };
  state.territories.kamchatka = { owner: actor, troops: 14 };
  // Japan is this opponent's final territory. Card identities are not needed to
  // recognize the public card-count reward for eliminating that seat.
  state.players[1].cards = state.deck.splice(0, 4);
  state.conqueredThisTurn = true;
  valid(state);
  for (const level of tacticalLevels) expect(action(state, level)).toMatchObject({ type: 'attack', from: 'kamchatka', to: 'japan' });
});

test.each(CAPTURE_AI_PERSONALITIES)('%s occupation keeps useful troops on both exposed fronts at every difficulty', personality => {
  const state = base(personality);
  state.territories.alaska = { owner: CAPTURE_NEUTRAL_ACTOR, troops: 40 };
  state.territories.brazil = { owner: actor, troops: 18 };
  state.territories.venezuela = { owner: 'seat_2', troops: 0 };
  state.territories.peru = { owner: 'seat_3', troops: 10 };
  state.territories['north-africa'] = { owner: 'seat_3', troops: 14 };
  state.territories['central-america'] = { owner: 'seat_3', troops: 12 };
  state.phase = 'occupy'; state.pendingOccupation = { from: 'brazil', to: 'venezuela', minimum: 3, maximum: 17 };
  valid(state);
  for (const level of levels) {
    const choice = action(state, level);
    expect(choice.type).toBe('occupy');
    if (choice.type !== 'occupy') throw new Error('Expected mandatory occupation');
    expect(choice.troops).toBeGreaterThanOrEqual(3);
    expect(choice.troops).toBeLessThan(17);
    const result = applyCaptureAction(state, actor, choice, context);
    expect(result.accepted).toBe(true);
    if (!result.accepted) throw new Error('Expected legal reserve-aware occupation');
    valid(result.state);
    expect(result.state.territories.brazil!.troops).toBeGreaterThan(1);
    expect(result.state.territories.venezuela!.troops).toBeGreaterThan(1);
  }
});

test('other seats private tendencies and card identities do not affect any level decision', () => {
  const state = base('opportunist');
  state.players[1].cards = state.deck.splice(0, 4);
  state.players[2].cards = state.deck.splice(0, 2);
  const changed = mutable(state);
  changed.aiPersonalities.seat_2 = 'guardian'; changed.aiPersonalities.seat_3 = 'expansionist';
  for (const index of [1, 2]) {
    const old = changed.players[index].cards;
    changed.players[index].cards = changed.deck.splice(0, old.length);
    changed.deck.push(...old);
  }
  changed.deck.reverse(); changed.rngState = 0xdeadbeef;
  valid(state); valid(changed);
  for (const level of levels) expect(chooseCaptureAiAction(changed, actor, level)).toEqual(chooseCaptureAiAction(state, actor, level));
});

test('four profiles have distinct deterministic tendencies across the same small public opportunity set', () => {
  const signatures = new Map<CaptureAiPersonality, string[]>();
  for (const personality of CAPTURE_AI_PERSONALITIES) signatures.set(personality, []);
  // Fixed grid, no randomness: small first-card opportunities and post-card
  // opportunities under several modest adjacent threats. This is behavioral
  // diversity coverage, not an ordering of playing strength or an exact score test.
  for (const troops of [4, 5, 6, 8, 10, 14]) for (const defenders of [1, 3]) for (const threat of [1, 3, 5, 9]) for (const conquered of [false, true]) {
    const state = base();
    state.territories.alaska.troops = troops;
    state.territories.alberta.troops = defenders;
    state.territories.kamchatka = { owner: 'seat_3', troops: threat };
    state.conqueredThisTurn = conquered;
    valid(state);
    for (const personality of CAPTURE_AI_PERSONALITIES) {
      state.aiPersonalities[actor] = personality;
      const choice = action(state);
      signatures.get(personality)!.push(choice.type === 'attack' ? choice.to : choice.type);
    }
  }
  expect(new Set([...signatures.values()].map(values => values.join('|'))).size).toBe(4);
  const attackCount = (personality: CaptureAiPersonality) => signatures.get(personality)!.filter(value => value !== 'end-attack').length;
  expect(attackCount('guardian')).toBeLessThan(attackCount('expansionist'));
});

test.each(CAPTURE_AI_PERSONALITIES)('%s serialized replay makes identical legal progress and eventually hands over its turn', personality => {
  let state: CaptureState = createCaptureGame({ mapId: 'earth-classic-v1', seed: 471 }, [actor, 'seat_2', 'seat_3'], context);
  state = { ...state, aiPersonalities: { ...state.aiPersonalities, [actor]: personality } };
  let actions = 0;
  for (let batch = 0; batch < 8 && currentCaptureActor(state) === actor; batch += 1) {
    const decoded = captureGlobeGameModule.deserializeState(captureGlobeGameModule.serializeState(state));
    expect(decoded.valid).toBe(true);
    if (!decoded.valid) throw new Error('Expected valid saved computer checkpoint');
    expect(chooseCaptureAiAction(decoded.state, actor, 5)).toEqual(chooseCaptureAiAction(state, actor, 5));
    const first = runCaptureAiTurn(state, actor, 5, 'replay', 4);
    const replay = runCaptureAiTurn(decoded.state, actor, 5, 'replay', 4);
    expect(replay).toEqual(first);
    expect(first.actions).toBeGreaterThan(0);
    expect(first.actions).toBeLessThanOrEqual(4);
    valid(first.state); actions += first.actions; state = first.state;
  }
  expect(actions).toBeGreaterThan(0);
  expect(currentCaptureActor(state)).not.toBe(actor);
  expect(state.aiPersonalities![actor]).toBe(personality);
});

test('large surplus armies can afford a breakthrough instead of hoarding forever', () => {
  for (const personality of CAPTURE_AI_PERSONALITIES) {
    const state = base(personality);
    state.territories.alaska.troops = 1000;
    state.territories.alberta.troops = 50;
    // Other buffers are deliberately too costly; the useful attacking front is
    // against Alberta, whose price is modest relative to the available army.
    for (const territory of Object.values(state.territories) as Array<{ owner: string; troops: number }>) {
      if (territory.owner === CAPTURE_NEUTRAL_ACTOR) territory.troops = 10000;
    }
    valid(state);
    for (const level of tacticalLevels) expect(action(state, level)).toMatchObject({ type: 'attack', from: 'alaska', to: 'alberta' });
  }
});

test('tiny Expert rollout budgets use a legal fallback and never omit a mandatory occupation to exceed the cap', () => {
  const state = base('expansionist');
  valid(state);
  for (let maxRolloutActions = 0; maxRolloutActions <= 40; maxRolloutActions += 1) {
    const choice = chooseCaptureAiAction(state, actor, 5, { ...CAPTURE_AI_BUDGETS[5], maxCandidates: 1, maxRolloutActions })!;
    expect(choice.action).toMatchObject({ type: 'attack', from: 'alaska', to: 'alberta' });
    expect(choice.candidatesEvaluated).toBeLessThanOrEqual(1);
    expect(choice.rolloutActions).toBeLessThanOrEqual(maxRolloutActions);
    expect(applyCaptureAction(state, actor, choice.action, context).accepted).toBe(true);
  }
});
