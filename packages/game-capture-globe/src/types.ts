export type CaptureMapId = 'earth-classic-v1' | 'globe' | 'archipelago' | 'ringlands' | 'ringlands-v2' | 'ringlands-v3' | 'meridian-reach-v1' | 'shattered-reaches-v1' | 'shattered-reaches-v2';
export type CaptureSymbol = 'chevron' | 'diamond' | 'circle' | 'wild';
export type CapturePhase = 'capital-setup' | 'setup-claim' | 'setup-reinforce' | 'commander-setup' | 'commander-replace' | 'trade' | 'deploy' | 'attack' | 'defend' | 'occupy' | 'fortify' | 'completed';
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
  /** Optional presentation-only interior anchor; never changes routing or gameplay coordinates. */
  readonly labelCenter?: CapturePoint;
  /** Conservative map-unit radius inside land around labelCenter, for fitting decorative markers. */
  readonly labelClearance?: number;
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
export type CaptureTacticalType = 'fortress' | 'critical-hit' | 'impervious-defense' | 'ambush' | 'reinforce' | 'forced-march';
export interface CaptureTacticalCard { readonly id:number; readonly type:CaptureTacticalType }
export interface CapturePendingBattle { readonly attackerId:string; readonly defenderId:string; readonly from:string; readonly to:string; readonly dice:number; readonly attackerCardTypes:readonly CaptureTacticalType[] }
export interface CapturePlayer {
  readonly tacticalCards?: readonly CaptureTacticalCard[];
  readonly actorId: string;
  readonly eliminated: boolean;
  readonly cards: readonly CaptureCard[];
}
export interface CaptureCustomRules {
  readonly commanders: boolean;
  readonly capitalCities?: boolean;
  readonly classicSetup?: boolean;
  readonly tacticalDeck?: boolean;
}
export interface CaptureTerritoryState {
  /** Additional marker, not a troop. Its owner is always the territory owner. */
  readonly commander?: boolean;
  readonly fortress?: number;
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
  readonly capitals?: Readonly<Record<string,string>>;
  readonly capitalSetup?: { readonly firstTurnIndex:number; readonly remainingActors:readonly string[] };
  /** Missing means the original 55-card deck. */
  readonly tacticalDeckVersion?: 2;
  readonly forcedMarchUsedThisTurn?: boolean;
  readonly tacticalDeck?: readonly CaptureTacticalCard[];
  readonly tacticalDiscard?: readonly CaptureTacticalCard[];
  readonly pendingBattle?: CapturePendingBattle;
  /** Classic initial allocation state, retained across saves and reconnects. */
  readonly initialSetup?: { readonly firstTurnIndex: number; readonly remainingTroops: Readonly<Record<string,number>> };
  /** Missing in historical saves means every optional rule is disabled. */
  readonly customRules?: CaptureCustomRules;
  /** Initial placement queue; omitted outside initial setup. */
  readonly commanderSetup?: { readonly firstTurnIndex: number; readonly remainingActors: readonly string[] };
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
  readonly customRules?: CaptureCustomRules;
  readonly mapId?: CaptureMapId;
  /** Rotates automatic opening priority for fairness measurements. Classic setup always randomizes it. */
  readonly firstSeatIndex?: number;
  /** Optional deterministic seed for offline tests/tournaments; LAN creation ignores client trust and supplies entropy when absent. */
  readonly seed?: number;
}

export type CaptureAction =
  | { readonly type:'place-capital'; readonly territoryId:string }
  | { readonly type:'forced-march'; readonly cardId:number; readonly from:string; readonly to:string; readonly troops:number; readonly moveCommander?:boolean }
  | { readonly type: 'claim-territory'; readonly territoryId: string }
  | { readonly type: 'reinforce-start'; readonly territoryId: string }
  | { readonly type: 'place-commander'; readonly territoryId: string }
  | { readonly type: 'trade'; readonly cardIds: readonly number[]; readonly bonusTerritoryId: string | null }
  | { readonly type: 'begin-deploy' }
  | { readonly type: 'deploy'; readonly territoryId: string; readonly troops: number }
  | { readonly type: 'finish-deploy' }
  | { readonly type: 'attack'; readonly from: string; readonly to: string; readonly dice: number; readonly tacticalCardIds?: readonly number[] }
  | { readonly type: 'place-fortress'; readonly cardId:number; readonly territoryId:string }
  | { readonly type: 'defend'; readonly tacticalCardIds:readonly number[] }
  | { readonly type: 'occupy'; readonly troops: number }
  | { readonly type: 'end-attack' }
  | { readonly type: 'fortify'; readonly from: string; readonly to: string; readonly troops: number; readonly moveCommander?: boolean }
  | { readonly type: 'end-turn' };

