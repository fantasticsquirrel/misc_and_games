export const APP_PROTOCOL_VERSION = 1 as const;
const MAX_REVISION = 2_147_483_647;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ACTOR = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const SQUARE = /^[a-h][1-8]$/;

export const SUPPORTED_GAMES = {
  'chess.casual.v1': { title: 'Chess', moduleVersion: '1.0.0', rulesVersion: 'casual-1', stateSchemaVersion: '1', playerCount:{min:2,max:2}, capabilities: ['square-board', 'chess-casual-v1'] },
  'checkers.american.v1': { title: 'Checkers', moduleVersion: '1.0.0', rulesVersion: 'american-english-1', stateSchemaVersion: '1', playerCount:{min:2,max:2}, capabilities: ['square-board', 'checkers-american-v1'] },
  'capture-globe.conquest.v1': { title: 'Capture the Globe', moduleVersion: '1.0.0', rulesVersion: 'conquest-1', stateSchemaVersion: '1', playerCount:{min:2,max:8}, capabilities: ['capture-map','capture-conquest-v1','private-hands','computer-seats','module-resignation','server-seeded-rng'] },
} as const;

export type SupportedGameId = keyof typeof SUPPORTED_GAMES;
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export interface ServerConnection { readonly host: string; readonly port: number; readonly certificatePin: string }
export interface TransportResponse { readonly status: number; readonly body: unknown }
export interface RequestTransport {
  request(request: { readonly method: 'GET' | 'POST' | 'PUT'; readonly path: string; readonly token?: string; readonly body?: unknown }): Promise<TransportResponse>;
  cancelAll(): void;
}
export interface StoredCredentials { readonly deviceCredential: string; readonly sessionToken: string; readonly sessionExpiresAt: string; readonly playerId: string; readonly displayName: string }
export interface CredentialVault { load(key: string): Promise<StoredCredentials | null>; save(key: string, credentials: StoredCredentials): Promise<void>; remove(key: string): Promise<void> }
export interface ServerGameManifest { readonly gameId: string; readonly moduleVersion: string; readonly rulesVersion: string; readonly stateSchemaVersion: string; readonly playerCount: { readonly min: number; readonly max: number }; readonly spectatorPolicy: string; readonly clientCapabilities: readonly string[] }
export interface ServerIdentity { readonly protocolVersion: 1; readonly serverId: string; readonly serverName: string; readonly certificatePin: string; readonly games: readonly ServerGameManifest[] }
export interface RoomMember { readonly playerId: string; readonly displayName: string; readonly role: 'host' | 'member'; readonly ready: boolean; readonly seatIndex: number | null; readonly actorId: string | null }
export interface RoomSeat { readonly seatIndex:number; readonly actorId:string; readonly kind:'human'|'computer'; readonly playerId:string|null; readonly displayName:string; readonly ready:boolean; readonly aiLevel:1|2|3|4|5|null }
export interface RoomView { readonly id: string; readonly gameId: string; readonly status: 'lobby' | 'started' | 'closed'; readonly hostPlayerId: string; readonly members: readonly RoomMember[]; readonly seats:readonly RoomSeat[]; readonly minSeats: number; readonly maxSeats: number; readonly matchId?: string }
export interface ResumableMatch { readonly matchId: string; readonly roomId: string; readonly gameId: string; readonly revision: number; readonly lifecycle: 'active' | 'completed' | 'abandoned'; readonly actorId: string; readonly createdAt: string }
export interface MatchView {
  readonly matchId: string; readonly roomId: string; readonly gameId: SupportedGameId; readonly revision: number; readonly lifecycle: 'active' | 'completed' | 'abandoned';
  readonly viewer: { readonly kind: 'actor'; readonly actorId: string } | { readonly kind: 'spectator' };
  readonly state: Json; readonly phase: { readonly id: string; readonly eligibleActors: readonly string[]; readonly pendingActors: readonly string[] };
  readonly availableActions: readonly Json[]; readonly outcome: Json; readonly computerTurn?:null|{readonly actorId:string;readonly level:1|2|3|4|5};
  readonly controls: { readonly drawOffer: null | { readonly actorId: string }; readonly rematchOffer: null | { readonly actorId: string; readonly swapSeats: boolean }; readonly rematchMatchId: string | null; readonly available: readonly LifecycleActionType[] };
  readonly events: readonly { readonly revision: number; readonly ordinal: number; readonly event: Json }[];
  readonly reconciliation: { readonly requestedRevision: number; readonly currentRevision: number; readonly completeEventWindow: boolean };
}
export type LifecycleActionType = 'resign' | 'draw.offer' | 'draw.accept' | 'draw.decline' | 'rematch.offer' | 'rematch.accept' | 'rematch.decline';
export type LifecycleAction = { readonly type: Exclude<LifecycleActionType, 'rematch.offer'> } | { readonly type: 'rematch.offer'; readonly swapSeats: boolean };
export interface PendingCommand { readonly commandId: string; readonly commandType: 'game.action' | 'match.lifecycle' | 'match.computers.advance'; readonly matchId: string; readonly expectedRevision: number; readonly action: { readonly type: string; readonly [key: string]: Json }; readonly state: 'sending' | 'uncertain' | 'reconciling' }
export interface ClientSnapshot {
  readonly stage: 'setup' | 'connecting' | 'pairing-required' | 'home' | 'lobby' | 'match'; readonly connectivity: 'offline' | 'connecting' | 'connected' | 'reconnecting' | 'paused';
  readonly gameId: SupportedGameId | null; readonly server: ServerIdentity | null; readonly identity: { readonly playerId: string; readonly displayName: string } | null;
  readonly matches: readonly ResumableMatch[]; readonly room: RoomView | null; readonly roomCode: string | null; readonly match: MatchView | null;
  readonly pending: PendingCommand | null; readonly notice: string | null; readonly error: string | null;
}
export class ClientError extends Error { constructor(readonly code: string, readonly status = 0) { super(code); this.name = 'ClientError'; } }

