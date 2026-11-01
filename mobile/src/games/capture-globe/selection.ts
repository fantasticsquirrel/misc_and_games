import { availableCaptureActions, currentCaptureActor, type CaptureAction, type CaptureState } from '@little-game-hub/game-capture-globe';

/** Continue the same attack origin after a roll, defense response, or occupation.
 * This is presentation state only: current engine hints still authorize each move.
 */
export function captureRepeatAttackSource(previous: CaptureState, next: CaptureState, action: CaptureAction): string | null {
  const source = action.type === 'attack' ? action.from
    : action.type === 'defend' ? previous.pendingBattle?.from
      : action.type === 'occupy' ? previous.pendingOccupation?.from : null;
  const attacker = action.type === 'defend' ? previous.pendingBattle?.attackerId : currentCaptureActor(previous);
  if (!source || !attacker || next.phase !== 'attack' || currentCaptureActor(next) !== attacker
    || next.turnNumber !== previous.turnNumber || next.territories[source]?.owner !== attacker) return null;
  return availableCaptureActions(next, attacker).some(hint => hint.type === 'attack'
    && hint.sources.some(candidate => candidate.id === source && candidate.maxDice > 0 && candidate.targets.length > 0)) ? source : null;
}
