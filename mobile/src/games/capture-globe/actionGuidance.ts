import { CAPTURE_MAX_TROOPS, getCaptureMap, type CaptureState } from '@little-game-hub/game-capture-globe';

export const CAPTURE_SEAT_COLORS = ['#a44a3c', '#3f6f8f', '#67724c', '#a66f2f', '#76558a', '#2d7c73', '#a44f77', '#56616b'] as const;
export const CAPTURE_SEAT_COLOR_NAMES = ['Rust', 'Blue', 'Olive', 'Gold', 'Purple', 'Teal', 'Rose', 'Slate'] as const;
export function captureSeatLabel(index: number) {
  return `P${index + 1} · ${CAPTURE_SEAT_COLOR_NAMES[index]}`;
}
export const CAPTURE_TURN_STEPS = ['Cards', 'Deploy', 'Attack', 'Fortify'] as const;
export function captureTurnStep(phase: CaptureState['phase']): number {
  return phase === 'trade' ? 0 : phase === 'deploy' ? 1 : phase === 'attack' || phase === 'occupy' ? 2 : phase === 'fortify' ? 3 : -1;
}

type ActionBoard = Pick<CaptureState, 'mapId' | 'phase' | 'reinforcements' | 'territories' | 'pendingOccupation'>;

/** Instructions only. The engine/server remains the authority for every action. */
export function captureActionGuidance(
  state: ActionBoard,
  actorId: string | null,
  source: string | null,
  inspected: string | null,
  cardCount = 0,
  legalTargets: readonly string[] = [],
  hasTrade = false,
): string {
  const map = getCaptureMap(state.mapId);
  const name = (id: string) => map.territories.find(item => item.id === id)?.name ?? 'Territory';
  const territory = inspected ? state.territories[inspected] : undefined;
  if (state.phase === 'completed') return 'Match complete. Inspect the map or start a new match.';
  if (!actorId) return 'View only. Tap any territory to inspect it; drag to pan and pinch to zoom.';
  switch (state.phase) {
    case 'capital-setup':return source ? `Choose ${name(source)} as your permanent capital. It cannot move.` : 'Select a territory you own, then choose your permanent capital.';
    case 'setup-claim':
      return source ? `Claim ${name(source)} with one starting troop, then pass to the next player.` : 'Select an unclaimed territory, then tap Claim territory. Players take turns picking one territory each.';
    case 'setup-reinforce':
      return source ? `Place one starting troop in ${name(source)}, then pass to the next player.` : 'Select your territory, then tap Place starting troop. Take turns until all starting troops are used.';
    case 'commander-setup':
    case 'commander-replace':
      return source ? `Place a commander in ${name(source)} using Place commander.` : 'Select one of your territories without a commander, then tap Place commander.';
    case 'trade':
      return cardCount >= 5 ? 'Trade required: open Cards and select a valid set of 3 before deploying.'
        : hasTrade ? `Trade cards for extra troops, or tap Deploy troops to place your ${state.reinforcements} reinforcements.`
        : `${cardCount === 0 ? 'No cards to trade.' : 'No valid 3-card set.'} Tap Deploy troops to place your ${state.reinforcements} reinforcements.`;
    case 'deploy':
      if (state.reinforcements === 0) return 'All troops deployed. Tap Begin attacks to continue.';
      if (territory && territory.owner !== actorId) return `${name(inspected!)} is not yours. Select your territory to deploy ${state.reinforcements} troops.`;
      if (territory && territory.troops >= CAPTURE_MAX_TROOPS) return `${name(inspected!)} is full. Select another of your territories.`;
      if (source && CAPTURE_MAX_TROOPS - state.territories[source]!.troops < state.reinforcements) return `Only ${CAPTURE_MAX_TROOPS - state.territories[source]!.troops} more troops fit in ${name(source)}. Choose amount, then deploy the rest elsewhere.`;
      return source ? `Deploy to ${name(source)}: choose an amount or Deploy all here.`
        : `Select your territory to deploy ${state.reinforcements} troops. Your markers show your player number.`;
    case 'defend':return 'Choose a tactical defense card or Continue to resolve the pending roll.';
    case 'attack':
      if (source) {
        if (inspected && inspected !== source && territory?.owner === actorId && territory.troops < 2) return `${name(inspected)} must keep its last troop. Attack from ${name(source)}, or choose another source with 2+ troops.`;
        if (inspected && inspected !== source && territory?.owner !== actorId && !legalTargets.includes(inspected)) return `${name(inspected)} is not adjacent to ${name(source)}. Tap a highlighted enemy or choose another source.`;
        return legalTargets.length ? `From ${name(source)}: tap a highlighted enemy, or Finish attacks.`
          : `${name(source)} has no adjacent opponents. Choose another territory or Finish attacks.`;
      }
      return territory && territory.owner === actorId && territory.troops < 2
        ? `${name(inspected!)} must keep its last troop. Select your territory with 2+ troops, or Finish attacks.`
        : 'First select your territory with 2+ troops, then tap a highlighted enemy. Or Finish attacks.';
    case 'occupy':
      return state.pendingOccupation
        ? `Captured ${name(state.pendingOccupation.to)}! Move ${state.pendingOccupation.minimum}–${state.pendingOccupation.maximum} troops from ${name(state.pendingOccupation.from)} before continuing.`
        : 'Conquest won. Choose troops to occupy the new territory before continuing.';
    case 'fortify':
      if (source) {
        if (inspected && inspected !== source && !legalTargets.includes(inspected)) return `${name(inspected)} is not an available friendly destination. Choose a highlighted territory, or End turn.`;
        return legalTargets.length ? `From ${name(source)}: tap a highlighted friendly destination, or End turn.`
          : `${name(source)} has no available friendly destination. Choose another territory or End turn.`;
      }
      return territory && territory.owner === actorId && territory.troops < 2
        ? `${name(inspected!)} must keep its last troop. Choose your territory with 2+ troops, or End turn.`
        : 'Select your territory with 2+ troops, then a connected friendly destination. Or End turn without moving.';
  }
}
