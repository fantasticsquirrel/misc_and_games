import { ClientError } from '../../errors.js';
import { CAPTURE_EARTH_MAP_ID, CAPTURE_SHATTERED_MAP_ID } from '../captureSupport.js';
import { ACTOR, boundedInteger, exact, isJson, record, revision } from '../wire.js';

const CAPTURE_REGION_IDS = {
  globe: [['northreach', 8], ['southreach', 6], ['westfold', 7], ['sunlands', 7], ['eastreach', 12], ['isleward', 8]],
  archipelago: [['gale', 8], ['orchid', 8], ['lantern', 8], ['mangrove', 8], ['mirror', 8], ['thunder', 8]],
  ringlands: [['outer-north', 8], ['second-ring', 8], ['third-ring', 8], ['fourth-ring', 8], ['inner-ring', 8], ['core', 8]],
  'ringlands-v2': [['boreal', 8], ['storm', 8], ['dawn', 8], ['ember', 8], ['verdant', 8], ['moon', 8]],
  'ringlands-v3': [['veyra', 20], ['issara', 9], ['oruna', 11], ['keth', 8]],
  'meridian-reach-v1': [['orinth', 14], ['edrath', 22], ['tala', 7], ['koru', 5]],
  'shattered-reaches-v1': [['aurelian', 12], ['vesper', 9], ['glassmere', 7], ['cinder', 6], ['thornwake', 5], ['skyrend', 5], ['shoals', 4]]
} as const;

// Keep this lightweight transport allowlist independent of the rendering geometry.
// The engine/client parity test checks its complete canonical territory set.
const CLASSIC_EARTH_IDS = [
  'alaska', 'northwest-territory', 'greenland', 'alberta', 'ontario', 'quebec', 'western-united-states',
  'eastern-united-states', 'central-america', 'venezuela', 'peru', 'brazil', 'argentina', 'iceland',
  'scandinavia', 'great-britain', 'northern-europe', 'western-europe', 'southern-europe', 'ukraine',
  'north-africa', 'egypt', 'east-africa', 'congo', 'south-africa', 'madagascar', 'ural', 'siberia', 'yakutsk',
  'kamchatka', 'irkutsk', 'mongolia', 'japan', 'afghanistan', 'china', 'middle-east', 'india', 'siam',
  'indonesia', 'new-guinea', 'western-australia', 'eastern-australia',
] as const;

function captureIds(mapId: string): Set<string> | null {
  if (mapId === CAPTURE_EARTH_MAP_ID) return new Set(CLASSIC_EARTH_IDS);
  if (mapId === CAPTURE_SHATTERED_MAP_ID) return new Set(Array.from({ length: 59 }, (_, index) => String(index + 1)));
  if (!Object.prototype.hasOwnProperty.call(CAPTURE_REGION_IDS, mapId)) return null;
  return new Set(CAPTURE_REGION_IDS[mapId as keyof typeof CAPTURE_REGION_IDS].flatMap(([region, count]) => Array.from({ length: count }, (_, index) => `${region}-${index + 1}`)));
}

function captureCard(value: unknown, ids: Set<string>): boolean {
  return record(value) && exact(value, ['id', 'territoryId', 'symbol']) && Number.isInteger(value.id) && Number(value.id) >= 0
    && Number(value.id) < ids.size + 2 && (value.territoryId === null || (typeof value.territoryId === 'string'
    && ids.has(value.territoryId))) && ['chevron', 'diamond', 'circle', 'wild'].includes(String(value.symbol));
}

const TACTICAL_TYPES = ['fortress', 'critical-hit', 'impervious-defense', 'ambush', 'reinforce', 'forced-march'];

function tacticalCard(value: unknown, maximum = 64): boolean {
  return record(value) && exact(value, ['id', 'type']) && boundedInteger(value.id, 0, maximum)
    && value.type === TACTICAL_TYPES[Number(value.id) < 10 ? 0 : Number(value.id) < 25 ? 1 : Number(value.id) < 35 ? 2 : Number(value.id) < 45 ? 3 : Number(value.id) < 55 ? 4 : 5];
}

function tacticalIds(value: unknown): value is number[] {
  return Array.isArray(value) && value.length <= 65 && new Set(value).size === value.length
    && value.every(id => boundedInteger(id, 0, 64));
}