const INITIAL: ClientSnapshot = { stage: 'setup', connectivity: 'offline', gameId: null, server: null, identity: null, matches: [], room: null, roomCode: null, match: null, pending: null, notice: null, error: null };
function record(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function exact(value: Record<string, unknown>, keys: readonly string[]): boolean { return Object.keys(value).every(key => keys.includes(key)); }
function strings(value: unknown): value is string[] { return Array.isArray(value) && value.length <= 16 && value.every(item => typeof item === 'string' && ACTOR.test(item)); }
function revision(value: unknown): value is number { return Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= MAX_REVISION; }
function isJson(value: unknown, depth = 0, count = { value: 0 }): value is Json {
  if (++count.value > 2048 || depth > 16) return false;
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'string') return value.length <= 16_384;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.length <= 512 && value.every(item => isJson(item, depth + 1, count));
  if (!record(value) || Object.keys(value).length > 128) return false;
  return Object.entries(value).every(([key, item]) => !['__proto__', 'prototype', 'constructor'].includes(key) && key.length <= 128 && isJson(item, depth + 1, count));
}
function normalizedPin(value: string): string {
  const pin = value.trim(), body = pin.startsWith('sha256/') ? pin.slice(7) : pin;
  if (!/^[A-Za-z0-9+/]{43}=$/.test(body)) throw new ClientError('invalid-certificate-pin');
  return `sha256/${body}`;
}
function checkedConnection(value: ServerConnection): ServerConnection {
  const host = value.host.trim().toLowerCase();
  const ipv4 = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) && host.split('.').every(part => String(Number(part)) === part && Number(part) <= 255);
  const octets = ipv4 ? host.split('.').map(Number) : [];
  const localIpv4 = ipv4 && (octets[0] === 127 || octets[0] === 10 || (octets[0] === 172 && octets[1]! >= 16 && octets[1]! <= 31) || (octets[0] === 192 && octets[1] === 168));
  // Keep selection bound to an explicit private address: no DNS rebinding,
  // proxy routing, public resolution, or unintended IPv6 fallback.
  if (!localIpv4 || host === '0.0.0.0' || !Number.isInteger(value.port) || value.port < 1 || value.port > 65535) throw new ClientError('invalid-server-address');
  return { host, port: value.port, certificatePin: normalizedPin(value.certificatePin) };
}
function parseServerIdentity(body: unknown, expectedPin: string): ServerIdentity {
  if (!record(body) || body.protocolVersion !== APP_PROTOCOL_VERSION || typeof body.serverId !== 'string' || !/^lgh_[A-Za-z0-9_-]{43}$/.test(body.serverId)
    || typeof body.serverName !== 'string' || !body.serverName.trim() || body.serverName.length > 64 || typeof body.certificatePin !== 'string'
    || normalizedPin(body.certificatePin) !== expectedPin || !Array.isArray(body.games) || body.games.length > 32) throw new ClientError('server-identity-mismatch');
  const games: ServerGameManifest[] = body.games.map(value => {
    if (!record(value) || typeof value.gameId !== 'string' || typeof value.moduleVersion !== 'string' || typeof value.rulesVersion !== 'string'
      || typeof value.stateSchemaVersion !== 'string' || !record(value.playerCount) || !Number.isInteger(value.playerCount.min)
      || !Number.isInteger(value.playerCount.max) || Number(value.playerCount.min) < 1 || Number(value.playerCount.max) > 16
      || Number(value.playerCount.min) > Number(value.playerCount.max) || !['allowed', 'forbidden'].includes(String(value.spectatorPolicy))
      || !Array.isArray(value.clientCapabilities) || value.clientCapabilities.some(item => typeof item !== 'string' || item.length > 64)) throw new ClientError('invalid-server-capabilities');
    return value as unknown as ServerGameManifest;
  });
  return { protocolVersion: 1, serverId: body.serverId, serverName: body.serverName, certificatePin: expectedPin, games };
}
function requireSupported(identity: ServerIdentity, gameId: SupportedGameId): void {
  const expected = SUPPORTED_GAMES[gameId], actual = identity.games.find(game => game.gameId === gameId);
  if (!actual) throw new ClientError('game-not-supported');
  if (actual.moduleVersion !== expected.moduleVersion || actual.rulesVersion !== expected.rulesVersion || actual.stateSchemaVersion !== expected.stateSchemaVersion
    || actual.playerCount.min !== expected.playerCount.min || actual.playerCount.max !== expected.playerCount.max || actual.spectatorPolicy !== 'allowed'
    || expected.capabilities.some(capability => !actual.clientCapabilities.includes(capability))) throw new ClientError('game-update-required');
}
function parseCredentials(value: unknown): StoredCredentials {
  if (!record(value) || typeof value.deviceCredential !== 'string' || !/^dev_[A-Za-z0-9_-]{43}$/.test(value.deviceCredential)
    || typeof value.sessionToken !== 'string' || !/^sess_[A-Za-z0-9_-]{43}$/.test(value.sessionToken) || typeof value.sessionExpiresAt !== 'string'
    || !Number.isFinite(Date.parse(value.sessionExpiresAt)) || typeof value.playerId !== 'string' || !UUID.test(value.playerId)
    || typeof value.displayName !== 'string' || !value.displayName.trim() || value.displayName.length > 40) throw new ClientError('invalid-identity-response');
  return value as unknown as StoredCredentials;
}
function parseRoom(value: unknown, expectedGame: SupportedGameId): RoomView {
  const expected=SUPPORTED_GAMES[expectedGame].playerCount;
  if (!record(value) || typeof value.id !== 'string' || !UUID.test(value.id) || value.gameId !== expectedGame || !['lobby', 'started', 'closed'].includes(String(value.status))
    || typeof value.hostPlayerId !== 'string' || !UUID.test(value.hostPlayerId) || value.minSeats !== expected.min || value.maxSeats !== expected.max || !Array.isArray(value.members)
    || value.members.length > 24 || !(value.seats===undefined||Array.isArray(value.seats))
    || (value.matchId !== undefined && (typeof value.matchId !== 'string' || !UUID.test(value.matchId)))) throw new ClientError('invalid-room-response');
  const occupied = new Set<number>(), players = new Set<string>();
  const members = value.members.map(member => {
    if (!record(member) || typeof member.playerId !== 'string' || !UUID.test(member.playerId) || players.has(member.playerId) || typeof member.displayName !== 'string'
      || member.displayName.length > 40 || !['host', 'member'].includes(String(member.role)) || typeof member.ready !== 'boolean'
      || !(member.seatIndex === null || (Number.isInteger(member.seatIndex) && Number(member.seatIndex) >= 0 && Number(member.seatIndex) < expected.max))
      || !(member.actorId === null || (typeof member.actorId === 'string' && ACTOR.test(member.actorId)))) throw new ClientError('invalid-room-response');
    if ((member.seatIndex === null) !== (member.actorId === null) || (member.seatIndex !== null && occupied.has(member.seatIndex as number))) throw new ClientError('invalid-room-response');
    players.add(member.playerId); if (member.seatIndex !== null) occupied.add(member.seatIndex as number);
    return member as unknown as RoomMember;
  });
  if (!players.has(value.hostPlayerId)) throw new ClientError('invalid-room-response');
  const rawSeats=value.seats??members.filter(member=>member.seatIndex!==null).map(member=>({seatIndex:member.seatIndex,actorId:member.actorId,kind:'human',playerId:member.playerId,displayName:member.displayName,ready:member.ready,aiLevel:null}));
  const seatIndexes=new Set<number>(),actors=new Set<string>();
  const seats=(rawSeats as unknown[]).map(seat=>{
    if(!record(seat)||!Number.isInteger(seat.seatIndex)||Number(seat.seatIndex)<0||Number(seat.seatIndex)>=expected.max||seatIndexes.has(Number(seat.seatIndex))
      ||typeof seat.actorId!=='string'||!ACTOR.test(seat.actorId)||actors.has(seat.actorId)||!['human','computer'].includes(String(seat.kind))
      ||typeof seat.displayName!=='string'||seat.displayName.length>64||typeof seat.ready!=='boolean'
      ||!(seat.kind==='human'&&typeof seat.playerId==='string'&&UUID.test(seat.playerId)&&seat.aiLevel===null&&players.has(seat.playerId)
        ||seat.kind==='computer'&&seat.playerId===null&&Number.isInteger(seat.aiLevel)&&Number(seat.aiLevel)>=1&&Number(seat.aiLevel)<=5))throw new ClientError('invalid-room-response');
    seatIndexes.add(Number(seat.seatIndex));actors.add(seat.actorId);return seat as unknown as RoomSeat;
  });
  for(const member of members)if(member.seatIndex!==null&&!seats.some(seat=>seat.seatIndex===member.seatIndex&&seat.playerId===member.playerId&&seat.actorId===member.actorId))throw new ClientError('invalid-room-response');
  return { ...(value as unknown as Omit<RoomView, 'members'|'seats'>), members, seats };
}
function parseMatches(value: unknown): ResumableMatch[] {
  if (!record(value) || !Array.isArray(value.matches) || value.matches.length > 100) throw new ClientError('invalid-match-list');
  return value.matches.map(match => {
    if (!record(match) || typeof match.matchId !== 'string' || !UUID.test(match.matchId) || typeof match.roomId !== 'string' || !UUID.test(match.roomId)
      || typeof match.gameId !== 'string' || !revision(match.revision) || !['active', 'completed', 'abandoned'].includes(String(match.lifecycle))
      || typeof match.actorId !== 'string' || !ACTOR.test(match.actorId) || typeof match.createdAt !== 'string' || !Number.isFinite(Date.parse(match.createdAt))) throw new ClientError('invalid-match-list');
    return match as unknown as ResumableMatch;
  });
}
function validProjectedMove(action: unknown): boolean {
  return record(action) && exact(action, ['from', 'to', 'capture']) && Number.isInteger(action.from) && Number(action.from) >= 0 && Number(action.from) < 64
    && Number.isInteger(action.to) && Number(action.to) >= 0 && Number(action.to) < 64
    && (action.capture === null || (Number.isInteger(action.capture) && Number(action.capture) >= 0 && Number(action.capture) < 64));
}
function chessProjection(state: Record<string, unknown>, actions: unknown[]): boolean {
  if (!Array.isArray(state.board) || state.board.length !== 64 || typeof state.turnActorId !== 'string' || !ACTOR.test(state.turnActorId) || typeof state.inCheck !== 'boolean'
    || !['playing', 'checkmate', 'stalemate', 'draw-material', 'draw-repetition', 'draw-fifty'].includes(String(state.status))
    || !(state.lastMove === null || state.lastMove === undefined || typeof state.lastMove === 'string')) return false;
  for (let index = 0; index < 64; index += 1) {
    const piece = state.board[index]; if (piece === null) continue;
    const square = `${'abcdefgh'[index % 8]}${8 - Math.floor(index / 8)}`;
    if (!record(piece) || !exact(piece, ['square', 'type', 'color']) || piece.square !== square || !['p', 'n', 'b', 'r', 'q', 'k'].includes(String(piece.type)) || !['w', 'b'].includes(String(piece.color))) return false;
  }
  return actions.every(action => record(action) && exact(action, ['from', 'to', 'promotion']) && typeof action.from === 'string' && SQUARE.test(action.from)
    && typeof action.to === 'string' && SQUARE.test(action.to) && (action.promotion === undefined || ['q', 'r', 'b', 'n'].includes(String(action.promotion))));
}
function checkersProjection(state: Record<string, unknown>, actions: unknown[]): boolean {
  if (!Array.isArray(state.board) || state.board.length !== 64 || typeof state.turnActorId !== 'string' || !ACTOR.test(state.turnActorId)
    || !(state.forcedFrom === null || (Number.isInteger(state.forcedFrom) && Number(state.forcedFrom) >= 0 && Number(state.forcedFrom) < 64))
    || !['playing', 'black-wins', 'red-wins', 'draw-repetition', 'draw-no-progress'].includes(String(state.status)) || !revision(state.completedTurns)
    || !revision(state.noProgressTurns) || !Array.isArray(state.lastTurn) || state.lastTurn.length > 12) return false;
  for (let index = 0; index < 64; index += 1) {
    const piece = state.board[index]; if (piece === null) continue;
    if (!record(piece) || !exact(piece, ['color', 'king']) || !['black', 'red'].includes(String(piece.color)) || typeof piece.king !== 'boolean'
      || (Math.floor(index / 8) + index % 8) % 2 !== 1) return false;
  }
  return state.lastTurn.every(validProjectedMove) && actions.every(validProjectedMove);
}
const CAPTURE_REGION_IDS={
  globe:[['northreach',8],['southreach',6],['westfold',7],['sunlands',7],['eastreach',12],['isleward',8]],
  archipelago:[['gale',8],['orchid',8],['lantern',8],['mangrove',8],['mirror',8],['thunder',8]],
  ringlands:[['outer-north',8],['second-ring',8],['third-ring',8],['fourth-ring',8],['inner-ring',8],['core',8]],
  'ringlands-v2':[['boreal',8],['storm',8],['dawn',8],['ember',8],['verdant',8],['moon',8]],
  'ringlands-v3':[['veyra',20],['issara',9],['oruna',11],['keth',8]],
  'meridian-reach-v1':[['orinth',14],['edrath',22],['tala',7],['koru',5]],
  'shattered-reaches-v1':[['aurelian',12],['vesper',9],['glassmere',7],['cinder',6],['thornwake',5],['skyrend',5],['shoals',4]],
} as const;
function captureIds(mapId:keyof typeof CAPTURE_REGION_IDS):Set<string>{return new Set(CAPTURE_REGION_IDS[mapId].flatMap(([region,count])=>Array.from({length:count},(_,index)=>`${region}-${index+1}`)));}
function captureCard(value:unknown,ids:Set<string>):boolean{return record(value)&&exact(value,['id','territoryId','symbol'])&&Number.isInteger(value.id)&&Number(value.id)>=0&&Number(value.id)<50
  &&(value.territoryId===null||(typeof value.territoryId==='string'&&ids.has(value.territoryId)))&&['chevron','diamond','circle','wild'].includes(String(value.symbol));}
