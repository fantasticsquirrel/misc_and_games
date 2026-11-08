import type { GameViewer, JsonValue, StateValidation } from '@little-game-hub/game-core';
import { expectedBattleshipShot } from './engine.js';
import { cellKey, cellsForPlacement, cloneRules, hasExactKeys, isBattleshipActorId, isPlainObject, isSafeInteger, rulesForPreset, validateBattleshipRules, validateFleetPlacements } from './rules.js';
import type {
  BattleshipEvent,
  BattleshipOutcome,
  BattleshipPolicyView,
  BattleshipProjectedPlayer,
  BattleshipProjectedShot,
  BattleshipProjection,
  BattleshipRules,
  BattleshipShotRecord,
  BattleshipState,
  BattleshipSunkShip,
} from './types.js';

function cloneOutcome(outcome: BattleshipOutcome): BattleshipOutcome {
  return outcome.status === 'ongoing' ? { status: 'ongoing' } : { ...outcome };
}

function publicShot(
  shot: BattleshipShotRecord,
  targetFleet: NonNullable<BattleshipState['players'][number]['fleet']>,
  rules: BattleshipRules,
): BattleshipProjectedShot {
  if (!shot.sunkShipId) return { row: shot.row, col: shot.col, result: shot.result, sunkShip: null };
  const placement = targetFleet.find(ship => ship.id === shot.sunkShipId)!;
  const rule = rules.ships.find(ship => ship.id === shot.sunkShipId)!;
  return {
    row: shot.row,
    col: shot.col,
    result: shot.result,
    sunkShip: { id: placement.id, cells: cellsForPlacement(placement, rule).map(cell => ({ ...cell })) },
  };
}

export function projectBattleshipState(state: BattleshipState, viewer: GameViewer<string>): BattleshipProjection {
  const viewerIndex = viewer.kind === 'actor'
    ? state.players.findIndex(player => player.actorId === viewer.actorId)
    : -1;
  const viewerActorId = viewerIndex < 0 ? null : state.players[viewerIndex]!.actorId;
  const setupComplete = state.players.every(player => player.fleet !== null);
  const players: BattleshipProjectedPlayer[] = state.players.map((player, shooterIndex) => {
    const target = state.players[shooterIndex === 0 ? 1 : 0]!;
    return {
      actorId: player.actorId,
      ready: player.fleet !== null,
      shots: player.shots.map(shot => publicShot(shot, target.fleet!, state.rules)),
    };
  });
  return {
    rules: cloneRules(state.rules),
    phase: state.phase,
    players,
    starterActorId: setupComplete ? state.players[state.starterIndex]!.actorId : null,
    turnActorId: state.phase === 'combat' ? state.players[state.turnIndex]!.actorId : null,
    turnNumber: state.turnNumber,
    viewerActorId,
    ownFleet: viewerIndex < 0 ? null : state.players[viewerIndex]!.fleet?.map(ship => ({ ...ship })) ?? null,
    outcome: cloneOutcome(state.outcome),
  };
}

/** Rebuilds a whitelisted public event so appended canonical fields cannot leak. */
export function projectBattleshipEvent(event: unknown, _viewer: GameViewer<string>): JsonValue | null {
  if (!isPlainObject(event) || typeof event.type !== 'string') return null;
  if (event.type === 'fleet_ready') {
    return hasExactKeys(event, ['type', 'actorId']) && isBattleshipActorId(event.actorId)
      ? { type: 'fleet_ready', actorId: event.actorId }
      : null;
  }
  if (event.type === 'game_completed') {
    if (!hasExactKeys(event, ['type', 'reason', 'winnerId', 'loserId'])
      || (event.reason !== 'fleet-destroyed' && event.reason !== 'resignation')
      || !isBattleshipActorId(event.winnerId) || !isBattleshipActorId(event.loserId)
      || event.winnerId === event.loserId) return null;
    return {
      type: 'game_completed', reason: event.reason, winnerId: event.winnerId, loserId: event.loserId,
    };
  }
  if (event.type === 'shot_resolved') {
    if (!hasExactKeys(event, ['type', 'actorId', 'targetActorId', 'row', 'col', 'result', 'sunkShip'])
      || !isBattleshipActorId(event.actorId) || !isBattleshipActorId(event.targetActorId)
      || event.actorId === event.targetActorId
      || !isSafeInteger(event.row, 0, 9) || !isSafeInteger(event.col, 0, 9)
      || (event.result !== 'miss' && event.result !== 'hit' && event.result !== 'sunk')) return null;
    const sunkShip = event.sunkShip === null ? null : validateSunkShip(event.sunkShip, rulesForPreset('classic'));
    if ((event.result === 'sunk') !== (sunkShip !== null)
      || (sunkShip && !sunkShip.cells.some(cell => cell.row === event.row && cell.col === event.col))) return null;
    return {
      type: 'shot_resolved',
      actorId: event.actorId,
      targetActorId: event.targetActorId,
      row: event.row,
      col: event.col,
      result: event.result,
      sunkShip: sunkShip === null ? null : {
        id: sunkShip.id,
        cells: sunkShip.cells.map(cell => ({ row: cell.row, col: cell.col })),
      },
    };
  }
  return null;
}

