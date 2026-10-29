export type CaptureMapId = 'earth-classic-v1' | 'globe' | 'archipelago' | 'ringlands' | 'ringlands-v2' | 'ringlands-v3' | 'meridian-reach-v1' | 'shattered-reaches-v1' | 'shattered-reaches-v2';
export type CaptureSymbol = 'chevron' | 'diamond' | 'circle' | 'wild';
export type CapturePhase = 'trade' | 'deploy' | 'attack' | 'occupy' | 'fortify' | 'completed';
export type CaptureAiLevel = 1 | 2 | 3 | 4 | 5;
/** Private canonical policy identity, not player-facing difficulty or metadata. */
export type CaptureAiPersonality = 'guardian' | 'expansionist' | 'opportunist' | 'planner';

export interface CapturePoint { readonly x: number; readonly y: number }
export interface CapturePolygonGeometry {
  readonly outer: readonly CapturePoint[];
  readonly holes: readonly (readonly CapturePoint[])[];
}
export type CaptureMultiPolygonGeometry = readonly CapturePolygonGeometry[];
export interface CaptureTerritoryDefinition {
  readonly id: string;
  readonly name: string;
  readonly regionId: string;
  readonly center: CapturePoint;
  /** Compatibility outline: the largest polygon's outer ring. Geometry is authoritative. */
  readonly points: readonly CapturePoint[];
  /** Authoritative polygon/multipolygon geometry, including interior holes. */
  readonly geometry: CaptureMultiPolygonGeometry;
  /** Optional exact stitched boundary rings for rendering cell-based maps without internal cell seams. */
  readonly displayGeometry?: CaptureMultiPolygonGeometry;
  readonly adjacent: readonly string[];
}
export interface CaptureRegionDefinition {
  readonly id: string;
  readonly name: string;
  readonly bonus: number;
  readonly color: string;
  readonly territoryIds: readonly string[];
}
export interface CaptureMapDefinition {
  readonly id: CaptureMapId;
  readonly name: string;
  readonly width: 1000;
  readonly height: 620;
  readonly territories: readonly CaptureTerritoryDefinition[];
  readonly regions: readonly CaptureRegionDefinition[];
  /** Optional water-only paths keyed by sorted endpoint IDs joined with ':'. Separate segments support map-edge wraps. */
  readonly routeGeometry?: Readonly<Record<string, readonly (readonly CapturePoint[])[]>>;
  /** Only non-land connections rendered as dashed sea routes. */
  readonly routes: readonly (readonly [string, string])[];
}

export interface CaptureCard {
  readonly id: number;
  readonly territoryId: string | null;
  readonly symbol: CaptureSymbol;
}
export interface CapturePlayer {
  readonly actorId: string;
  readonly eliminated: boolean;
  readonly cards: readonly CaptureCard[];
}
export interface CaptureTerritoryState {
  readonly owner: string;
  readonly troops: number;
}
export interface PendingOccupation {
  readonly from: string;
  readonly to: string;
  readonly minimum: number;
  readonly maximum: number;
}
export interface CaptureState {
  readonly mapId: CaptureMapId;
  /** Optional only for historical schema-1 saves; validation fills stable defaults. Never projected. */
  readonly aiPersonalities?: Readonly<Record<string, CaptureAiPersonality>>;
  readonly players: readonly CapturePlayer[];
  readonly territories: Readonly<Record<string, CaptureTerritoryState>>;
  readonly turnIndex: number;
  readonly phase: CapturePhase;
  readonly resumePhase: 'attack' | null;
  readonly reinforcements: number;
  readonly pendingOccupation: PendingOccupation | null;
  readonly conqueredThisTurn: boolean;
  readonly fortifiedThisTurn: boolean;
  readonly tradeCount: number;
  readonly cardBonusesThisTurn: number;
  readonly deck: readonly CaptureCard[];
  readonly discard: readonly CaptureCard[];
  readonly rngState: number;
  readonly rngDraws: number;
  readonly turnNumber: number;
  readonly winner: string | null;
  readonly resignedActors: readonly string[];
}

