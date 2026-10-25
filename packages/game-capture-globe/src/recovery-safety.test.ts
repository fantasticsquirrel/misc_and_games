import { applyCaptureAction, availableCaptureActions, CAPTURE_MAX_TROOPS, createCaptureGame, currentCaptureActor, resignCapturePlayer, validateCaptureState } from './engine';
import { captureGlobeGameModule } from './module';
import { getCaptureMap } from './maps';
import type { CaptureAction, CaptureState } from './types';

const fallback = { integer: (max: number) => Math.min(71, max - 1) };
const context = { commandId: 'bounds', nowMs: 1, random: fallback };
function game(): any { return JSON.parse(JSON.stringify(createCaptureGame({ seed: 71 }, ['one', 'two', 'three'], { random: fallback }))); }
function action(state: CaptureState, move: CaptureAction, random = fallback) { return applyCaptureAction(state, currentCaptureActor(state)!, move, { ...context, random }); }
function attackState(): { state: any; from: string; to: string } {
  const state = game(); state.phase = 'attack'; state.reinforcements = 0;
  const from = getCaptureMap(state.mapId).territories.find(t => state.territories[t.id].owner === 'one' && t.adjacent.some(id => state.territories[id].owner !== 'one'))!;
  const to = from.adjacent.find(id => state.territories[id].owner !== 'one')!;
  state.territories[from.id].troops = 8; state.territories[to].troops = 8;
  return { state, from: from.id, to };
}
function tradeState(): { state: any; ids: number[]; bonus: string | null } {
  const state = game(); const cards = [0, 3, 6].map(id => state.deck.find((card: any) => card.id === id));
  state.deck = state.deck.filter((card: any) => ![0, 3, 6].includes(card.id)); state.players[0].cards = cards;
  return { state, ids: [0, 3, 6], bonus: cards.find((card: any) => state.territories[card.territoryId].owner === 'one')?.territoryId ?? null };
}

test('trusted secure setup samples every shuffle and troop placement directly while seeded offline stays reproducible', () => {
  const integer = jest.fn((max: number) => max - 1);
  const secure = { cryptographic: true as const, integer };
  const state = createCaptureGame({ seed: 71 }, ['one', 'two', 'three'], { random: secure });
  // 47 territory swaps + (3 * 35 - 48) troop placements + 49 card swaps.
  expect(integer).toHaveBeenCalledTimes(47 + 57 + 49);
  expect(validateCaptureState(state).valid).toBe(true);
  expect(state).not.toEqual(game());
  expect(createCaptureGame({ seed: 71 }, ['one', 'two', 'three'], { random: { integer() { throw new Error('seeded source must not be consulted'); } } })).toEqual(game());
});

test('LAN dice consume secure context even for an old seeded save and never use its predictable word', () => {
  const { state, from, to } = attackState();
  const integer = jest.fn().mockReturnValueOnce(5).mockReturnValueOnce(4).mockReturnValueOnce(3).mockReturnValueOnce(0).mockReturnValueOnce(1);
  const before = JSON.stringify(state);
  const result = action(state, { type: 'attack', from, to, dice: 3 }, { cryptographic: true, integer } as any);
  expect(integer).toHaveBeenCalledTimes(5); expect(integer.mock.calls.every(([bound]) => bound === 6)).toBe(true);
  expect(result).toMatchObject({ accepted: true, events: [{ type: 'battle.rolled', attackerDice: [6, 5, 4], defenderDice: [2, 1], attackerLosses: 0, defenderLosses: 2 }] });
  expect(JSON.stringify(state)).toBe(before);
  if (result.accepted) expect(validateCaptureState(result.state).valid).toBe(true);
});

test('remaining cards from an old seeded save use secure selection and refill also consumes secure randomness', () => {
  const state = game(); state.phase = 'fortify'; state.reinforcements = 0; state.conqueredThisTurn = true;
  const last = state.deck[state.deck.length - 1];
  const integer = jest.fn((max: number) => max - 1);
  const first = action(state, { type: 'end-turn' }, { cryptographic: true, integer } as any);
  expect(integer).toHaveBeenCalledTimes(1); expect(integer).toHaveBeenCalledWith(50);
  expect(first).toMatchObject({ accepted: true, events: expect.arrayContaining([expect.objectContaining({ type: 'card.drawn', actorId: 'one', card: last })]) });
  state.discard = state.deck; state.deck = []; integer.mockClear();
  const refill = action(state, { type: 'end-turn' }, { cryptographic: true, integer } as any);
  expect(integer).toHaveBeenCalledTimes(50);
  if (refill.accepted) expect(validateCaptureState(refill.state).valid).toBe(true);
  else throw new Error('Secure refill unexpectedly rejected');
});

