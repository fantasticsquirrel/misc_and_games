import {
  accepted,
  rejected,
  type ApplyActionContext,
  type ApplyActionResult,
  type CreateGameContext,
  type GameOutcome,
  type StateValidation,
} from '@little-game-hub/game-core';
import {
  cellKey,
  cellsForPlacement,
  cloneRules,
  hasExactKeys,
  isBattleshipActorId,
  isPlainObject,
  isSafeInteger,
  normalizeBattleshipSettings,
  rulesForPreset,
  validateBattleshipRules,
  validateFleetPlacements,
} from './rules.js';
import type {
  BattleshipAction,
  BattleshipActionHint,
  BattleshipEvent,
  BattleshipOutcome,
  BattleshipPlacement,
  BattleshipPlayerState,
  BattleshipRules,
  BattleshipSettings,
  BattleshipShotRecord,
  BattleshipState,
} from './types.js';

export type BattleshipRejectionCode =
  | 'game-over'
  | 'invalid-action'
  | 'not-eligible'
  | 'wrong-phase'
  | 'fleet-already-ready'
  | 'invalid-fleet'
  | 'target-already-fired';

function clonePlacement(placement: BattleshipPlacement): BattleshipPlacement {
  return { ...placement };
}

function cloneShot(shot: BattleshipShotRecord): BattleshipShotRecord {
  return { ...shot };
}

function cloneOutcome(outcome: BattleshipOutcome): BattleshipOutcome {
  return outcome.status === 'ongoing' ? { status: 'ongoing' } : { ...outcome };
}

function occupiedFleetCells(fleet: readonly BattleshipPlacement[], rules: BattleshipRules): Set<string> {
  const occupied = new Set<string>();
  for (const placement of fleet) {
    const rule = rules.ships.find(ship => ship.id === placement.id)!;
    for (const cell of cellsForPlacement(placement, rule)) occupied.add(cellKey(cell));
  }
  return occupied;
}

function shipAt(
  fleet: readonly BattleshipPlacement[],
  rules: BattleshipRules,
  row: number,
  col: number,
): { readonly placement: BattleshipPlacement; readonly cells: readonly { row: number; col: number }[] } | null {
  for (const placement of fleet) {
    const rule = rules.ships.find(ship => ship.id === placement.id)!;
    const cells = cellsForPlacement(placement, rule);
    if (cells.some(cell => cell.row === row && cell.col === col)) return { placement, cells };
  }
  return null;
}

export function expectedBattleshipShot(
  targetFleet: readonly BattleshipPlacement[],
  rules: BattleshipRules,
  priorShots: readonly BattleshipShotRecord[],
  row: number,
  col: number,
): BattleshipShotRecord {
  const target = shipAt(targetFleet, rules, row, col);
  if (!target) return { row, col, result: 'miss', sunkShipId: null };
  const hitCells = new Set(priorShots.filter(shot => shot.result !== 'miss').map(cellKey));
  hitCells.add(cellKey({ row, col }));
  const sunk = target.cells.every(cell => hitCells.has(cellKey(cell)));
  return { row, col, result: sunk ? 'sunk' : 'hit', sunkShipId: sunk ? target.placement.id : null };
}

function validShotRecord(candidate: unknown, rules: BattleshipRules): candidate is BattleshipShotRecord {
  return isPlainObject(candidate)
    && hasExactKeys(candidate, ['row', 'col', 'result', 'sunkShipId'])
    && isSafeInteger(candidate.row, 0, rules.boardSize - 1)
    && isSafeInteger(candidate.col, 0, rules.boardSize - 1)
    && (candidate.result === 'miss' || candidate.result === 'hit' || candidate.result === 'sunk')
    && (candidate.sunkShipId === null || typeof candidate.sunkShipId === 'string');
}

function validatePlayer(candidate: unknown, rules: BattleshipRules): BattleshipPlayerState | null {
  if (!isPlainObject(candidate) || !hasExactKeys(candidate, ['actorId', 'fleet', 'shots'])
    || !isBattleshipActorId(candidate.actorId) || !Array.isArray(candidate.shots)
    || candidate.shots.length > rules.boardSize * rules.boardSize) return null;
  const fleet = candidate.fleet === null ? null : validateFleetPlacements(candidate.fleet, rules);
  if (candidate.fleet !== null && !fleet) return null;
  const shots: BattleshipShotRecord[] = [];
  const targets = new Set<string>();
  for (const value of candidate.shots) {
    if (!validShotRecord(value, rules)) return null;
    const key = cellKey(value);
    if (targets.has(key)) return null;
    targets.add(key);
    shots.push(cloneShot(value));
  }
  return {
    actorId: candidate.actorId,
    fleet: fleet?.map(clonePlacement) ?? null,
    shots,
  };
}

