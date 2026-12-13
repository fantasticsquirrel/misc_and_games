import { validateBattleshipProjection, type BattleshipProjection } from '@little-game-hub/game-battleship';
import { hasOnlyExactKeys, record } from '../wire.js';

export function battleshipProjection(state: Record<string, unknown>, actions: unknown[], viewerActor: string | null, eligibleActors: readonly string[]): boolean {
  const validated = validateBattleshipProjection(state);
  if (!validated.valid || validated.state.viewerActorId !== viewerActor) return false;
  const projection = validated.state as BattleshipProjection;
  if (viewerActor === null) return actions.length === 0;
  const eligible = eligibleActors.includes(viewerActor);
  if (projection.phase === 'setup') {
    const player = projection.players.find(item => item.actorId === viewerActor);
    if (!player || player.ready || !eligible) return actions.length === 0;
    if (actions.length !== 1 || !record(actions[0])
      || !hasOnlyExactKeys(actions[0], ['type', 'boardSize', 'ships', 'orientations']) || actions[0].type !== 'place_fleet'
      || actions[0].boardSize !== projection.rules.boardSize || !Array.isArray(actions[0].ships)
      || actions[0].ships.length !== projection.rules.ships.length || !actions[0].ships.every((ship, index) => record(ship)
      && hasOnlyExactKeys(ship, ['id', 'length']) && ship.id === projection.rules.ships[index]?.id
      && ship.length === projection.rules.ships[index]?.length) || !Array.isArray(actions[0].orientations)
      || actions[0].orientations.length !== 2 || actions[0].orientations[0] !== 'horizontal'
      || actions[0].orientations[1] !== 'vertical') return false;
    return true;
  }
  if (projection.phase === 'combat') {
    if (projection.turnActorId !== viewerActor || !eligible) return actions.length === 0;
    if (actions.length !== 1 || !record(actions[0]) || !hasOnlyExactKeys(actions[0], ['type', 'boardSize', 'targetable'])
      || actions[0].type !== 'fire' || actions[0].boardSize !== projection.rules.boardSize
      || !Array.isArray(actions[0].targetable)) return false;
    const own = projection.players.find(player => player.actorId === viewerActor);
    if (!own) return false;
    const fired = new Set(own.shots.map(shot => shot.row * projection.rules.boardSize + shot.col));
    const expected = Array.from({
      length: projection.rules.boardSize ** 2
    }, (_, index) => index).filter(index => !fired.has(index));
    return actions[0].targetable.length === expected.length
      && actions[0].targetable.every((value, index) => value === expected[index]);
  }
  return actions.length === 0;
}