function captureActionHint(value: unknown, ids: Set<string>): boolean {
  if (!record(value) || typeof value.type !== 'string') return false;
  const territoryIds = (items: unknown) => Array.isArray(items) && items.length <= ids.size
    && new Set(items).size === items.length && items.every(id => typeof id === 'string' && ids.has(id));
  if (value.type === 'place-capital') return exact(value, ['type', 'territoryIds']) && territoryIds(value.territoryIds);
  if (value.type === 'forced-march') return exact(value, ['type', 'cardIds', 'sources']) && tacticalIds(value.cardIds)
    && Array.isArray(value.sources) && value.sources.length <= ids.size && value.sources.every(source => record(source)
    && exact(source, ['id', 'targets']) && typeof source.id === 'string' && ids.has(source.id)
    && territoryIds(source.targets));
  if (value.type === 'place-fortress') return exact(value, ['type', 'cardIds', 'territoryIds']) && tacticalIds(value.cardIds)
    && territoryIds(value.territoryIds);
  if (value.type === 'defend') return exact(value, ['type', 'cardIds']) && tacticalIds(value.cardIds);
  if (value.type === 'trade') return exact(value, ['type', 'required', 'cardIds']) && typeof value.required === 'boolean'
    && Array.isArray(value.cardIds) && value.cardIds.length <= ids.size + 2
    && new Set(value.cardIds).size === value.cardIds.length && value.cardIds.every(id => Number.isInteger(id)
    && Number(id) >= 0 && Number(id) < ids.size + 2);
  if (value.type === 'begin-deploy' || value.type === 'finish-deploy' || value.type === 'end-attack'
    || value.type === 'end-turn') return exact(value, ['type']);
  if (value.type === 'claim-territory'
    || value.type === 'reinforce-start') return exact(value, ['type', 'territoryIds', 'remaining'])
    && territoryIds(value.territoryIds) && boundedInteger(value.remaining, 1, 1_000_000);
  if (value.type === 'place-commander') return exact(value, ['type', 'territoryIds', 'remaining'])
    && territoryIds(value.territoryIds) && boundedInteger(value.remaining, 1, 2);
  if (value.type === 'deploy') return exact(value, ['type', 'territoryIds', 'remaining']) && territoryIds(value.territoryIds)
    && boundedInteger(value.remaining, 0, 1_000_000);
  if (value.type === 'occupy') return exact(value, ['type', 'minimum', 'maximum'])
    && boundedInteger(value.minimum, 1, 1_000_000) && boundedInteger(value.maximum, Number(value.minimum), 1_000_000);
  if (value.type === 'fortify') return exact(value, ['type', 'territoryIds']) && territoryIds(value.territoryIds);
  if (value.type !== 'attack' || !exact(value, ['type', 'sources']) || !Array.isArray(value.sources)
    || value.sources.length > ids.size) return false;
  return value.sources.every(source => record(source) && exact(source, ['id', 'targets', 'maxDice'])
    && typeof source.id === 'string' && ids.has(source.id) && territoryIds(source.targets) && Number.isInteger(source.maxDice)
    && Number(source.maxDice) >= 1 && Number(source.maxDice) <= 3);
}

