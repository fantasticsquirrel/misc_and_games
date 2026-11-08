export type BattleshipPreset = 'classic' | 'quick-fleet';
export type BattleshipPhase = 'setup' | 'combat' | 'completed';
export type BattleshipOrientation = 'horizontal' | 'vertical';
export type BattleshipAiLevel = 1 | 2 | 3 | 4 | 5;

export interface BattleshipSettings {
  readonly preset: BattleshipPreset;
  readonly rulesVersion: 'naval-1';
}

export interface BattleshipShipRule {
  readonly id: string;
  readonly length: number;
}

export interface BattleshipRules {
  readonly preset: BattleshipPreset;
  readonly rulesVersion: 'naval-1';
  readonly boardSize: number;
  readonly ships: readonly BattleshipShipRule[];
}

export interface BattleshipCell {
  readonly row: number;
  readonly col: number;
}

export interface BattleshipPlacement {
  readonly id: string;
  readonly row: number;
  readonly col: number;
  readonly orientation: BattleshipOrientation;
}

export type BattleshipShotResult = 'miss' | 'hit' | 'sunk';

/** Canonical compact record. Sunk geometry is derived from the target fleet. */
export interface BattleshipShotRecord extends BattleshipCell {
  readonly result: BattleshipShotResult;
  readonly sunkShipId: string | null;
}

export interface BattleshipPlayerState {
  readonly actorId: string;
  readonly fleet: readonly BattleshipPlacement[] | null;
  readonly shots: readonly BattleshipShotRecord[];
}

export type BattleshipOutcome =
  | { readonly status: 'ongoing' }
  | {
      readonly status: 'completed';
      readonly reason: 'fleet-destroyed' | 'resignation';
      readonly winnerId: string;
      readonly loserId: string;
    };

export interface BattleshipState {
  readonly rules: BattleshipRules;
  readonly players: readonly BattleshipPlayerState[];
  /** Private policy entropy, never projected. One seed belongs to each seat. */
  readonly policySeeds: readonly [number, number];
  readonly phase: BattleshipPhase;
  readonly starterIndex: 0 | 1;
  readonly turnIndex: 0 | 1;
  /** Number of resolved shots. Setup and resignation do not increment it. */
  readonly turnNumber: number;
  readonly outcome: BattleshipOutcome;
}

export type BattleshipAction =
  | { readonly type: 'place_fleet'; readonly ships: readonly BattleshipPlacement[] }
  | { readonly type: 'fire'; readonly row: number; readonly col: number };

export type BattleshipActionHint =
  | {
      readonly type: 'place_fleet';
      readonly boardSize: number;
      readonly ships: readonly BattleshipShipRule[];
      readonly orientations: readonly BattleshipOrientation[];
    }
  | { readonly type: 'fire'; readonly boardSize: number; readonly targetable: readonly number[] };

export interface BattleshipSunkShip {
  readonly id: string;
  readonly cells: readonly BattleshipCell[];
}

export type BattleshipEvent =
  | { readonly type: 'fleet_ready'; readonly actorId: string }
  | {
      readonly type: 'shot_resolved';
      readonly actorId: string;
      readonly targetActorId: string;
      readonly row: number;
      readonly col: number;
      readonly result: BattleshipShotResult;
      readonly sunkShip: BattleshipSunkShip | null;
    }
  | {
      readonly type: 'game_completed';
      readonly reason: 'fleet-destroyed' | 'resignation';
      readonly winnerId: string;
      readonly loserId: string;
    };

export interface BattleshipProjectedShot extends BattleshipCell {
  readonly result: BattleshipShotResult;
  readonly sunkShip: BattleshipSunkShip | null;
}

export interface BattleshipProjectedPlayer {
  readonly actorId: string;
  readonly ready: boolean;
  readonly shots: readonly BattleshipProjectedShot[];
}

export interface BattleshipProjection {
  readonly rules: BattleshipRules;
  readonly phase: BattleshipPhase;
  readonly players: readonly BattleshipProjectedPlayer[];
  /** Hidden until setup has completed, including setup resignations. */
  readonly starterActorId: string | null;
  readonly turnActorId: string | null;
  readonly turnNumber: number;
  readonly viewerActorId: string | null;
  readonly ownFleet: readonly BattleshipPlacement[] | null;
  readonly outcome: BattleshipOutcome;
}

/** The only state shape accepted by computer policies. */
export interface BattleshipPolicyView {
  readonly rules: BattleshipRules;
  readonly phase: BattleshipPhase;
  readonly actorId: string;
  readonly ownFleet: readonly BattleshipPlacement[] | null;
  readonly ownShots: readonly BattleshipProjectedShot[];
  readonly receivedShots: readonly BattleshipProjectedShot[];
  readonly remainingEnemyShips: readonly BattleshipShipRule[];
  readonly targetable: readonly number[];
}

export interface BattleshipAiBudget {
  readonly maxCandidates: number;
  readonly maxPlacementNodes: number;
  readonly maxFleetSamples: number;
}

export interface BattleshipAiDecision {
  readonly action: BattleshipAction;
  readonly strategy: 'uniform' | 'adjacent-hunt' | 'oriented-parity' | 'placement-heatmap' | 'bounded-fleet-sampling';
  readonly candidatesEvaluated: number;
  readonly placementNodes: number;
  readonly fleetSamples: number;
}