function validOutcome(candidate: unknown, actorIds: readonly string[]): BattleshipOutcome | null {
  if (!isPlainObject(candidate)) return null;
  if (candidate.status === 'ongoing' && hasExactKeys(candidate, ['status'])) return { status: 'ongoing' };
  if (candidate.status !== 'completed'
    || !hasExactKeys(candidate, ['status', 'reason', 'winnerId', 'loserId'])
    || (candidate.reason !== 'fleet-destroyed' && candidate.reason !== 'resignation')
    || typeof candidate.winnerId !== 'string' || typeof candidate.loserId !== 'string'
    || candidate.winnerId === candidate.loserId
    || !actorIds.includes(candidate.winnerId) || !actorIds.includes(candidate.loserId)) return null;
  return {
    status: 'completed', reason: candidate.reason, winnerId: candidate.winnerId, loserId: candidate.loserId,
  };
}

function validateSunkShip(candidate: unknown, rules: BattleshipRules): BattleshipSunkShip | null {
  if (!isPlainObject(candidate) || !hasExactKeys(candidate, ['id', 'cells'])
    || typeof candidate.id !== 'string' || !Array.isArray(candidate.cells)) return null;
  const rule = rules.ships.find(ship => ship.id === candidate.id);
  if (!rule || candidate.cells.length !== rule.length) return null;
  const cells: { row: number; col: number }[] = [];
  const unique = new Set<string>();
  for (const cell of candidate.cells) {
    if (!isPlainObject(cell) || !hasExactKeys(cell, ['row', 'col'])
      || !isSafeInteger(cell.row, 0, rules.boardSize - 1)
      || !isSafeInteger(cell.col, 0, rules.boardSize - 1)) return null;
    const owned = { row: cell.row, col: cell.col };
    const key = cellKey(owned);
    if (unique.has(key)) return null;
    unique.add(key);
    cells.push(owned);
  }
  const sameRow = cells.every(cell => cell.row === cells[0]!.row);
  const sameCol = cells.every(cell => cell.col === cells[0]!.col);
  const coordinates = cells.map(cell => sameRow ? cell.col : cell.row).sort((left, right) => left - right);
  if ((!sameRow && !sameCol) || coordinates.some((coordinate, index) => index > 0 && coordinate !== coordinates[index - 1]! + 1)) return null;
  return { id: candidate.id, cells };
}

function validateProjectedPlayer(candidate: unknown, rules: BattleshipRules): BattleshipProjectedPlayer | null {
  if (!isPlainObject(candidate) || !hasExactKeys(candidate, ['actorId', 'ready', 'shots'])
    || !isBattleshipActorId(candidate.actorId) || typeof candidate.ready !== 'boolean'
    || !Array.isArray(candidate.shots) || candidate.shots.length > rules.boardSize ** 2) return null;
  const shots: BattleshipProjectedShot[] = [];
  const targets = new Set<string>();
  const hitCells = new Set<string>();
  const revealedCells = new Set<string>();
  for (const value of candidate.shots) {
    if (!isPlainObject(value) || !hasExactKeys(value, ['row', 'col', 'result', 'sunkShip'])
      || !isSafeInteger(value.row, 0, rules.boardSize - 1)
      || !isSafeInteger(value.col, 0, rules.boardSize - 1)
      || (value.result !== 'miss' && value.result !== 'hit' && value.result !== 'sunk')) return null;
    const key = cellKey({ row: value.row, col: value.col });
    if (targets.has(key)) return null;
    targets.add(key);
    if (value.result !== 'miss') hitCells.add(key);
    const sunkShip = value.sunkShip === null ? null : validateSunkShip(value.sunkShip, rules);
    if ((value.result === 'sunk') !== (sunkShip !== null)) return null;
    if (sunkShip && (!sunkShip.cells.some(cell => cell.row === value.row && cell.col === value.col)
      || sunkShip.cells.some(cell => !hitCells.has(cellKey(cell))))) return null;
    if (sunkShip && sunkShip.cells.some(cell => revealedCells.has(cellKey(cell)))) return null;
    sunkShip?.cells.forEach(cell => revealedCells.add(cellKey(cell)));
    shots.push({ row: value.row, col: value.col, result: value.result, sunkShip });
  }
  const sunkIds = shots.flatMap(shot => shot.sunkShip ? [shot.sunkShip.id] : []);
  if (new Set(sunkIds).size !== sunkIds.length) return null;
  return { actorId: candidate.actorId, ready: candidate.ready, shots };
}