test('deploy rejects overflow atomically, excludes full targets, and accepts the exact cap', () => {
  const state = game(); state.phase = 'deploy'; state.reinforcements = 2;
  const id = Object.keys(state.territories).find(key => state.territories[key].owner === 'one')!;
  state.territories[id].troops = CAPTURE_MAX_TROOPS - 1;
  const before = JSON.stringify(state);
  expect(action(state, { type: 'deploy', territoryId: id, troops: 2 })).toMatchObject({ accepted: false, rejection: { code: 'state-limit-reached' } });
  expect(JSON.stringify(state)).toBe(before);
  const result = action(state, { type: 'deploy', territoryId: id, troops: 1 }); expect(result.accepted).toBe(true);
  if (result.accepted) {
    expect(validateCaptureState(result.state).valid).toBe(true);
    expect(availableCaptureActions(result.state, 'one')).toEqual([expect.objectContaining({ type: 'deploy', territoryIds: expect.not.arrayContaining([id]) })]);
  }
});

test('trade reward, trade counter, and territory bonus reject overflow without losing cards', () => {
  for (const limit of ['reinforcements', 'count', 'bonus']) {
    const { state, ids, bonus } = tradeState();
    let target = bonus;
    if (limit === 'reinforcements') state.reinforcements = CAPTURE_MAX_TROOPS;
    if (limit === 'count') state.tradeCount = 1_000_000;
    if (limit === 'bonus') {
      target = state.players[0].cards[0].territoryId; state.territories[target!].owner = 'one'; state.territories[target!].troops = CAPTURE_MAX_TROOPS - 1;
    }
    const before = JSON.stringify(state);
    expect(action(state, { type: 'trade', cardIds: ids, bonusTerritoryId: target })).toMatchObject({ accepted: false, rejection: { code: 'state-limit-reached' } });
    expect(JSON.stringify(state)).toBe(before);
  }
});

test('fortification and advancing a maximum turn reject before any state or random change', () => {
  const state = game(); state.phase = 'fortify'; state.reinforcements = 0;
  const definition = getCaptureMap(state.mapId).territories[0]!; const from = definition.id, to = definition.adjacent[0]!;
  state.territories[from] = { owner: 'one', troops: 5 }; state.territories[to] = { owner: 'one', troops: CAPTURE_MAX_TROOPS };
  const before = JSON.stringify(state);
  expect(action(state, { type: 'fortify', from, to, troops: 1 })).toMatchObject({ accepted: false, rejection: { code: 'state-limit-reached' } });
  expect(JSON.stringify(state)).toBe(before);
  state.turnNumber = Number.MAX_SAFE_INTEGER;
  expect(action(state, { type: 'end-turn' })).toMatchObject({ accepted: false, rejection: { code: 'state-limit-reached' } });
  expect(resignCapturePlayer(state, 'one', context)).toMatchObject({ accepted: false, rejection: { code: 'state-limit-reached' } });
});

test('battle and refill draw counters cannot produce nonserializable accepted states', () => {
  const { state, from, to } = attackState(); state.rngDraws = Number.MAX_SAFE_INTEGER - 4;
  const integer = jest.fn(() => 0);
  expect(action(state, { type: 'attack', from, to, dice: 3 }, { cryptographic: true, integer } as any)).toMatchObject({ accepted: false, rejection: { code: 'state-limit-reached' } });
  expect(integer).not.toHaveBeenCalled();
  state.phase = 'fortify'; state.conqueredThisTurn = true; state.discard = state.deck; state.deck = [];
  expect(action(state, { type: 'end-turn' })).toMatchObject({ accepted: false, rejection: { code: 'state-limit-reached' } });
});

test('module active-actor adapter distinguishes historical seats from living players', () => {
  const state = game();
  expect(captureGlobeGameModule.isActorActive(state, 'one')).toBe(true);
  expect(captureGlobeGameModule.isActorActive(state, 'unknown')).toBe(false);
  const result = resignCapturePlayer(state, 'one', context); expect(result.accepted).toBe(true);
  if (result.accepted) expect(captureGlobeGameModule.isActorActive(result.state, 'one')).toBe(false);
});

