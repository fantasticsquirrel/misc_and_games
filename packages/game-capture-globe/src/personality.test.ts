import { applyCaptureAction, createCaptureGame, currentCaptureActor, validateCaptureState } from './engine';
import { captureGlobeGameModule } from './module';
import { CAPTURE_AI_PERSONALITIES, createCaptureAiPersonalities, readCaptureAiPersonality } from './personality';
import type { CaptureAiPersonality, CaptureMapId, CaptureState } from './types';

const actors = ['seat_1', 'seat_2', 'seat_3'];
const context = { commandId: 'personality', nowMs: 0, random: { integer: () => 0 } };
const create = (seed = 91, mapId: CaptureMapId = 'earth-classic-v1') => createCaptureGame({ mapId, seed }, actors, context);
const mutable = (state: CaptureState): any => JSON.parse(JSON.stringify(state));

function restored(state: CaptureState): CaptureState {
  const result = captureGlobeGameModule.deserializeState(captureGlobeGameModule.serializeState(state));
  if (!result.valid) throw new Error('Expected valid saved state');
  return result.state;
}

function beginDeploy(state: CaptureState): CaptureState {
  const result = applyCaptureAction(state, currentCaptureActor(state)!, { type: 'begin-deploy' }, context);
  if (!result.accepted) throw new Error('Expected legal begin-deploy');
  return result.state;
}

test('new matches assign every seat an independent seeded private personality without consulting Math.random', () => {
  const random = jest.spyOn(Math, 'random').mockImplementation(() => { throw new Error('Unexpected unseeded policy draw'); });
  try {
    const state = create();
    expect(state.aiPersonalities).toEqual(create().aiPersonalities);
    expect(Object.keys(state.aiPersonalities!)).toEqual(actors);
    for (const actor of actors) expect(CAPTURE_AI_PERSONALITIES).toContain(readCaptureAiPersonality(state, actor));
    expect(validateCaptureState(state).valid).toBe(true);
    expect(random).not.toHaveBeenCalled();
  } finally { random.mockRestore(); }
});

test('seeded personality samples include all four tendencies for every seat, with repeats permitted within a match', () => {
  const eight = Array.from({ length: 8 }, (_, index) => `seat_${index + 1}`);
  const counts = eight.map(() => Object.fromEntries(CAPTURE_AI_PERSONALITIES.map(personality => [personality, 0])) as Record<CaptureAiPersonality, number>);
  let repeated = false;
  for (let seed = 1; seed <= 128; seed += 1) {
    const values = createCaptureAiPersonalities('earth-classic-v1', eight, seed);
    eight.forEach((actor, index) => { counts[index]![values[actor]!] += 1; });
    repeated ||= new Set(Object.values(values)).size < eight.length;
  }
  for (const sample of counts) for (const personality of CAPTURE_AI_PERSONALITIES) {
    // A deterministic smoke range, not a claim of statistical fairness or playing strength.
    expect(sample[personality]).toBeGreaterThanOrEqual(16);
    expect(sample[personality]).toBeLessThanOrEqual(48);
  }
  expect(repeated).toBe(true);
});

test('authoritative setup uses its existing trusted seed and adds no random draws to setup or battle streams', () => {
  const integer = jest.fn((max: number) => Math.min(917, max - 1));
  const state = createCaptureGame({ mapId: 'earth-classic-v1' }, actors, { random: { cryptographic: true, integer } });
  expect(state.aiPersonalities).toEqual(createCaptureAiPersonalities(state.mapId, actors, 918));
  // One setup seed + 41 territory swaps + 63 extra troops + 43 card swaps.
  expect(integer).toHaveBeenCalledTimes(1 + 41 + 63 + 43);
  expect(state.rngDraws).toBe(41 + 63 + 43);
  const seededInteger = jest.fn(() => { throw new Error('Seeded setup must not draw entropy'); });
  const seeded = createCaptureGame({ mapId: state.mapId, seed: 918 }, actors, { random: { integer: seededInteger } });
  expect(seeded.aiPersonalities).toEqual(state.aiPersonalities);
  expect(seededInteger).not.toHaveBeenCalled();
});