export function captureProjection(state: Record<string, unknown>, actions: unknown[], viewerActor: string | null): boolean {
  const ids = typeof state.mapId === 'string' ? captureIds(state.mapId) : null;
  if (!ids) return false;
  const optionalFields = ['customRules', 'commanderPlacementRemaining', 'initialTroopsRemaining', 'tacticalHand', 'pendingBattle', 'capitals', 'tacticalDeckVersion', 'forcedMarchUsedThisTurn'].filter(key => key in state);
  const tactical = record(state.customRules) && state.customRules.tacticalDeck === true;
  const capitals = record(state.customRules) && state.customRules.capitalCities === true;
  const deckSize = state.tacticalDeckVersion === 2 ? 65 : 55;
  if (state.tacticalDeckVersion !== undefined && (!tactical || state.tacticalDeckVersion !== 2)) return false;
  if (state.forcedMarchUsedThisTurn !== undefined && (!tactical || state.tacticalDeckVersion !== 2
    || typeof state.forcedMarchUsedThisTurn !== 'boolean')) return false;
  if (state.phase === 'capital-setup' && !capitals) return false;
  const commanders = record(state.customRules) && state.customRules.commanders === true;
  const classic = record(state.customRules) && state.customRules.classicSetup === true,
    initialPhase = ['setup-claim', 'setup-reinforce'].includes(String(state.phase));
  if (initialPhase && (!classic || !record(state.initialTroopsRemaining))) return false;
  if (state.initialTroopsRemaining !== undefined && !initialPhase) return false;
  if (state.customRules !== undefined && (!record(state.customRules)
    || !exact(state.customRules, ['commanders', ...('classicSetup' in state.customRules ? ['classicSetup'] : []), ...('tacticalDeck' in state.customRules ? ['tacticalDeck'] : []), ...('capitalCities' in state.customRules ? ['capitalCities'] : [])])
    || typeof state.customRules.commanders !== 'boolean' || ('classicSetup' in state.customRules
    && typeof state.customRules.classicSetup !== 'boolean') || ('tacticalDeck' in state.customRules
    && typeof state.customRules.tacticalDeck !== 'boolean') || ('capitalCities' in state.customRules
    && typeof state.customRules.capitalCities !== 'boolean'))) return false;
  if (state.commanderPlacementRemaining !== undefined && (!commanders
    || !boundedInteger(state.commanderPlacementRemaining, 1, 2)
    || !['commander-setup', 'commander-replace'].includes(String(state.phase)))) return false;
  if (['commander-setup', 'commander-replace'].includes(String(state.phase)) && (!commanders
    || state.commanderPlacementRemaining === undefined)) return false;
  if (!exact(state, [...optionalFields, 'mapId', 'turnActorId', 'phase', 'reinforcements', 'pendingOccupation', 'territories', 'players', 'hand', 'tradeCount', 'turnNumber', 'winner', 'conqueredThisTurn', 'cardBonusAvailable'])
    || !(state.turnActorId === null || (typeof state.turnActorId === 'string' && ACTOR.test(state.turnActorId)))
    || !['trade', 'deploy', 'attack', 'occupy', 'fortify', 'completed', 'commander-setup', 'commander-replace', 'setup-claim', 'setup-reinforce', 'defend', 'capital-setup'].includes(String(state.phase))
    || !boundedInteger(state.reinforcements, 0, 1_000_000) || !boundedInteger(state.tradeCount, 0, 1_000_000)
    || !boundedInteger(state.turnNumber, 1, Number.MAX_SAFE_INTEGER) || typeof state.conqueredThisTurn !== 'boolean'
    || typeof state.cardBonusAvailable !== 'boolean' || !(state.winner === null || (typeof state.winner === 'string'
    && ACTOR.test(state.winner))) || !record(state.territories) || Object.keys(state.territories).length !== ids.size
    || !Array.isArray(state.players) || state.players.length < 2 || state.players.length > 8 || !Array.isArray(state.hand)
    || state.hand.length > ids.size + 2) return false;
  if (new Set(Object.keys(state.territories)).size !== ids.size || Object.keys(state.territories).some(id => !ids.has(id)))
    return false;
  if (!(state.pendingOccupation === null || (record(state.pendingOccupation)
    && exact(state.pendingOccupation, ['from', 'to', 'minimum', 'maximum']) && typeof state.pendingOccupation.from === 'string'
    && ids.has(state.pendingOccupation.from) && typeof state.pendingOccupation.to === 'string'
    && ids.has(state.pendingOccupation.to) && boundedInteger(state.pendingOccupation.minimum, 1, 1_000_000)
    && boundedInteger(state.pendingOccupation.maximum, Number(state.pendingOccupation.minimum), 1_000_000)))) return false;

  const actors = new Set<string>();
  const stats = new Map<string, {
      territoryCount: number;
      troopCount: number;
      cardCount: number;
    }>();
  for (const player of state.players) {
    if (!record(player)
      || !exact(player, ['actorId', 'eliminated', 'territoryCount', 'troopCount', 'cardCount', ...('tacticalCardCount' in player ? ['tacticalCardCount'] : [])])
      || (tactical ? !boundedInteger(player.tacticalCardCount, 0, deckSize) : player.tacticalCardCount !== undefined)
      || typeof player.actorId !== 'string' || !ACTOR.test(player.actorId) || actors.has(player.actorId)
      || typeof player.eliminated !== 'boolean' || !boundedInteger(player.territoryCount, 0, ids.size)
      || !boundedInteger(player.troopCount, 0, ids.size * 1_000_000) || !boundedInteger(player.cardCount, 0, ids.size + 2))
      return false;
    actors.add(player.actorId);
    stats.set(player.actorId, {
      territoryCount: Number(player.territoryCount),
      troopCount: Number(player.troopCount),
      cardCount: Number(player.cardCount)
    });
  }
  if (state.initialTroopsRemaining !== undefined && (!record(state.initialTroopsRemaining)
    || Object.keys(state.initialTroopsRemaining).length !== actors.size
    || Object.entries(state.initialTroopsRemaining).some(([actor, n]) => !actors.has(actor)
    || !boundedInteger(n, 0, 1_000_000)))) return false;
  if (capitals) {
    if (!record(state.capitals) || Object.entries(state.capitals).some(([actor, id]) => !actors.has(actor)
      || typeof id !== 'string' || !ids.has(id))
      || new Set(Object.values(state.capitals)).size !== Object.keys(state.capitals).length) return false;
  } else if (state.capitals !== undefined) return false;

  const observed = new Map([...actors].map(actor => [actor, {
    territoryCount: 0,
    troopCount: 0
  }]));
  const commanderCounts = new Map<string, number>();
  for (const [id, territory] of Object.entries(state.territories)) {
    const pendingDestination = state.phase === 'occupy' && record(state.pendingOccupation)
      && state.pendingOccupation.to === id;
    const unclaimed = record(territory) && territory.owner === 'unclaimed' && state.phase === 'setup-claim' && classic;
    if (!ids.has(id) || !record(territory)
      || !exact(territory, ['owner', 'troops', ...('commander' in territory ? ['commander'] : []), ...('fortress' in territory ? ['fortress'] : [])])
      || (territory.fortress !== undefined && (!tactical || !boundedInteger(territory.fortress, 0, 9)
      || (territory.owner === 'unclaimed' || territory.owner === 'neutral-buffer'))) || (territory.commander !== undefined
      && (territory.commander !== true || !commanders || (territory.owner === 'neutral-buffer'
      || territory.owner === 'unclaimed'))) || typeof territory.owner !== 'string' || (!actors.has(territory.owner)
      && territory.owner !== 'neutral-buffer' && !unclaimed) || !boundedInteger(territory.troops, pendingDestination
      || unclaimed ? 0 : 1, 1_000_000) || (Number(territory.troops) === 0 && !pendingDestination && !unclaimed) || (unclaimed
      && territory.troops !== 0)) return false;
    if (territory.commander === true) {
      const count = (commanderCounts.get(territory.owner) ?? 0) + 1;
      if (count > 2 || Number(territory.troops) === 0) return false;
      commanderCounts.set(territory.owner, count);
    }
    const current = observed.get(territory.owner);
    if (current) {
      current.territoryCount += 1;
      current.troopCount += Number(territory.troops);
    }
  }
  for (const actor of actors) {
    const publicStats = stats.get(actor)!,
      actual = observed.get(actor)!;
    if (publicStats.territoryCount !== actual.territoryCount || publicStats.troopCount !== actual.troopCount) return false;
  }
  if ((state.turnActorId !== null && !actors.has(String(state.turnActorId))) || (state.winner !== null
    && !actors.has(String(state.winner)))) return false;

  if (!state.hand.every(card => captureCard(card, ids)) || new Set((state.hand as Array<{ id: number }>).map(card => card.id)).size !== state.hand.length) return false;
  if (viewerActor === null && state.hand.length !== 0) return false;
  if (viewerActor !== null && stats.get(viewerActor)?.cardCount !== state.hand.length) return false;
  if (tactical) {
    if (!Array.isArray(state.tacticalHand) || state.tacticalHand.length > deckSize
      || !state.tacticalHand.every(card => tacticalCard(card, deckSize - 1))
      || new Set(state.tacticalHand.map(card => (card as { id: number }).id)).size !== state.tacticalHand.length) return false;
    if (viewerActor === null && state.tacticalHand.length !== 0) return false;
    if (viewerActor !== null
      && (state.players as Array<Record<string, unknown>>).find(p => p.actorId === viewerActor)?.tacticalCardCount !== state.tacticalHand.length)
      return false;
    const fortresses = Object.values(state.territories).filter(t => record(t)
      && t.fortress !== undefined).map(t => (t as Record<string, unknown>).fortress);
    if (new Set(fortresses).size !== fortresses.length || state.tacticalHand.some(card => fortresses.includes((card as { id: number }).id))) return false;
  } else if (state.tacticalHand !== undefined || state.pendingBattle !== undefined || state.phase === 'defend') return false;

  if (state.phase === 'defend') {
    const b = state.pendingBattle;
    if (!tactical || !record(b) || !exact(b, ['attackerId', 'defenderId', 'from', 'to', 'dice', 'attackerCardTypes'])
      || typeof b.attackerId !== 'string' || typeof b.defenderId !== 'string' || !actors.has(b.attackerId)
      || !actors.has(b.defenderId) || b.attackerId === b.defenderId || state.turnActorId !== b.defenderId
      || typeof b.from !== 'string' || typeof b.to !== 'string' || !ids.has(b.from) || !ids.has(b.to) || b.from === b.to
      || !boundedInteger(b.dice, 1, 3) || !Array.isArray(b.attackerCardTypes)
      || b.attackerCardTypes.some(t => !['critical-hit', 'ambush'].includes(String(t)))
      || new Set(b.attackerCardTypes).size !== b.attackerCardTypes.length) return false;
    const from = state.territories[b.from],
      to = state.territories[b.to];
    if (!record(from) || !record(to) || from.owner !== b.attackerId || to.owner !== b.defenderId
      || Number(from.troops) <= Number(b.dice)) return false;
  } else if (state.pendingBattle !== undefined) return false;
  return actions.every(action => captureActionHint(action, ids) && isJson(action));
}