test('action hints do not advertise impossible capped trades, deployments, attacks or turn endings', () => {
  const { state: trade, bonus } = tradeState();
  trade.tradeCount = 1_000_000;
  expect(availableCaptureActions(trade, 'one')).toEqual([{ type: 'begin-deploy' }]);
  trade.tradeCount = 0; trade.reinforcements = CAPTURE_MAX_TROOPS;
  expect(availableCaptureActions(trade, 'one')).toEqual([{ type: 'begin-deploy' }]);
  if (bonus) {
    trade.reinforcements = 0;
    for (const card of trade.players[0].cards) if (trade.territories[card.territoryId].owner === 'one') trade.territories[card.territoryId].troops = CAPTURE_MAX_TROOPS;
    expect(availableCaptureActions(trade, 'one')).toEqual([{ type: 'begin-deploy' }]);
  }
  trade.phase = 'deploy'; trade.reinforcements = 2;
  for (const territory of Object.values(trade.territories) as Array<{ owner: string; troops: number }>) if (territory.owner === 'one') territory.troops = CAPTURE_MAX_TROOPS;
  expect(availableCaptureActions(trade, 'one')).toEqual([]);
  const { state, from, to } = attackState(); state.rngDraws = Number.MAX_SAFE_INTEGER - 3;
  const attack = availableCaptureActions(state, 'one').find(hint => hint.type === 'attack');
  expect(attack?.type === 'attack' && attack.sources.find(source => source.id === from)?.maxDice).toBe(1);
  expect(action(state, { type: 'attack', from, to, dice: 1 }).accepted).toBe(true);
  state.rngDraws = Number.MAX_SAFE_INTEGER - 1;
  expect(availableCaptureActions(state, 'one')).toEqual([{ type: 'end-attack' }]);
  state.phase = 'fortify'; state.turnNumber = Number.MAX_SAFE_INTEGER;
  expect(availableCaptureActions(state, 'one')).toEqual([]);
  state.turnNumber = 1; state.rngDraws = Number.MAX_SAFE_INTEGER; state.conqueredThisTurn = true;
  expect(availableCaptureActions(state, 'one')).toEqual([]);
});

test('fortify hints omit disconnected or entirely full groups without excluding full movable sources', () => {
  const state = game(); state.phase = 'fortify'; state.reinforcements = 0;
  for (const territory of Object.values(state.territories) as Array<{ owner: string; troops: number }>) if (territory.owner === 'one') territory.troops = CAPTURE_MAX_TROOPS;
  expect(availableCaptureActions(state, 'one')).toEqual([{ type: 'end-turn' }]);
  const definition = getCaptureMap(state.mapId).territories[0]!, from = definition.id, to = definition.adjacent[0]!;
  state.territories[from] = { owner: 'one', troops: CAPTURE_MAX_TROOPS };
  state.territories[to] = { owner: 'one', troops: CAPTURE_MAX_TROOPS - 1 };
  expect(availableCaptureActions(state, 'one')).toEqual([
    { type: 'fortify', territoryIds: expect.arrayContaining([from, to]) }, { type: 'end-turn' },
  ]);
  const result = action(state, { type: 'fortify', from, to, troops: 1 });
  expect(result.accepted).toBe(true);
  if (result.accepted) expect(validateCaptureState(result.state).valid).toBe(true);
});

test('classic Earth secure setup, private card selection and refill use the 42-territory/44-card bounds',()=>{
  const integer=jest.fn((max:number)=>max-1),secure={cryptographic:true as const,integer};
  const base=createCaptureGame({mapId:'earth-classic-v1',seed:71},['one','two','three'],{random:secure});
  // 41 territory swaps + (3 * 35 - 42) troop placements + 43 card swaps.
  expect(integer).toHaveBeenCalledTimes(41+63+43);expect(validateCaptureState(base).valid).toBe(true);
  const state={...base,phase:'fortify' as const,reinforcements:0,conqueredThisTurn:true};integer.mockClear();
  const drawn=action(state,{type:'end-turn'},secure);expect(drawn.accepted).toBe(true);
  expect(integer).toHaveBeenCalledTimes(1);expect(integer).toHaveBeenCalledWith(44);
  if(drawn.accepted)expect(validateCaptureState(drawn.state).valid).toBe(true);
  integer.mockClear();const refill=action({...state,deck:[],discard:state.deck},{type:'end-turn'},secure);
  expect(integer).toHaveBeenCalledTimes(44);expect(refill.accepted).toBe(true);
  if(refill.accepted)expect(validateCaptureState(refill.state).valid).toBe(true);
});
