import { expect } from '@jest/globals';
import { createStore, STORAGE_KEY } from '../../storage/store';
import { readSavedGame } from '../session';
import { CAMPAIGN_ATTACKS, CAMPAIGN_TECH_TREE, createCampaignProgress } from './campaign';
import { advance, createKaleidrift, pauseRun, POWER_UP_KINDS, resumeRun, startCampaignLevel, startRun, type KaleidriftState, type PowerUpKind } from './engine';
import { kaleidriftSessionCodec } from './session';

// JSON has one zero; laser velocities can contain -0 without changing physics.
// Keep strict structural comparison, distinguishing absent from undefined fields.
expect.addEqualityTesters([(a: unknown, b: unknown) => a === 0 && b === 0 ? true : undefined]);

const input = { move: { x: 0, y: 0 }, aim: { x: 1, y: 0 } };
const maxProgress = {
  ...createCampaignProgress(), credits: 71, highestUnlocked: 120,
  unlockedAttacks: [...CAMPAIGN_ATTACKS],
  techRanks: Object.fromEntries(CAMPAIGN_TECH_TREE.map(node => [node.id, node.costs.length])),
};
function arcade(power?: PowerUpKind): KaleidriftState {
  const state = startRun(createKaleidrift());
  if (!power) return state;
  // Collect a real pickup through the engine, rather than installing weapon state.
  return { ...state, nextId: 2, pickups: [{
    id: 1, kind: power, x: state.player.x, y: state.player.y,
    radius: 12, durationMs: 6000, remainingMs: 10000,
  }] };
}

test.each([
  ['Arcade pulse', () => arcade()],
  ...POWER_UP_KINDS.map(kind => [`Arcade ${kind}`, () => arcade(kind)] as const),
  ['max-upgraded Campaign', () => startCampaignLevel(120, maxProgress)],
] as const)('%s live firing survives the strict store, disk hydration and paused restore', async (_name, start) => {
  let raw: string | null = null;
  const driver = { getItem: async () => raw, setItem: jest.fn(async (_key: string, value: string) => { raw = value; }) };
  const store = createStore(driver);
  await store.hydrate();
  let state = start();
  // First emission, a sub-step copy, then sustained firing through multiple clocks.
  for (const elapsed of [64, 56, 1, 7, ...Array<number>(20).fill(64)]) {
    state = advance(state, input, elapsed, () => 0.1);
    if (state.weaponPhaseMs >= 120) expect(state.shots.length).toBeGreaterThan(0);
    // Deliberately pass the live object. JSON.stringify here would hide the bug.
    store.saveSession(kaleidriftSessionCodec, { state });
    expect(store.getSnapshot().error).toBeNull();
    await store.flush();
    expect(driver.setItem).toHaveBeenLastCalledWith(STORAGE_KEY, expect.any(String));
    const cold = createStore(driver);
    await cold.hydrate();
    const restored = readSavedGame(cold.getSnapshot().data.sessions, kaleidriftSessionCodec);
    expect(restored).toStrictEqual({ state: pauseRun(state) });
    expect(restored!.state.shots).not.toBe(state.shots);
    if (state.shots.length) expect(restored!.state.shots[0]).not.toBe(state.shots[0]);
    expect(advance(resumeRun(restored!.state), input, 16, () => 0.1))
      .toStrictEqual(advance(state, input, 16, () => 0.1));
    expect(state.phase).toBe('playing');
  }
});