function captureActionHint(value:unknown,ids:Set<string>):boolean{
  if(!record(value)||typeof value.type!=='string')return false;
  const territoryIds=(items:unknown)=>Array.isArray(items)&&items.length<=48&&new Set(items).size===items.length&&items.every(id=>typeof id==='string'&&ids.has(id));
  if(value.type==='trade')return exact(value,['type','required','cardIds'])&&typeof value.required==='boolean'&&Array.isArray(value.cardIds)&&value.cardIds.length<=50&&new Set(value.cardIds).size===value.cardIds.length&&value.cardIds.every(id=>Number.isInteger(id)&&Number(id)>=0&&Number(id)<50);
  if(value.type==='begin-deploy'||value.type==='finish-deploy'||value.type==='end-attack'||value.type==='end-turn')return exact(value,['type']);
  if(value.type==='deploy')return exact(value,['type','territoryIds','remaining'])&&territoryIds(value.territoryIds)&&revision(value.remaining);
  if(value.type==='occupy')return exact(value,['type','minimum','maximum'])&&Number.isInteger(value.minimum)&&Number(value.minimum)>=1&&Number.isInteger(value.maximum)&&Number(value.maximum)>=Number(value.minimum);
  if(value.type==='fortify')return exact(value,['type','territoryIds'])&&territoryIds(value.territoryIds);
  if(value.type!=='attack'||!exact(value,['type','sources'])||!Array.isArray(value.sources)||value.sources.length>48)return false;
  return value.sources.every(source=>record(source)&&exact(source,['id','targets','maxDice'])&&typeof source.id==='string'&&ids.has(source.id)&&territoryIds(source.targets)
    &&Number.isInteger(source.maxDice)&&Number(source.maxDice)>=1&&Number(source.maxDice)<=3);
}
function captureProjection(state:Record<string,unknown>,actions:unknown[],viewerActor:string|null):boolean{
  if(!exact(state,['mapId','turnActorId','phase','reinforcements','pendingOccupation','territories','players','hand','tradeCount','turnNumber','winner','conqueredThisTurn','cardBonusAvailable'])
    ||!['globe','archipelago','ringlands','ringlands-v2','ringlands-v3','meridian-reach-v1','shattered-reaches-v1'].includes(String(state.mapId))||!(state.turnActorId===null||(typeof state.turnActorId==='string'&&ACTOR.test(state.turnActorId)))
    ||!['trade','deploy','attack','occupy','fortify','completed'].includes(String(state.phase))||!revision(state.reinforcements)||!revision(state.tradeCount)||!revision(state.turnNumber)
    ||typeof state.conqueredThisTurn!=='boolean'||typeof state.cardBonusAvailable!=='boolean'||!(state.winner===null||(typeof state.winner==='string'&&ACTOR.test(state.winner)))||!record(state.territories)
    ||Object.keys(state.territories).length!==48||!Array.isArray(state.players)||state.players.length<2||state.players.length>8||!Array.isArray(state.hand)||state.hand.length>50)return false;
  const mapId=state.mapId as keyof typeof CAPTURE_REGION_IDS,ids=captureIds(mapId);
  if(new Set(Object.keys(state.territories)).size!==ids.size||Object.keys(state.territories).some(id=>!ids.has(id)))return false;
  if(!(state.pendingOccupation===null||(record(state.pendingOccupation)&&exact(state.pendingOccupation,['from','to','minimum','maximum'])
    &&typeof state.pendingOccupation.from==='string'&&ids.has(state.pendingOccupation.from)&&typeof state.pendingOccupation.to==='string'&&ids.has(state.pendingOccupation.to)
    &&Number.isInteger(state.pendingOccupation.minimum)&&Number(state.pendingOccupation.minimum)>=1&&Number.isInteger(state.pendingOccupation.maximum)
    &&Number(state.pendingOccupation.maximum)>=Number(state.pendingOccupation.minimum))))return false;
  const actors=new Set<string>(),stats=new Map<string,{territoryCount:number;troopCount:number;cardCount:number}>();
  for(const player of state.players){if(!record(player)||!exact(player,['actorId','eliminated','territoryCount','troopCount','cardCount'])||typeof player.actorId!=='string'||!ACTOR.test(player.actorId)||actors.has(player.actorId)
    ||typeof player.eliminated!=='boolean'||![player.territoryCount,player.troopCount,player.cardCount].every(value=>Number.isInteger(value)&&Number(value)>=0))return false;
    actors.add(player.actorId);stats.set(player.actorId,{territoryCount:Number(player.territoryCount),troopCount:Number(player.troopCount),cardCount:Number(player.cardCount)});}
  const observed=new Map([...actors].map(actor=>[actor,{territoryCount:0,troopCount:0}]));
  for(const [id,territory] of Object.entries(state.territories)){const pendingDestination=state.phase==='occupy'&&record(state.pendingOccupation)&&state.pendingOccupation.to===id;
    if(!ids.has(id)||!record(territory)||!exact(territory,['owner','troops'])||typeof territory.owner!=='string'
    ||(!actors.has(territory.owner)&&territory.owner!=='neutral-buffer')||!Number.isInteger(territory.troops)||Number(territory.troops)<(pendingDestination?0:1)||(Number(territory.troops)===0&&!pendingDestination))return false;
    const current=observed.get(territory.owner);if(current){current.territoryCount+=1;current.troopCount+=Number(territory.troops);}}
  for(const actor of actors){const publicStats=stats.get(actor)!,actual=observed.get(actor)!;if(publicStats.territoryCount!==actual.territoryCount||publicStats.troopCount!==actual.troopCount)return false;}
  if((state.turnActorId!==null&&!actors.has(String(state.turnActorId)))||(state.winner!==null&&!actors.has(String(state.winner))))return false;
  if(!state.hand.every(card=>captureCard(card,ids))||new Set((state.hand as Array<{id:number}>).map(card=>card.id)).size!==state.hand.length)return false;
  if(viewerActor!==null&&stats.get(viewerActor)?.cardCount!==state.hand.length)return false;
  return actions.every(action=>captureActionHint(action,ids)&&isJson(action));
}
function parseMatch(value: unknown, expectedMatchId: string, expectedGame: SupportedGameId): MatchView {
  if (!record(value) || value.matchId !== expectedMatchId || !UUID.test(expectedMatchId) || typeof value.roomId !== 'string' || !UUID.test(value.roomId) || value.gameId !== expectedGame || !revision(value.revision)
    || !['active', 'completed', 'abandoned'].includes(String(value.lifecycle)) || !record(value.viewer) || !['actor', 'spectator'].includes(String(value.viewer.kind))
    || (value.viewer.kind === 'actor' && (typeof value.viewer.actorId !== 'string' || !ACTOR.test(value.viewer.actorId))) || !record(value.state) || !record(value.phase)
    || typeof value.phase.id !== 'string' || !strings(value.phase.eligibleActors) || !strings(value.phase.pendingActors) || !Array.isArray(value.availableActions)
    || value.availableActions.length > 256 || !Array.isArray(value.events) || value.events.length > 256 || !record(value.reconciliation)
    || !revision(value.reconciliation.requestedRevision) || value.reconciliation.currentRevision !== value.revision
    || typeof value.reconciliation.completeEventWindow !== 'boolean' || !isJson(value.outcome) || !validControls(value.controls, value.viewer, value.lifecycle)) throw new ClientError('invalid-match-response');
  if(!(value.computerTurn===undefined||value.computerTurn===null||(record(value.computerTurn)&&exact(value.computerTurn,['actorId','level'])&&typeof value.computerTurn.actorId==='string'
    &&ACTOR.test(value.computerTurn.actorId)&&Number.isInteger(value.computerTurn.level)&&Number(value.computerTurn.level)>=1&&Number(value.computerTurn.level)<=5)))throw new ClientError('invalid-match-response');
  if (expectedGame === 'chess.casual.v1') { if (value.phase.id !== 'move' || !chessProjection(value.state, value.availableActions)) throw new ClientError('invalid-match-response'); }
  else if(expectedGame==='checkers.american.v1'){if (!['move', 'forced-continuation'].includes(value.phase.id) || !checkersProjection(value.state, value.availableActions)) throw new ClientError('invalid-match-response');}
  else if(value.phase.id!==(value.state as Record<string,unknown>).phase||!captureProjection(value.state,value.availableActions,value.viewer.kind==='actor'?String(value.viewer.actorId):null))throw new ClientError('invalid-match-response');
  if ((value.viewer.kind === 'spectator' || value.lifecycle !== 'active') && value.availableActions.length) throw new ClientError('invalid-match-response');
  for (const item of value.events) if (!record(item) || !revision(item.revision) || Number(item.revision) > Number(value.revision) || !Number.isInteger(item.ordinal) || Number(item.ordinal) < 0 || !isJson(item.event)) throw new ClientError('invalid-match-response');
  const actorId = value.viewer.kind === 'actor' ? String(value.viewer.actorId) : null, turnActor = value.state.turnActorId;
  if (value.availableActions.length && (actorId === null || actorId !== turnActor || !value.phase.eligibleActors.includes(actorId))) throw new ClientError('invalid-match-response');
  return value as unknown as MatchView;
}