function validateOutcome(candidate: unknown, players: readonly BattleshipPlayerState[]): BattleshipOutcome | null {
  if (!isPlainObject(candidate) || typeof candidate.status !== 'string') return null;
  if (candidate.status === 'ongoing') return hasExactKeys(candidate, ['status']) ? { status: 'ongoing' } : null;
  if (!hasExactKeys(candidate, ['status', 'reason', 'winnerId', 'loserId'])
    || candidate.status !== 'completed'
    || (candidate.reason !== 'fleet-destroyed' && candidate.reason !== 'resignation')
    || typeof candidate.winnerId !== 'string' || typeof candidate.loserId !== 'string'
    || candidate.winnerId === candidate.loserId
    || !players.some(player => player.actorId === candidate.winnerId)
    || !players.some(player => player.actorId === candidate.loserId)) return null;
  return {
    status: 'completed',
    reason: candidate.reason,
    winnerId: candidate.winnerId,
    loserId: candidate.loserId,
  };
}

function progression(
  players: readonly BattleshipPlayerState[],
  starterIndex: 0 | 1,
): { readonly valid: boolean; readonly nextIndex: 0 | 1; readonly lastIndex: 0 | 1 | null } {
  const otherIndex = starterIndex === 0 ? 1 : 0;
  const starterShots = players[starterIndex]!.shots.length;
  const otherShots = players[otherIndex]!.shots.length;
  if (starterShots === otherShots) {
    return { valid: true, nextIndex: starterIndex, lastIndex: starterShots === 0 ? null : otherIndex };
  }
  if (starterShots === otherShots + 1) {
    return { valid: true, nextIndex: otherIndex, lastIndex: starterIndex };
  }
  return { valid: false, nextIndex: starterIndex, lastIndex: null };
}

function allFleetCellsHit(
  fleet: readonly BattleshipPlacement[],
  rules: BattleshipRules,
  incomingShots: readonly BattleshipShotRecord[],
): boolean {
  const hits = new Set(incomingShots.filter(shot => shot.result !== 'miss').map(cellKey));
  return [...occupiedFleetCells(fleet, rules)].every(key => hits.has(key));
}

function shotHistoriesAreCanonical(players: readonly BattleshipPlayerState[], rules: BattleshipRules): boolean {
  for (let shooterIndex = 0; shooterIndex < 2; shooterIndex += 1) {
    const shooter = players[shooterIndex]!;
    const target = players[shooterIndex === 0 ? 1 : 0]!;
    if (shooter.shots.length > 0 && !target.fleet) return false;
    if (!target.fleet) continue;
    const prior: BattleshipShotRecord[] = [];
    for (const shot of shooter.shots) {
      const expected = expectedBattleshipShot(target.fleet, rules, prior, shot.row, shot.col);
      if (shot.result !== expected.result || shot.sunkShipId !== expected.sunkShipId) return false;
      prior.push(shot);
    }
  }
  return true;
}

function replayTerminal(
  players: readonly BattleshipPlayerState[],
  rules: BattleshipRules,
  starterIndex: 0 | 1,
): { readonly actionNumber: number; readonly winnerIndex: 0 | 1 } | null {
  if (players.some(player => player.fleet === null)) return null;
  const totalShots = players[0]!.shots.length + players[1]!.shots.length;
  const consumed = [0, 0];
  const hits = [new Set<string>(), new Set<string>()];
  for (let turn = 0; turn < totalShots; turn += 1) {
    const shooterIndex = (starterIndex + turn) % 2 as 0 | 1;
    const shotIndex = consumed[shooterIndex]!;
    consumed[shooterIndex] = shotIndex + 1;
    const shot = players[shooterIndex]!.shots[shotIndex]!;
    if (shot.result !== 'miss') hits[shooterIndex]!.add(cellKey(shot));
    const targetIndex = shooterIndex === 0 ? 1 : 0;
    const targetCells = occupiedFleetCells(players[targetIndex]!.fleet!, rules);
    if ([...targetCells].every(key => hits[shooterIndex]!.has(key))) {
      return { actionNumber: turn + 1, winnerIndex: shooterIndex };
    }
  }
  return null;
}