test.each(['earth-classic-v1', 'globe', 'archipelago', 'ringlands', 'ringlands-v2', 'ringlands-v3', 'meridian-reach-v1', 'shattered-reaches-v1'] as const)('%s private personalities survive saved-state reconnect and actions with independent ownership', mapId => {
  const initial = create(91, mapId), decoded = restored(initial), advanced = beginDeploy(decoded);
  expect(decoded).toEqual(initial);
  expect(advanced.aiPersonalities).toEqual(initial.aiPersonalities);
  expect(restored(advanced).aiPersonalities).toEqual(initial.aiPersonalities);
  expect(decoded.aiPersonalities).not.toBe(initial.aiPersonalities);
  const raw = mutable(initial), validated = validateCaptureState(raw);
  if (!validated.valid) throw new Error('Expected valid state');
  raw.aiPersonalities.seat_1 = CAPTURE_AI_PERSONALITIES.find(value => value !== initial.aiPersonalities!.seat_1);
  expect(validated.state.aiPersonalities).toEqual(initial.aiPersonalities);
});

test('schema-1 legacy saves receive stable fallback identities, independent of changing board, RNG, phase, turn, and hand', () => {
  const legacy = mutable(create()); delete legacy.aiPersonalities;
  const first = restored(legacy), changed = mutable(legacy);
  changed.rngState = 0xdeadbeef; changed.rngDraws += 300; changed.turnNumber += 15;
  changed.territories[Object.keys(changed.territories)[0]!].troops += 8;
  changed.players[0].cards = changed.deck.splice(0, 2);
  const different = beginDeploy(changed);
  expect(first.aiPersonalities).toEqual(createCaptureAiPersonalities(first.mapId, actors));
  expect(restored(different).aiPersonalities).toEqual(first.aiPersonalities);
  for (const actor of actors) expect(readCaptureAiPersonality(legacy, actor)).toBe(first.aiPersonalities![actor]);
  expect(restored(first)).toEqual(first);
  expect(captureGlobeGameModule.serializeState(first)).toMatchObject({ stateSchemaVersion: '1', rulesVersion: 'conquest-1' });
});

test.each([
  null, undefined, [], {}, { seat_1: 'guardian' },
  { seat_1: 'guardian', seat_2: 'expansionist', seat_3: 'unknown' },
  { seat_1: 'guardian', seat_2: 'expansionist', seat_3: 'planner', stranger: 'opportunist' },
])('rejects a present corrupt or partial personality field %# rather than silently rerolling', aiPersonalities => {
  expect(validateCaptureState({ ...create(), aiPersonalities })).toMatchObject({ valid: false, issues: [{ code: 'invalid-capture-personalities' }] });
});

test('private personalities never affect or appear in actor/spectator projections, action hints, or projected action events', () => {
  const original = create();
  const variants = CAPTURE_AI_PERSONALITIES.map(personality => ({ ...original, aiPersonalities: Object.fromEntries(actors.map(actor => [actor, personality])) }));
  const viewers = [{ kind: 'spectator' } as const, ...actors.map(actorId => ({ kind: 'actor', actorId } as const))];
  for (const viewer of viewers) for (const state of variants) {
    const view = captureGlobeGameModule.projectState(state, viewer);
    expect(view).toEqual(captureGlobeGameModule.projectState(original, viewer));
    expect(JSON.stringify(view)).not.toMatch(/aiPersonalities|guardian|expansionist|opportunist|planner/);
  }
  const results = variants.map(state => {
    const result = applyCaptureAction(state, actors[0]!, { type: 'begin-deploy' }, context);
    if (!result.accepted) throw new Error('Expected legal action');
    return result;
  });
  for (const result of results) {
    expect(captureGlobeGameModule.availableActions(result.state, actors[0]!)).toEqual(captureGlobeGameModule.availableActions(results[0]!.state, actors[0]!));
    for (const viewer of viewers) expect(result.events.map(event => captureGlobeGameModule.projectEvent(event, viewer))).toEqual(results[0]!.events.map(event => captureGlobeGameModule.projectEvent(event, viewer)));
  }
  const deployed = results[0]!.state, own = Object.keys(deployed.territories).find(id => deployed.territories[id]!.owner === actors[0])!;
  const result = applyCaptureAction(deployed, actors[0]!, { type: 'deploy', territoryId: own, troops: deployed.reinforcements }, context);
  if (!result.accepted) throw new Error('Expected legal deployment');
  expect(result.events.length).toBeGreaterThan(0);
  for (const viewer of viewers) expect(JSON.stringify(result.events.map(event => captureGlobeGameModule.projectEvent(event, viewer)))).not.toMatch(/aiPersonalities|guardian|expansionist|opportunist|planner/);
});