export function validateBattleshipProjection(candidate: unknown): StateValidation<BattleshipProjection> {
  const invalid = (code: string): StateValidation<BattleshipProjection> => ({ valid: false, issues: [{ code }] });
  if (!isPlainObject(candidate) || !hasExactKeys(candidate, [
    'rules', 'phase', 'players', 'starterActorId', 'turnActorId', 'turnNumber', 'viewerActorId', 'ownFleet', 'outcome',
  ])) return invalid('invalid-battleship-projection-shape');
  const rules = validateBattleshipRules(candidate.rules);
  if (!rules || !Array.isArray(candidate.players) || candidate.players.length !== 2) return invalid('invalid-battleship-projection-rules');
  const players = candidate.players.map(player => validateProjectedPlayer(player, rules));
  if (players.some(player => player === null)) return invalid('invalid-battleship-projected-player');
  const ownedPlayers = players as BattleshipProjectedPlayer[];
  const actorIds = ownedPlayers.map(player => player.actorId);
  if (actorIds[0] === actorIds[1]
    || (candidate.starterActorId !== null && (typeof candidate.starterActorId !== 'string'
      || !actorIds.includes(candidate.starterActorId)))) return invalid('invalid-battleship-projected-seats');
  if (candidate.phase !== 'setup' && candidate.phase !== 'combat' && candidate.phase !== 'completed') return invalid('invalid-battleship-projected-phase');
  if (!isSafeInteger(candidate.turnNumber, 0, rules.boardSize ** 2 * 2)
    || candidate.turnNumber !== ownedPlayers.reduce((sum, player) => sum + player.shots.length, 0)) return invalid('invalid-battleship-projected-turn');
  if (candidate.viewerActorId !== null && (typeof candidate.viewerActorId !== 'string'
    || !actorIds.includes(candidate.viewerActorId))) return invalid('invalid-battleship-viewer');
  if (candidate.viewerActorId === null && candidate.ownFleet !== null) return invalid('spectator-fleet-leak');
  const ownFleet = candidate.ownFleet === null ? null : validateFleetPlacements(candidate.ownFleet, rules);
  if (candidate.ownFleet !== null && !ownFleet) return invalid('invalid-battleship-own-fleet');
  if (candidate.viewerActorId !== null) {
    const ownPlayer = ownedPlayers.find(player => player.actorId === candidate.viewerActorId)!;
    if ((ownFleet !== null) !== ownPlayer.ready) return invalid('incoherent-battleship-own-readiness');
    if (ownFleet) {
      const viewerIndex = actorIds.indexOf(candidate.viewerActorId);
      const incoming = ownedPlayers[viewerIndex === 0 ? 1 : 0]!.shots;
      const prior: BattleshipShotRecord[] = [];
      for (const shot of incoming) {
        const expected = expectedBattleshipShot(ownFleet, rules, prior, shot.row, shot.col);
        if (shot.result !== expected.result || shot.sunkShip?.id !== (expected.sunkShipId ?? undefined)) {
          return invalid('incoherent-battleship-incoming-shot');
        }
        if (expected.sunkShipId) {
          const placement = ownFleet.find(ship => ship.id === expected.sunkShipId)!;
          const rule = rules.ships.find(ship => ship.id === expected.sunkShipId)!;
          const expectedCells = new Set(cellsForPlacement(placement, rule).map(cellKey));
          if (!shot.sunkShip || shot.sunkShip.cells.some(cell => !expectedCells.has(cellKey(cell)))) {
            return invalid('incoherent-battleship-incoming-sunk-ship');
          }
        }
        prior.push(expected);
      }
    }
  }
  const outcome = validOutcome(candidate.outcome, actorIds);
  if (!outcome || (candidate.phase === 'completed') !== (outcome.status === 'completed')) return invalid('invalid-battleship-projected-outcome');
  if (candidate.phase === 'setup') {
    if (candidate.starterActorId !== null || candidate.turnActorId !== null || ownedPlayers.every(player => player.ready)
      || ownedPlayers.some(player => player.shots.length > 0)) return invalid('incoherent-battleship-projected-setup');
  } else if (candidate.phase === 'combat') {
    if (candidate.starterActorId === null || !ownedPlayers.every(player => player.ready) || typeof candidate.turnActorId !== 'string'
      || !actorIds.includes(candidate.turnActorId)) return invalid('incoherent-battleship-projected-combat');
  } else {
    if (candidate.turnActorId !== null) return invalid('incoherent-battleship-projected-completion');
    const allReady = ownedPlayers.every(player => player.ready);
    if ((candidate.starterActorId !== null) !== allReady) return invalid('incoherent-battleship-projected-terminal-setup');
  }
  const starterIndex = candidate.starterActorId === null ? -1 : actorIds.indexOf(candidate.starterActorId);
  if (starterIndex < 0) {
    if (candidate.turnNumber !== 0) return invalid('invalid-battleship-projected-hidden-order');
    return {
      valid: true,
      state: {
        rules,
        phase: candidate.phase,
        players: ownedPlayers,
        starterActorId: null,
        turnActorId: null,
        turnNumber: candidate.turnNumber,
        viewerActorId: candidate.viewerActorId as string | null,
        ownFleet: ownFleet?.map(ship => ({ ...ship })) ?? null,
        outcome,
      },
    };
  }
  const otherIndex = starterIndex === 0 ? 1 : 0;
  const starterShots = ownedPlayers[starterIndex]!.shots.length;
  const otherShots = ownedPlayers[otherIndex]!.shots.length;
  if (starterShots !== otherShots && starterShots !== otherShots + 1) return invalid('invalid-battleship-projected-order');
  const nextActorId = starterShots === otherShots ? actorIds[starterIndex]! : actorIds[otherIndex]!;
  if (candidate.phase === 'combat' && candidate.turnActorId !== nextActorId) return invalid('invalid-battleship-projected-actor');
  if (candidate.phase === 'completed' && outcome.status === 'completed' && outcome.reason === 'fleet-destroyed') {
    const lastActorId = starterShots === otherShots ? actorIds[otherIndex]! : actorIds[starterIndex]!;
    if (candidate.turnNumber === 0 || outcome.winnerId !== lastActorId) return invalid('invalid-battleship-projected-winner');
    if (!ownedPlayers.every(player => player.ready)) return invalid('invalid-battleship-projected-natural-readiness');
    const winner = ownedPlayers.find(player => player.actorId === outcome.winnerId)!;
    const loser = ownedPlayers.find(player => player.actorId === outcome.loserId)!;
    const winnerSunk = new Set(winner.shots.flatMap(shot => shot.sunkShip ? [shot.sunkShip.id] : []));
    const loserSunk = new Set(loser.shots.flatMap(shot => shot.sunkShip ? [shot.sunkShip.id] : []));
    if (rules.ships.some(ship => !winnerSunk.has(ship.id)) || rules.ships.every(ship => loserSunk.has(ship.id))) {
      return invalid('invalid-battleship-projected-natural-inventory');
    }
  }
  return {
    valid: true,
    state: {
      rules,
      phase: candidate.phase,
      players: ownedPlayers,
      starterActorId: candidate.starterActorId as string,
      turnActorId: candidate.turnActorId as string | null,
      turnNumber: candidate.turnNumber,
      viewerActorId: candidate.viewerActorId as string | null,
      ownFleet: ownFleet?.map(ship => ({ ...ship })) ?? null,
      outcome,
    },
  };
}