export function validateBattleshipState(candidate: unknown): StateValidation<BattleshipState> {
  const invalid = (code: string): StateValidation<BattleshipState> => ({ valid: false, issues: [{ code }] });
  if (!isPlainObject(candidate)
    || !hasExactKeys(candidate, ['rules', 'players', 'policySeeds', 'phase', 'starterIndex', 'turnIndex', 'turnNumber', 'outcome'])) {
    return invalid('invalid-battleship-state-shape');
  }
  const rules = validateBattleshipRules(candidate.rules);
  if (!rules || !Array.isArray(candidate.players) || candidate.players.length !== 2) return invalid('invalid-battleship-rules-or-seats');
  const players = candidate.players.map(player => validatePlayer(player, rules));
  if (players.some(player => player === null)) return invalid('invalid-battleship-player');
  const ownedPlayers = players as BattleshipPlayerState[];
  if (ownedPlayers[0]!.actorId === ownedPlayers[1]!.actorId) return invalid('duplicate-battleship-actor');
  if (!Array.isArray(candidate.policySeeds) || candidate.policySeeds.length !== 2
    || !candidate.policySeeds.every(seed => isSafeInteger(seed, 0, 0xffff_ffff))) return invalid('invalid-battleship-policy-seeds');
  if (candidate.phase !== 'setup' && candidate.phase !== 'combat' && candidate.phase !== 'completed') return invalid('invalid-battleship-phase');
  if ((candidate.starterIndex !== 0 && candidate.starterIndex !== 1)
    || (candidate.turnIndex !== 0 && candidate.turnIndex !== 1)) return invalid('invalid-battleship-turn-index');
  const totalShots = ownedPlayers[0]!.shots.length + ownedPlayers[1]!.shots.length;
  if (!isSafeInteger(candidate.turnNumber, 0, rules.boardSize * rules.boardSize * 2)
    || candidate.turnNumber !== totalShots) return invalid('invalid-battleship-turn-number');
  const outcome = validateOutcome(candidate.outcome, ownedPlayers);
  if (!outcome) return invalid('invalid-battleship-outcome');
  if (!shotHistoriesAreCanonical(ownedPlayers, rules)) return invalid('invalid-battleship-shot-history');
  const order = progression(ownedPlayers, candidate.starterIndex);
  if (!order.valid) return invalid('invalid-battleship-turn-order');
  if (totalShots > 0 && ownedPlayers.some(player => player.fleet === null)) return invalid('shots-before-battleship-combat');
  const terminal = replayTerminal(ownedPlayers, rules, candidate.starterIndex);

  if (candidate.phase === 'setup') {
    if (outcome.status !== 'ongoing' || totalShots !== 0 || ownedPlayers.every(player => player.fleet !== null)
      || candidate.turnIndex !== candidate.starterIndex) return invalid('incoherent-battleship-setup');
  } else if (candidate.phase === 'combat') {
    if (outcome.status !== 'ongoing' || ownedPlayers.some(player => player.fleet === null)
      || candidate.turnIndex !== order.nextIndex
      || terminal !== null) {
      return invalid('incoherent-battleship-combat');
    }
  } else {
    if (outcome.status !== 'completed') return invalid('incoherent-battleship-completion');
    if (outcome.reason === 'resignation') {
      if (candidate.turnIndex !== order.nextIndex || terminal !== null) return invalid('incoherent-battleship-resignation');
    } else {
      if (ownedPlayers.some(player => player.fleet === null) || order.lastIndex === null
        || candidate.turnIndex !== order.lastIndex
        || ownedPlayers[order.lastIndex]!.actorId !== outcome.winnerId
        || terminal?.actionNumber !== totalShots || terminal.winnerIndex !== order.lastIndex) return invalid('incoherent-battleship-victory');
      const loserIndex = order.lastIndex === 0 ? 1 : 0;
      if (ownedPlayers[loserIndex]!.actorId !== outcome.loserId
        || !allFleetCellsHit(ownedPlayers[loserIndex]!.fleet!, rules, ownedPlayers[order.lastIndex]!.shots)
        || allFleetCellsHit(ownedPlayers[order.lastIndex]!.fleet!, rules, ownedPlayers[loserIndex]!.shots)) {
        return invalid('incoherent-battleship-destruction');
      }
    }
  }

  return {
    valid: true,
    state: {
      rules,
      players: ownedPlayers.map(player => ({
        actorId: player.actorId,
        fleet: player.fleet?.map(clonePlacement) ?? null,
        shots: player.shots.map(cloneShot),
      })),
      policySeeds: [candidate.policySeeds[0] as number, candidate.policySeeds[1] as number],
      phase: candidate.phase,
      starterIndex: candidate.starterIndex,
      turnIndex: candidate.turnIndex,
      turnNumber: candidate.turnNumber,
      outcome: cloneOutcome(outcome),
    },
  };
}