export function validateCaptureHistory(history: unknown, currentRevision: number): void {
  if (!record(history) || !exact(history, ['events', 'truncated']) || typeof history.truncated !== 'boolean'
    || !Array.isArray(history.events) || history.events.length > 512) throw new ClientError('invalid-match-response');
  let previousRevision = -1,
    previousOrdinal = -1;
  for (const item of history.events) {
    if (!record(item) || !exact(item, ['revision', 'ordinal', 'event']) || !revision(item.revision)
      || Number(item.revision) > currentRevision || !Number.isSafeInteger(item.ordinal) || Number(item.ordinal) < 0
      || !record(item.event) || !isJson(item.event)
      || !['turn.started', 'troops.deployed', 'battle.rolled', 'territory.occupied', 'fortified', 'troops.marched'].includes(String(item.event.type))
      || Number(item.revision) < previousRevision || Number(item.revision) === previousRevision
      && Number(item.ordinal) <= previousOrdinal) throw new ClientError('invalid-match-response');
    const fields = item.event.type === 'turn.started' ? ['type', 'actorId', 'turnNumber', 'reinforcements']
      : item.event.type === 'troops.deployed' ? ['type', 'actorId', 'territoryId', 'troops']
      : item.event.type === 'battle.rolled' ? ['type', 'actorId', 'from', 'to', 'attackerDice', 'defenderDice', 'attackerLosses', 'defenderLosses']
      : ['type', 'actorId', 'from', 'to', 'troops'];
    if (item.event.type === 'battle.rolled') {
      for (const key of ['attackerCommander', 'defenderCommander', 'defenderFortress']) if (key in item.event) {
        if (typeof item.event[key] !== 'boolean') throw new ClientError('invalid-match-response');
        fields.push(key);
      }
    }
    if ((item.event.type === 'fortified' || item.event.type === 'troops.marched') && 'commanderMoved' in item.event) {
      if (typeof item.event.commanderMoved !== 'boolean') throw new ClientError('invalid-match-response');
      fields.push('commanderMoved');
    }
    if (!exact(item.event, fields)) throw new ClientError('invalid-match-response');
    previousRevision = Number(item.revision);
    previousOrdinal = Number(item.ordinal);
  }
}