const LIFECYCLE_ACTIONS: readonly LifecycleActionType[] = [
  'resign', 'draw.offer', 'draw.accept', 'draw.decline',
  'rematch.offer', 'rematch.accept', 'rematch.decline',
];
function validControls(value: unknown, viewer: Record<string, unknown>, lifecycle: unknown): boolean {
  if (!record(value) || Object.keys(value).length !== 4 || !exact(value, ['drawOffer', 'rematchOffer', 'rematchMatchId', 'available'])
    || !(value.rematchMatchId === null || (typeof value.rematchMatchId === 'string' && UUID.test(value.rematchMatchId)))
    || !Array.isArray(value.available) || value.available.length > LIFECYCLE_ACTIONS.length
    || value.available.some(item => typeof item !== 'string' || !LIFECYCLE_ACTIONS.includes(item as LifecycleActionType))
    || new Set(value.available).size !== value.available.length) return false;
  if (!(value.drawOffer === null || (record(value.drawOffer) && exact(value.drawOffer, ['actorId'])
    && typeof value.drawOffer.actorId === 'string' && ACTOR.test(value.drawOffer.actorId)))) return false;
  if (!(value.rematchOffer === null || (record(value.rematchOffer) && exact(value.rematchOffer, ['actorId', 'swapSeats'])
    && typeof value.rematchOffer.actorId === 'string' && ACTOR.test(value.rematchOffer.actorId) && typeof value.rematchOffer.swapSeats === 'boolean'))) return false;
  if (viewer.kind !== 'actor' && value.available.length) return false;
  const available = value.available as LifecycleActionType[];
  if (lifecycle === 'active' && (value.rematchOffer !== null || value.rematchMatchId !== null
    || available.some(item => item.startsWith('rematch.')))) return false;
  if (lifecycle !== 'active' && (value.drawOffer !== null
    || available.some(item => item === 'resign' || item.startsWith('draw.')))) return false;
  return true;
}
function publicMessage(error: unknown): string {
  const code = error instanceof ClientError ? error.code : 'network-unavailable';
  return ({ 'invalid-server-address': 'Enter a valid local server address and port.', 'invalid-certificate-pin': 'The server certificate PIN is not valid.',
    'server-identity-mismatch': 'This server does not match the certificate identity you entered.', 'game-not-supported': 'This server does not offer this game.',
    'game-update-required': 'This server uses a game version this app cannot safely play.', 'pairing-required': 'Enter the one-time pairing code shown by the server operator.',
    'authentication-required': 'Pair this device again.', 'invalid-pairing-code': 'That pairing code was not accepted.',
    'origin-forbidden': 'This app origin is not allowed by the server.', 'rate-limited': 'Too many requests. Wait a moment and try again.',
    'invalid-match-response': 'The server returned an unsafe game position. This match was not opened.' } as Record<string, string>)[code]
    ?? 'The local server is unavailable. Your offline games are safe.';
}