export function createBattleshipGame(
  settingsCandidate: BattleshipSettings,
  seats: readonly string[],
  context: CreateGameContext,
): BattleshipState {
  const settings = normalizeBattleshipSettings(settingsCandidate);
  if (!settings || seats.length !== 2 || !isBattleshipActorId(seats[0]) || !isBattleshipActorId(seats[1])
    || seats[0] === seats[1]) throw new Error('Invalid Battleship setup');
  const starter = context.random.integer(2);
  if (starter !== 0 && starter !== 1) throw new Error('Invalid trusted Battleship random result');
  const policySeeds = [context.random.integer(0x1_0000_0000), context.random.integer(0x1_0000_0000)] as const;
  if (!policySeeds.every(seed => isSafeInteger(seed, 0, 0xffff_ffff))) throw new Error('Invalid trusted Battleship policy entropy');
  return {
    rules: rulesForPreset(settings.preset),
    players: seats.map(actorId => ({ actorId, fleet: null, shots: [] })),
    policySeeds,
    phase: 'setup',
    starterIndex: starter,
    turnIndex: starter,
    turnNumber: 0,
    outcome: { status: 'ongoing' },
  };
}

export function currentBattleshipActor(state: BattleshipState): string | null {
  return state.phase === 'combat' ? state.players[state.turnIndex]!.actorId : null;
}

export function availableBattleshipActions(state: BattleshipState, actorId: string): readonly BattleshipActionHint[] {
  const playerIndex = state.players.findIndex(player => player.actorId === actorId);
  if (playerIndex < 0 || state.phase === 'completed') return [];
  const player = state.players[playerIndex]!;
  if (state.phase === 'setup') {
    if (player.fleet) return [];
    return [{
      type: 'place_fleet',
      boardSize: state.rules.boardSize,
      ships: state.rules.ships.map(ship => ({ ...ship })),
      orientations: ['horizontal', 'vertical'],
    }];
  }
  if (playerIndex !== state.turnIndex) return [];
  const fired = new Set(player.shots.map(cellKey));
  const targetable = Array.from({ length: state.rules.boardSize ** 2 }, (_, index) => index)
    .filter(index => !fired.has(`${Math.floor(index / state.rules.boardSize)}:${index % state.rules.boardSize}`));
  return [{ type: 'fire', boardSize: state.rules.boardSize, targetable }];
}

function strictAction(action: unknown): BattleshipAction | null {
  if (!isPlainObject(action) || typeof action.type !== 'string') return null;
  if (action.type === 'place_fleet') {
    return hasExactKeys(action, ['type', 'ships']) && Array.isArray(action.ships)
      ? { type: 'place_fleet', ships: action.ships as readonly BattleshipPlacement[] }
      : null;
  }
  if (action.type === 'fire') {
    return hasExactKeys(action, ['type', 'row', 'col'])
      && Number.isSafeInteger(action.row) && Number.isSafeInteger(action.col)
      ? { type: 'fire', row: Number(action.row), col: Number(action.col) }
      : null;
  }
  return null;
}