export type CaptureActionHint =
  | { readonly type:'place-capital'; readonly territoryIds:readonly string[] }
  | { readonly type:'forced-march'; readonly cardIds:readonly number[]; readonly sources:readonly { readonly id:string; readonly targets:readonly string[] }[] }
  | { readonly type: 'place-fortress'; readonly cardIds:readonly number[]; readonly territoryIds:readonly string[] }
  | { readonly type: 'defend'; readonly cardIds:readonly number[] }
  | { readonly type: 'claim-territory'; readonly territoryIds: readonly string[]; readonly remaining: number }
  | { readonly type: 'reinforce-start'; readonly territoryIds: readonly string[]; readonly remaining: number }
  | { readonly type: 'place-commander'; readonly territoryIds: readonly string[]; readonly remaining: number }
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
  | { readonly type:'capital.placed'; readonly actorId:string; readonly territoryId:string }
  | { readonly type:'troops.marched'; readonly actorId:string; readonly from:string; readonly to:string; readonly troops:number; readonly commanderMoved?:boolean }
  | { readonly type:'tactical.drawn'; readonly actorId:string; readonly card:CaptureTacticalCard }
  | { readonly type:'tactical.played'; readonly actorId:string; readonly cardType:CaptureTacticalType; readonly territoryId:string }
  | { readonly type:'battle.pending'; readonly actorId:string; readonly defenderId:string; readonly from:string; readonly to:string }
  | { readonly type: 'territory.claimed'; readonly actorId: string; readonly territoryId: string }
  | { readonly type: 'starting-troop.placed'; readonly actorId: string; readonly territoryId: string }
  | { readonly type: 'commanders.placed'; readonly actorId: string; readonly territoryId: string; readonly replacement: boolean }
  | { readonly type: 'cards.traded'; readonly actorId: string; readonly symbols: readonly CaptureSymbol[]; readonly reward: number; readonly bonuses: readonly string[] }
  | { readonly type: 'troops.deployed'; readonly actorId: string; readonly territoryId: string; readonly troops: number }
  | { readonly type: 'battle.rolled'; readonly actorId: string; readonly from: string; readonly to: string; readonly attackerDice: readonly number[]; readonly defenderDice: readonly number[]; readonly attackerLosses: number; readonly defenderLosses: number; readonly attackerCommander?: boolean; readonly defenderCommander?: boolean; readonly defenderFortress?:boolean }
  | { readonly type: 'territory.occupied'; readonly actorId: string; readonly from: string; readonly to: string; readonly troops: number }
  | { readonly type: 'player.eliminated'; readonly actorId: string; readonly byActorId: string; readonly transferredCards: number }
  | { readonly type: 'fortified'; readonly actorId: string; readonly from: string; readonly to: string; readonly troops: number; readonly commanderMoved?: boolean }
  | { readonly type: 'card.drawn'; readonly actorId: string; readonly card: CaptureCard }
  | { readonly type: 'turn.started'; readonly actorId: string; readonly turnNumber: number; readonly reinforcements: number }
  | { readonly type: 'player.resigned'; readonly actorId: string; readonly neutralizedTerritories: number }
  | { readonly type: 'game.won'; readonly actorId: string };

export interface CaptureProjection {
  readonly capitals?: Readonly<Record<string,string>>;
  readonly tacticalDeckVersion?:2;
  readonly forcedMarchUsedThisTurn?:boolean;
  readonly tacticalHand?:readonly CaptureTacticalCard[];
  readonly pendingBattle?:CapturePendingBattle;
  readonly initialTroopsRemaining?: Readonly<Record<string,number>>;
  readonly customRules?: CaptureCustomRules;
  readonly commanderPlacementRemaining?: number;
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
    readonly tacticalCardCount?:number;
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