interface OperationContext { readonly generation: number; readonly transport: RequestTransport; readonly connection: ServerConnection; vaultKey: string | null; credentials: StoredCredentials | null }

export class LanMultiplayerClient {
  #snapshot: ClientSnapshot = INITIAL;
  #listeners = new Set<() => void>();
  #context: OperationContext | null = null;
  #generation = 0;
  #navigation = 0;
  #pollTimer: ReturnType<typeof setTimeout> | null = null;
  #pollInFlight = false;
  #paused = false;
  #pendingByMatch = new Map<string, PendingCommand>();
  #pendingLeaveByRoom = new Map<string, string>();
  #deliveryOwners = new Map<string, symbol>();
  constructor(readonly createTransport: (connection: ServerConnection) => RequestTransport, readonly vault: CredentialVault,
    readonly commandId: () => string = () => { const randomUUID = globalThis.crypto?.randomUUID?.bind(globalThis.crypto); return `cmd_${randomUUID ? randomUUID().replaceAll('-', '_') : `${Date.now()}_${Math.random().toString(36).slice(2)}`}`; }, readonly pollMs = 2_500) {}
  getSnapshot = (): ClientSnapshot => this.#snapshot;
  subscribe = (listener: () => void): (() => void) => { this.#listeners.add(listener); return () => this.#listeners.delete(listener); };
  #publish(patch: Partial<ClientSnapshot>): void { this.#snapshot = { ...this.#snapshot, ...patch }; this.#listeners.forEach(listener => listener()); }
  #assert(context: OperationContext, allowPaused = false): void { if (this.#context !== context || context.generation !== this.#generation || (!allowPaused && this.#paused)) throw new ClientError('stale-operation'); }
  #assertView(context: OperationContext, navigation: number, stage?: ClientSnapshot['stage'], id?: string): void {
    this.#assert(context);
    if (navigation !== this.#navigation || (stage && this.#snapshot.stage !== stage) || (stage === 'match' && id && this.#snapshot.match?.matchId !== id)
      || (stage === 'lobby' && id && this.#snapshot.room?.id !== id)) throw new ClientError('stale-operation');
  }
  async #requestOnce(context: OperationContext, method: 'GET' | 'POST' | 'PUT', path: string, body: unknown, token?: string): Promise<TransportResponse> {
    this.#assert(context);
    const response = await context.transport.request({ method, path, ...(body === undefined ? {} : { body }), ...(token ? { token } : {}) });
    this.#assert(context); return response;
  }
  #body(response: TransportResponse): unknown {
    if (response.status < 200 || response.status >= 300) {
      const code = record(response.body) && record(response.body.error) && typeof response.body.error.code === 'string' ? response.body.error.code : `http-${response.status}`;
      throw new ClientError(code, response.status);
    }
    return response.body;
  }
  async #resumeCredentials(context: OperationContext, previous: StoredCredentials): Promise<StoredCredentials> {
    this.#assert(context); const vaultKey = context.vaultKey; if (!vaultKey) throw new ClientError('authentication-required', 401);
    const next = parseCredentials(this.#body(await this.#requestOnce(context, 'POST', '/v1/sessions/resume', { deviceCredential: previous.deviceCredential })));
    if (next.deviceCredential !== previous.deviceCredential || next.playerId !== previous.playerId) throw new ClientError('invalid-identity-response');
    this.#assert(context); await this.vault.save(vaultKey, next); this.#assert(context);
    context.credentials = next; this.#publish({ identity: { playerId: next.playerId, displayName: next.displayName } }); return next;
  }
  async #raw(context: OperationContext, method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown, authenticated = true): Promise<unknown> {
    this.#assert(context); const credentials = authenticated ? context.credentials : null;
    const first = await this.#requestOnce(context, method, path, body, credentials?.sessionToken);
    if (first.status !== 401 || !authenticated || !credentials) return this.#body(first);
    const resumed = await this.#resumeCredentials(context, credentials); this.#assert(context);
    return this.#body(await this.#requestOnce(context, method, path, body, resumed.sessionToken));
  }
  async #pair(context: OperationContext, pairingCode: string, deviceLabel: string): Promise<void> {
    this.#assert(context); const vaultKey = context.vaultKey; if (!vaultKey) throw new ClientError('network-unavailable');
    const next = parseCredentials(await this.#raw(context, 'POST', '/v1/pairings/redeem', { pairingCode, deviceLabel }, false));
    this.#assert(context); await this.vault.save(vaultKey, next); this.#assert(context);
    context.credentials = next; this.#publish({ identity: { playerId: next.playerId, displayName: next.displayName }, error: null });
  }
  async connect(connection: ServerConnection, gameId: SupportedGameId, pairingCode?: string, deviceLabel = 'Android device'): Promise<void> {
    this.#stopPolling(); this.#context?.transport.cancelAll(); this.#context = null; this.#pendingByMatch.clear(); this.#pendingLeaveByRoom.clear(); this.#paused = false;
    const generation = ++this.#generation, navigation = ++this.#navigation;
    this.#publish({ ...INITIAL, stage: 'connecting', connectivity: 'connecting', gameId });
    let context: OperationContext | null = null;
    try {
      const selected = checkedConnection(connection);
      context = { generation, transport: this.createTransport(selected), connection: selected, vaultKey: null, credentials: null }; this.#context = context;
      const identity = parseServerIdentity(await this.#raw(context, 'GET', '/v1/server', undefined, false), selected.certificatePin); requireSupported(identity, gameId);
      this.#assertView(context, navigation, 'connecting');
      const vaultKey = `${selected.host}:${selected.port}|${identity.serverId}|${identity.certificatePin}`; context.vaultKey = vaultKey;
      const storedValue = await this.vault.load(vaultKey); this.#assertView(context, navigation, 'connecting');
      const stored = storedValue ? parseCredentials(storedValue) : null;
      if (stored) {
        context.credentials = stored;
        try { await this.#resumeCredentials(context, stored); }
        catch (error) {
          if (!(error instanceof ClientError) || error.status !== 401) throw error;
          this.#assert(context); await this.vault.remove(vaultKey); this.#assert(context); context.credentials = null;
        }
      }
      this.#assertView(context, navigation, 'connecting'); this.#publish({ server: identity });
      if (!context.credentials) {
        if (!pairingCode?.trim()) { this.#publish({ stage: 'pairing-required', connectivity: 'connected', error: publicMessage(new ClientError('pairing-required')) }); return; }
        await this.#pair(context, pairingCode, deviceLabel);
      }
      this.#assert(context); await this.#refreshMatches(context, navigation, 'connecting');
    } catch (error) {
      const ownsGeneration = generation === this.#generation && ((context === null && this.#context === null) || this.#context === context);
      if (ownsGeneration && !(error instanceof ClientError && error.code === 'stale-operation')) this.#publish({ stage: 'setup', connectivity: 'offline', error: publicMessage(error) });
      if (!(error instanceof ClientError && error.code === 'stale-operation')) throw error;
    }
  }
  async pair(pairingCode: string, deviceLabel = 'Android device'): Promise<void> {
    const context = this.#context; if (!context) return; const navigation = this.#navigation;
    try { await this.#pair(context, pairingCode, deviceLabel); this.#assertView(context, navigation, 'pairing-required'); await this.#refreshMatches(context, navigation, 'pairing-required'); }
    catch (error) { if (this.#context === context && navigation === this.#navigation) this.#publish({ error: publicMessage(error) }); if (!(error instanceof ClientError && error.code === 'stale-operation')) throw error; }
  }
  async #refreshMatches(context: OperationContext, navigation: number, stage: ClientSnapshot['stage']): Promise<void> {
    const matches = parseMatches(await this.#raw(context, 'GET', '/v1/matches')); this.#assertView(context, navigation, stage); const gameId = this.#snapshot.gameId;
    this.#publish({ stage: 'home', connectivity: 'connected', matches: gameId ? matches.filter(match => match.gameId === gameId) : matches, room: null, roomCode: null, match: null, pending: null, notice: null, error: null });
  }
  async refreshMatches(): Promise<void> { const context = this.#context; if (!context) return; const navigation = ++this.#navigation; await this.#refreshMatches(context, navigation, this.#snapshot.stage); }
  async createRoom(settings:Json={}): Promise<void> {
    const context = this.#context, gameId = this.#snapshot.gameId; if (!context || !gameId) return; const navigation = ++this.#navigation;
    if(!isJson(settings))throw new ClientError('invalid-room-response');
    const value = await this.#raw(context, 'POST', '/v1/rooms', { gameId, settings }); this.#assertView(context, navigation, 'home');
    if (!record(value) || typeof value.roomCode !== 'string' || !/^[A-HJ-NP-Z2-9]{10}$/.test(value.roomCode)) throw new ClientError('invalid-room-response');
    const room = parseRoom(value.room, gameId); this.#publish({ stage: 'lobby', room, roomCode: value.roomCode, error: null, notice: 'Room created. Share the room code with the other player.' }); this.#schedulePoll();
  }
  async joinRoom(roomCode: string): Promise<void> {
    const context = this.#context, gameId = this.#snapshot.gameId; if (!context || !gameId) return; const navigation = ++this.#navigation;
    const room = parseRoom(await this.#raw(context, 'POST', '/v1/rooms/join', { roomCode }), gameId); this.#assertView(context, navigation, 'home');
    this.#pendingLeaveByRoom.delete(room.id);
    this.#publish({ stage: 'lobby', room, roomCode: null, error: null, notice: 'Joined the room. Choose a seat when you are ready.' }); this.#schedulePoll();
  }
  async #updateRoom(context: OperationContext, navigation: number, roomId: string, method: 'GET' | 'PUT', path: string, body?: unknown): Promise<void> {
    const gameId = this.#snapshot.gameId; if (!gameId) return; const room = parseRoom(await this.#raw(context, method, path, body), gameId);
    this.#assertView(context, navigation, 'lobby', roomId); this.#publish({ room, connectivity: 'connected', error: null });
    if (room.matchId) await this.#openMatch(context, navigation, room.matchId, 'lobby');
  }
  async claimSeat(index: number): Promise<void> {
    const context = this.#context, room = this.#snapshot.room; if (!context || !room) return; const navigation = ++this.#navigation;
    try { await this.#updateRoom(context, navigation, room.id, 'PUT', `/v1/rooms/${room.id}/seats/${index}`); }
    finally { if (this.#context === context && this.#navigation === navigation && this.#snapshot.stage === 'lobby') this.#schedulePoll(); }
  }
  async setReady(ready: boolean): Promise<void> {
    const context = this.#context, room = this.#snapshot.room; if (!context || !room) return; const navigation = ++this.#navigation;
    try { await this.#updateRoom(context, navigation, room.id, 'PUT', `/v1/rooms/${room.id}/readiness`, { ready }); }
    finally { if (this.#context === context && this.#navigation === navigation && this.#snapshot.stage === 'lobby') this.#schedulePoll(); }
  }
  async setComputerSeat(index:number,level:1|2|3|4|5|null):Promise<void>{
    const context=this.#context,room=this.#snapshot.room;if(!context||!room)return;const navigation=++this.#navigation;
    try{await this.#updateRoom(context,navigation,room.id,'PUT',`/v1/rooms/${room.id}/computers/${index}`,{level});}
    finally{if(this.#context===context&&this.#navigation===navigation&&this.#snapshot.stage==='lobby')this.#schedulePoll();}
  }
  async startMatch(): Promise<void> {
    const context = this.#context, room = this.#snapshot.room; if (!context || !room) return; const navigation = ++this.#navigation;
    try {
      const value = await this.#raw(context, 'POST', `/v1/rooms/${room.id}/start`); this.#assertView(context, navigation, 'lobby', room.id);
      if (!record(value) || typeof value.matchId !== 'string' || !UUID.test(value.matchId)) throw new ClientError('invalid-match-response');
      await this.#openMatch(context, navigation, value.matchId, 'lobby');
    } finally { if (this.#context === context && this.#navigation === navigation && this.#snapshot.stage === 'lobby') this.#schedulePoll(); }
  }
  async leaveRoom(): Promise<void> {
    const context = this.#context, stage = this.#snapshot.stage;
    const roomId = stage === 'lobby' ? this.#snapshot.room?.id : stage === 'match' ? this.#snapshot.match?.roomId : null;
    if (!context || !roomId || (stage !== 'lobby' && stage !== 'match') || this.#snapshot.pending) return;
    const navigation = ++this.#navigation;
    const commandId = this.#pendingLeaveByRoom.get(roomId) ?? this.commandId();
    this.#pendingLeaveByRoom.set(roomId, commandId);
    const value = await this.#raw(context, 'POST', `/v1/rooms/${roomId}/leave`, {
      protocolVersion: APP_PROTOCOL_VERSION, type: 'room.leave', roomId, commandId,
    });
    this.#assertView(context, navigation, stage, stage === 'match' ? this.#snapshot.match?.matchId : roomId);
    if (!record(value) || value.left !== true || value.roomId !== roomId
      || !['lobby', 'started', 'closed'].includes(String(value.roomStatus))
      || !(value.hostPlayerId === null || (typeof value.hostPlayerId === 'string' && UUID.test(value.hostPlayerId)))) {
      throw new ClientError('invalid-room-response');
    }
    if (this.#pendingLeaveByRoom.get(roomId) === commandId) this.#pendingLeaveByRoom.delete(roomId);
    await this.#refreshMatches(context, navigation, stage);
  }
  async #openMatch(context: OperationContext, navigation: number, matchId: string, fromStage: ClientSnapshot['stage']): Promise<void> {
    const gameId = this.#snapshot.gameId; if (!gameId) return;
    const match = parseMatch(await this.#raw(context, 'GET', `/v1/matches/${matchId}?sinceRevision=0`), matchId, gameId);
    this.#assertView(context, navigation, fromStage, fromStage === 'lobby' ? this.#snapshot.room?.id : undefined);
    const pending = this.#pendingByMatch.get(matchId) ?? null;
    this.#publish({ stage: 'match', match, room: null, roomCode: null, connectivity: 'connected', pending, notice: pending ? 'An earlier request still needs confirmation. Retry it safely.' : null, error: null }); this.#schedulePoll();
  }
  async openMatch(matchId: string): Promise<void> { const context = this.#context; if (!context) return; const navigation = ++this.#navigation; await this.#openMatch(context, navigation, matchId, this.#snapshot.stage); }
  async #reconcile(context: OperationContext, navigation: number, matchId: string, resolution?: { commandId: string; minimumRevision: number }): Promise<void> {
    const current = this.#snapshot.match, gameId = this.#snapshot.gameId; if (!current || current.matchId !== matchId || !gameId) return;
    const match = parseMatch(await this.#raw(context, 'GET', `/v1/matches/${matchId}?sinceRevision=${current.revision}`), matchId, gameId);
    this.#assertView(context, navigation, 'match', matchId);
    const latestRevision = this.#snapshot.match?.revision ?? 0;
    let pending = this.#snapshot.pending;
    if (resolution && pending?.commandId === resolution.commandId && latestRevision >= resolution.minimumRevision) { this.#pendingByMatch.delete(matchId); pending = null; }
    if (match.revision < latestRevision) {
      if (pending !== this.#snapshot.pending) this.#publish({ pending, connectivity: 'connected', error: null, notice: 'Confirmation received. The server-confirmed match is current.' });
      return;
    }
    const gap = match.revision > current.revision + 1 || !match.reconciliation.completeEventWindow;
    if (resolution && pending?.commandId === resolution.commandId && match.revision >= resolution.minimumRevision) { this.#pendingByMatch.delete(matchId); pending = null; }
    this.#publish({ match, pending, connectivity: 'connected', error: null, notice: gap ? 'The latest authoritative position was restored after missed updates.' : pending ? this.#snapshot.notice : resolution ? 'The authoritative position is up to date.' : null });
  }
  async reconcile(): Promise<void> {
    const context = this.#context, match = this.#snapshot.match; if (!context || !match) return; const navigation = this.#navigation;
    try { await this.#reconcile(context, navigation, match.matchId); }
    catch (error) { try { this.#assertView(context, navigation, 'match', match.matchId); this.#publish({ connectivity: 'reconnecting', error: publicMessage(error) }); } catch { return; } throw error; }
  }
  async sendAction(action: PendingCommand['action']): Promise<void> {
    const context = this.#context, match = this.#snapshot.match; if (!context || !match || this.#snapshot.pending || match.lifecycle !== 'active') return;
    const pending: PendingCommand = { commandId: this.commandId(), commandType: 'game.action', matchId: match.matchId, expectedRevision: match.revision, action: { ...action }, state: 'sending' };
    await this.#sendPending(context, pending, 'Waiting for the server to confirm this move.');
  }
  async sendLifecycle(action: LifecycleAction): Promise<void> {
    const context = this.#context, match = this.#snapshot.match;
    if (!context || !match || this.#snapshot.pending || !match.controls.available.includes(action.type)) return;
    const pending: PendingCommand = { commandId: this.commandId(), commandType: 'match.lifecycle', matchId: match.matchId, expectedRevision: match.revision, action: { ...action }, state: 'sending' };
    await this.#sendPending(context, pending, 'Waiting for the server to confirm this match decision.');
  }
  async advanceComputers():Promise<void>{
    const context=this.#context,match=this.#snapshot.match;if(!context||!match||this.#snapshot.pending||match.lifecycle!=='active')return;
    const pending:PendingCommand={commandId:this.commandId(),commandType:'match.computers.advance',matchId:match.matchId,expectedRevision:match.revision,action:{type:'advance'},state:'sending'};
    await this.#sendPending(context,pending,'Waiting for the server to finish bounded computer work.');
  }
  async #sendPending(context: OperationContext, pending: PendingCommand, notice: string): Promise<void> {
    const owner = Symbol(pending.commandId); this.#deliveryOwners.set(pending.matchId, owner);
    this.#pendingByMatch.set(pending.matchId, pending); this.#publish({ pending, error: null, notice }); await this.#deliver(context, this.#navigation, pending, owner);
  }
  async retryPending(): Promise<void> {
    const context = this.#context, pending = this.#snapshot.pending;
    if (!context || !pending || pending.state !== 'uncertain' || pending.matchId !== this.#snapshot.match?.matchId || this.#deliveryOwners.has(pending.matchId)) return;
    const owner = Symbol(pending.commandId), sending = { ...pending, state: 'sending' as const };
    this.#deliveryOwners.set(pending.matchId, owner); this.#pendingByMatch.set(pending.matchId, sending); this.#publish({ pending: sending, error: null });
    await this.#deliver(context, this.#navigation, sending, owner);
  }
  async #deliver(context: OperationContext, navigation: number, pending: PendingCommand, owner: symbol): Promise<void> {
    try {
      const path = pending.commandType === 'game.action' ? 'actions' : pending.commandType==='match.lifecycle'?'commands':'computers/advance';
      const requestBody=pending.commandType==='match.computers.advance'
        ?{protocolVersion:APP_PROTOCOL_VERSION,type:pending.commandType,matchId:pending.matchId,commandId:pending.commandId,expectedRevision:pending.expectedRevision}
        :{protocolVersion: APP_PROTOCOL_VERSION, type: pending.commandType, matchId: pending.matchId, commandId: pending.commandId, expectedRevision: pending.expectedRevision, action: pending.action};
      const body = await this.#raw(context, 'POST', `/v1/matches/${pending.matchId}/${path}`, requestBody);
      this.#assertView(context, navigation, 'match', pending.matchId);
      if (this.#deliveryOwners.get(pending.matchId) !== owner || this.#snapshot.pending?.commandId !== pending.commandId) return;
      if (!record(body) || body.commandId !== pending.commandId || !['accepted', 'rejected'].includes(String(body.status))) throw new ClientError('invalid-command-response');
      if(pending.commandType==='match.computers.advance'&&body.status==='accepted'
        &&(!Number.isInteger(body.actions)||Number(body.actions)<1||Number(body.actions)>64||typeof body.complete!=='boolean'))throw new ClientError('invalid-command-response');
      const minimumRevision = body.status === 'accepted' && revision(body.revision) ? body.revision : body.status === 'rejected' && revision(body.currentRevision) ? body.currentRevision : null;
      if (minimumRevision === null) throw new ClientError('invalid-command-response');
      const reconciling = { ...pending, state: 'reconciling' as const }; this.#pendingByMatch.set(pending.matchId, reconciling);
      this.#publish({ pending: reconciling, notice: body.status === 'accepted' ? (pending.commandType === 'game.action' ? 'Move confirmed.' : pending.commandType==='match.lifecycle'?'Match decision confirmed.':'Computer work confirmed.') : 'The server refused that request. Restoring the current match.' });
      await this.#reconcile(context, navigation, pending.matchId, { commandId: pending.commandId, minimumRevision });
    } catch {
      try { this.#assertView(context, navigation, 'match', pending.matchId); } catch { return; }
      const current = this.#snapshot.pending; if (this.#deliveryOwners.get(pending.matchId) !== owner || current?.commandId !== pending.commandId) return;
      const uncertain = { ...pending, state: 'uncertain' as const }; this.#pendingByMatch.set(pending.matchId, uncertain);
      this.#publish({ pending: uncertain, connectivity: 'reconnecting', error: 'The result is uncertain. Reconnect or retry the same request safely.' });
    } finally { if (this.#deliveryOwners.get(pending.matchId) === owner) this.#deliveryOwners.delete(pending.matchId); }
  }
  pause(): void {
    if (this.#paused) return; this.#paused = true; this.#generation += 1; if (this.#context) this.#context = { ...this.#context, generation: this.#generation };
    this.#context?.transport.cancelAll(); this.#deliveryOwners.clear(); this.#stopPolling(); const pending = this.#snapshot.pending ? { ...this.#snapshot.pending, state: 'uncertain' as const } : null;
    if (pending) this.#pendingByMatch.set(pending.matchId, pending); this.#publish({ connectivity: 'paused', pending, notice: 'Local network play is paused. The match stays on the server.' });
  }
  async resume(): Promise<void> {
    if (!this.#paused || !this.#context) return; this.#paused = false; const context = this.#context, navigation = this.#navigation; this.#publish({ connectivity: 'reconnecting', error: null });
    try {
      if (this.#snapshot.stage === 'match' && this.#snapshot.match) { const matchId = this.#snapshot.match.matchId; await this.#reconcile(context, navigation, matchId); this.#assertView(context, navigation, 'match', matchId); if (this.#snapshot.pending) await this.retryPending(); }
      else if (this.#snapshot.stage === 'lobby' && this.#snapshot.room) await this.#updateRoom(context, navigation, this.#snapshot.room.id, 'GET', `/v1/rooms/${this.#snapshot.room.id}`);
      else if (context.credentials) await this.#refreshMatches(context, navigation, this.#snapshot.stage);
      this.#schedulePoll();
    } catch { /* visible reconnect state retains explicit retry */ }
  }
  async reconnect(): Promise<void> {
    if (this.#paused) { await this.resume(); return; }
    const context = this.#context, navigation = this.#navigation; if (!context) return;
    this.#publish({ connectivity: 'reconnecting', error: null });
    try {
      if (this.#snapshot.stage === 'match' && this.#snapshot.match) {
        const matchId = this.#snapshot.match.matchId; await this.#reconcile(context, navigation, matchId);
        this.#assertView(context, navigation, 'match', matchId); if (this.#snapshot.pending?.state === 'uncertain') await this.retryPending();
      } else if (this.#snapshot.stage === 'lobby' && this.#snapshot.room) {
        await this.#updateRoom(context, navigation, this.#snapshot.room.id, 'GET', `/v1/rooms/${this.#snapshot.room.id}`);
      } else if (context.credentials) await this.#refreshMatches(context, navigation, this.#snapshot.stage);
      this.#schedulePoll();
    } catch (error) {
      try { this.#assert(context); this.#publish({ connectivity: 'reconnecting', error: publicMessage(error) }); } catch { /* stale reconnect */ }
    }
  }
  async selectGame(gameId: SupportedGameId): Promise<void> {
    if (this.#snapshot.gameId === gameId) return;
    const context = this.#context, identity = this.#snapshot.server;
    if (identity) requireSupported(identity, gameId);
    this.#stopPolling(); this.#navigation += 1; context?.transport.cancelAll(); this.#deliveryOwners.clear();
    for (const [matchId, pending] of this.#pendingByMatch) if (pending.state !== 'uncertain') this.#pendingByMatch.set(matchId, { ...pending, state: 'uncertain' });
    const navigation = this.#navigation;
    this.#publish({ gameId, stage: context?.credentials ? 'home' : identity ? 'pairing-required' : 'setup', room: null, roomCode: null, match: null, pending: null, matches: [], notice: null, error: null });
    if (context?.credentials) await this.#refreshMatches(context, navigation, 'home');
  }
  leaveScreen(): void {
    this.#stopPolling(); this.#navigation += 1; this.#deliveryOwners.clear(); this.#context?.transport.cancelAll();
    for (const [matchId, pending] of this.#pendingByMatch) if (pending.state !== 'uncertain') this.#pendingByMatch.set(matchId, { ...pending, state: 'uncertain' });
    this.#publish({ stage: this.#context?.credentials ? 'home' : 'setup', room: null, roomCode: null, match: null, pending: null, notice: 'You left the screen without resigning. The server keeps the match available.', error: null });
  }
  changeServer(): void {
    this.#stopPolling(); this.#navigation += 1; this.#generation += 1; const old = this.#context; this.#context = null; old?.transport.cancelAll();
    this.#pendingByMatch.clear(); this.#pendingLeaveByRoom.clear(); this.#deliveryOwners.clear(); this.#paused = false; this.#snapshot = INITIAL; this.#listeners.forEach(listener => listener());
  }
  #schedulePoll(): void { this.#stopPolling(); if (!this.#paused) this.#pollTimer = setTimeout(() => void this.#runPoll(), this.pollMs); }
  async #runPoll(): Promise<void> {
    this.#pollTimer = null; if (this.#pollInFlight || this.#paused) { this.#schedulePoll(); return; }
    const context = this.#context; if (!context) return; const navigation = this.#navigation, stage = this.#snapshot.stage;
    const id = stage === 'match' ? this.#snapshot.match?.matchId : stage === 'lobby' ? this.#snapshot.room?.id : null; if (!id) return;
    this.#pollInFlight = true;
    try { if (stage === 'match') await this.#reconcile(context, navigation, id); else await this.#updateRoom(context, navigation, id, 'GET', `/v1/rooms/${id}`); }
    catch (error) { try { this.#assertView(context, navigation, stage, id); this.#publish({ connectivity: 'reconnecting', error: publicMessage(error) }); } catch { /* stale poll */ } }
    finally { this.#pollInFlight = false; if (this.#context === context && this.#navigation === navigation && !this.#paused && this.#snapshot.stage === stage) this.#schedulePoll(); }
  }
  #stopPolling(): void { if (this.#pollTimer) clearTimeout(this.#pollTimer); this.#pollTimer = null; }
}

export function createMemoryVault(): CredentialVault {
  const values = new Map<string, StoredCredentials>();
  return { async load(key) { return values.get(key) ?? null; }, async save(key, value) { values.set(key, { ...value }); }, async remove(key) { values.delete(key); } };
}