export interface CaptureSettings {
  readonly mapId?: CaptureMapId;
  /** Rotates opening priority for reproducible fairness measurements. */
  readonly firstSeatIndex?: number;
  /** Optional deterministic seed for offline tests/tournaments; LAN creation ignores client trust and supplies entropy when absent. */
  readonly seed?: number;
}

export type CaptureAction =
  | { readonly type: 'trade'; readonly cardIds: readonly number[]; readonly bonusTerritoryId: string | null }
  | { readonly type: 'begin-deploy' }
  | { readonly type: 'deploy'; readonly territoryId: string; readonly troops: number }
  | { readonly type: 'finish-deploy' }
  | { readonly type: 'attack'; readonly from: string; readonly to: string; readonly dice: number }
  | { readonly type: 'occupy'; readonly troops: number }
  | { readonly type: 'end-attack' }
  | { readonly type: 'fortify'; readonly from: string; readonly to: string; readonly troops: number }
  | { readonly type: 'end-turn' };

export type CaptureActionHint =
  | { readonly type: 'trade'; readonly required: boolean; readonly cardIds: readonly number[] }
  | { readonly type: 'begin-deploy' }
  | { readonly type: 'deploy'; readonly territoryIds: readonly string[]; readonly remaining: number }
  | { readonly type: 'finish-deploy' }
  | { readonly type: 'attack'; readonly sources: readonly { readonly id: string; readonly targets: readonly string[]; readonly maxDice: number }[] }
  | { readonly type: 'occupy'; readonly minimum: number; readonly maximum: number }
  | { readonly type: 'end-attack' }
  | { readonly type: 'fortify'; readonly territoryIds: readonly string[] }
  | { readonly type: 'end-turn' };

export type CaptureEvent =
  | { readonly type: 'cards.traded'; readonly actorId: string; readonly symbols: readonly CaptureSymbol[]; readonly reward: number; readonly bonuses: readonly string[] }
  | { readonly type: 'troops.deployed'; readonly actorId: string; readonly territoryId: string; readonly troops: number }
  | { readonly type: 'battle.rolled'; readonly actorId: string; readonly from: string; readonly to: string; readonly attackerDice: readonly number[]; readonly defenderDice: readonly number[]; readonly attackerLosses: number; readonly defenderLosses: number }
  | { readonly type: 'territory.occupied'; readonly actorId: string; readonly from: string; readonly to: string; readonly troops: number }
  | { readonly type: 'player.eliminated'; readonly actorId: string; readonly byActorId: string; readonly transferredCards: number }
  | { readonly type: 'fortified'; readonly actorId: string; readonly from: string; readonly to: string; readonly troops: number }
  | { readonly type: 'card.drawn'; readonly actorId: string; readonly card: CaptureCard }
  | { readonly type: 'turn.started'; readonly actorId: string; readonly turnNumber: number; readonly reinforcements: number }
  | { readonly type: 'player.resigned'; readonly actorId: string; readonly neutralizedTerritories: number }
  | { readonly type: 'game.won'; readonly actorId: string };

export interface CaptureProjection {
  readonly mapId: CaptureMapId;
  readonly turnActorId: string | null;
  readonly phase: CapturePhase;
  readonly reinforcements: number;
  readonly pendingOccupation: PendingOccupation | null;
  readonly territories: Readonly<Record<string, CaptureTerritoryState>>;
  readonly players: readonly {
    readonly actorId: string;
    readonly eliminated: boolean;
    readonly territoryCount: number;
    readonly troopCount: number;
    readonly cardCount: number;
  }[];
  readonly hand: readonly CaptureCard[];
  readonly tradeCount: number;
  readonly turnNumber: number;
  readonly winner: string | null;
  readonly conqueredThisTurn: boolean;
  readonly cardBonusAvailable: boolean;
}

export interface CaptureAiBudget {
  readonly maxCandidates: number;
  readonly maxRolloutActions: number;
  readonly maxTurnActions: number;
}