export function applyBattleshipAction(
  state: BattleshipState,
  actorId: string,
  actionCandidate: BattleshipAction,
  _context: ApplyActionContext,
): ApplyActionResult<BattleshipState, BattleshipEvent, never, BattleshipRejectionCode> {
  if (state.phase === 'completed') return rejected('game-over');
  const action = strictAction(actionCandidate);
  if (!action) return rejected('invalid-action');
  const actorIndex = state.players.findIndex(player => player.actorId === actorId);
  if (actorIndex < 0) return rejected('not-eligible');

  if (action.type === 'place_fleet') {
    if (state.phase !== 'setup') return rejected('wrong-phase');
    if (state.players[actorIndex]!.fleet) return rejected('fleet-already-ready');
    const fleet = validateFleetPlacements(action.ships, state.rules);
    if (!fleet) return rejected('invalid-fleet');
    const players = state.players.map((player, index) => index === actorIndex
      ? { ...player, fleet: fleet.map(clonePlacement) }
      : { ...player, fleet: player.fleet?.map(clonePlacement) ?? null, shots: player.shots.map(cloneShot) });
    return accepted({
      ...state,
      players,
      phase: players.every(player => player.fleet !== null) ? 'combat' : 'setup',
    }, [{ type: 'fleet_ready', actorId }]);
  }

  if (state.phase !== 'combat') return rejected('wrong-phase');
  if (actorIndex !== state.turnIndex) return rejected('not-eligible');
  if (!isSafeInteger(action.row, 0, state.rules.boardSize - 1)
    || !isSafeInteger(action.col, 0, state.rules.boardSize - 1)) return rejected('invalid-action');
  const shooter = state.players[actorIndex]!;
  if (shooter.shots.some(shot => shot.row === action.row && shot.col === action.col)) return rejected('target-already-fired');
  const targetIndex = actorIndex === 0 ? 1 : 0;
  const target = state.players[targetIndex]!;
  const shot = expectedBattleshipShot(target.fleet!, state.rules, shooter.shots, action.row, action.col);
  const targetShip = shot.sunkShipId === null ? null : target.fleet!.find(ship => ship.id === shot.sunkShipId)!;
  const targetRule = targetShip ? state.rules.ships.find(ship => ship.id === targetShip.id)! : null;
  const sunkShip = targetShip && targetRule ? {
    id: targetShip.id,
    cells: cellsForPlacement(targetShip, targetRule).map(cell => ({ ...cell })),
  } : null;
  const shots = [...shooter.shots.map(cloneShot), shot];
  const players = state.players.map((player, index) => index === actorIndex
    ? { ...player, fleet: player.fleet!.map(clonePlacement), shots }
    : { ...player, fleet: player.fleet!.map(clonePlacement), shots: player.shots.map(cloneShot) });
  const destroyed = allFleetCellsHit(target.fleet!, state.rules, shots);
  const events: BattleshipEvent[] = [{
    type: 'shot_resolved',
    actorId,
    targetActorId: target.actorId,
    row: action.row,
    col: action.col,
    result: shot.result,
    sunkShip,
  }];
  if (destroyed) {
    events.push({ type: 'game_completed', reason: 'fleet-destroyed', winnerId: actorId, loserId: target.actorId });
    return accepted({
      ...state,
      players,
      phase: 'completed',
      turnIndex: actorIndex as 0 | 1,
      turnNumber: state.turnNumber + 1,
      outcome: { status: 'completed', reason: 'fleet-destroyed', winnerId: actorId, loserId: target.actorId },
    }, events);
  }
  return accepted({
    ...state,
    players,
    turnIndex: targetIndex,
    turnNumber: state.turnNumber + 1,
  }, events);
}

export function resignBattleshipPlayer(
  state: BattleshipState,
  actorId: string,
  _context: ApplyActionContext,
): ApplyActionResult<BattleshipState, BattleshipEvent, never, 'game-over' | 'not-eligible'> {
  if (state.phase === 'completed') return rejected('game-over');
  const loserIndex = state.players.findIndex(player => player.actorId === actorId);
  if (loserIndex < 0) return rejected('not-eligible');
  const winner = state.players[loserIndex === 0 ? 1 : 0]!;
  const event: BattleshipEvent = {
    type: 'game_completed', reason: 'resignation', winnerId: winner.actorId, loserId: actorId,
  };
  return accepted({
    ...state,
    phase: 'completed',
    outcome: { status: 'completed', reason: 'resignation', winnerId: winner.actorId, loserId: actorId },
  }, [event]);
}

export function battleshipOutcome(state: BattleshipState): GameOutcome<string> {
  if (state.outcome.status === 'ongoing') return { status: 'ongoing', eliminatedActors: [] };
  return {
    status: 'completed',
    result: 'win',
    winners: [state.outcome.winnerId],
    losers: [state.outcome.loserId],
    eliminatedActors: [],
  };
}

export function cloneBattleshipState(state: BattleshipState): BattleshipState {
  return {
    rules: cloneRules(state.rules),
    players: state.players.map(player => ({
      actorId: player.actorId,
      fleet: player.fleet?.map(clonePlacement) ?? null,
      shots: player.shots.map(cloneShot),
    })),
    policySeeds: [state.policySeeds[0], state.policySeeds[1]],
    phase: state.phase,
    starterIndex: state.starterIndex,
    turnIndex: state.turnIndex,
    turnNumber: state.turnNumber,
    outcome: cloneOutcome(state.outcome),
  };
}