export function buildBattleshipPolicyView(state: BattleshipState, actorId: string): BattleshipPolicyView | null {
  const actorIndex = state.players.findIndex(player => player.actorId === actorId);
  if (actorIndex < 0) return null;
  const player = state.players[actorIndex]!;
  const opponent = state.players[actorIndex === 0 ? 1 : 0]!;
  const ownShots = opponent.fleet
    ? player.shots.map(shot => publicShot(shot, opponent.fleet!, state.rules))
    : [];
  const receivedShots = player.fleet
    ? opponent.shots.map(shot => publicShot(shot, player.fleet!, state.rules))
    : [];
  const sunkIds = new Set(ownShots.flatMap(shot => shot.sunkShip ? [shot.sunkShip.id] : []));
  const fired = new Set(player.shots.map(cellKey));
  const targetable = state.phase === 'combat' && state.players[state.turnIndex]!.actorId === actorId
    ? Array.from({ length: state.rules.boardSize ** 2 }, (_, index) => index).filter(index => {
        const row = Math.floor(index / state.rules.boardSize);
        return !fired.has(`${row}:${index % state.rules.boardSize}`);
      })
    : [];
  return {
    rules: cloneRules(state.rules),
    phase: state.phase,
    actorId,
    ownFleet: player.fleet?.map(ship => ({ ...ship })) ?? null,
    ownShots,
    receivedShots,
    remainingEnemyShips: state.rules.ships.filter(ship => !sunkIds.has(ship.id)).map(ship => ({ ...ship })),
    targetable,
  };
}
