import { validateBattleshipProjection, type BattleshipProjection } from '@little-game-hub/game-battleship';
import type { PendingCommandJournalScope, PendingCommandStore } from './pendingStore.js';
export { createMemoryPendingCommandStore } from './pendingStore.js';
export type { PendingCommandJournalScope, PendingCommandStore } from './pendingStore.js';

export const APP_PROTOCOL_VERSION = 3 as const;
const CAPTURE_EARTH_CAPABILITY = 'capture-earth-classic-v1';
const CAPTURE_EARTH_MAP_ID = 'earth-classic-v1';
const CAPTURE_SHATTERED_MAP_ID = 'shattered-reaches-v2';
const CAPTURE_SHATTERED_CAPABILITY = 'capture-shattered-reaches-v2';
const CAPTURE_COMMANDERS_CAPABILITY = 'capture-commanders-v1';
const CAPTURE_COMMANDERS_SUPPORT = 'commanders-v1';
const CAPTURE_CLASSIC_SETUP_CAPABILITY = 'capture-classic-setup-v1';
const CAPTURE_CLASSIC_SETUP_SUPPORT = 'classic-setup-v1';
const CAPTURE_TACTICAL_CAPABILITY = 'capture-tactical-deck-v1';
const CAPTURE_TACTICAL_SUPPORT = 'tactical-deck-v1';
const CAPTURE_CAPITAL_CAPABILITY='capture-capital-cities-v1';
const CAPTURE_CAPITAL_SUPPORT='capital-cities-v1';
const CAPTURE_MARCH_CAPABILITY='capture-forced-march-v1';
const CAPTURE_MARCH_SUPPORT='forced-march-v1';
const MAX_REVISION = 2_147_483_647;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ACTOR = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const ACTION_TYPE = /^[a-z][a-z0-9._-]{0,63}$/;
const SQUARE = /^[a-h][1-8]$/;

export const SUPPORTED_GAMES = {
  'battleship.naval.v1': { title: 'Battleship', moduleVersion: '1.0.0', rulesVersion: 'naval-1', stateSchemaVersion: '1', playerCount:{min:2,max:2}, capabilities: ['battleship-grid-v1','battleship-quick-fleet-v1','private-fleets','computer-seats','module-resignation'] },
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
export interface CredentialVault { load(key: string): Promise<StoredCredentials | null>; save(key: string, credentials: StoredCredentials): Promise<void>; remove(key: string): Promise<void>; removeIfMatches?(key: string, deviceCredential: string): Promise<void> }
export interface ServerGameManifest { readonly gameId: string; readonly moduleVersion: string; readonly rulesVersion: string; readonly stateSchemaVersion: string; readonly playerCount: { readonly min: number; readonly max: number }; readonly spectatorPolicy: string; readonly clientCapabilities: readonly string[] }
export interface ServerIdentity { readonly protocolVersion: typeof APP_PROTOCOL_VERSION; readonly serverId: string; readonly serverName: string; readonly certificatePin: string; readonly games: readonly ServerGameManifest[]; readonly pairingApproval?: boolean }
export interface RoomMember { readonly playerId: string; readonly displayName: string; readonly role: 'host' | 'member' | 'viewer'; readonly ready: boolean; readonly seatIndex: number | null; readonly actorId: string | null }
export interface RoomSeat { readonly seatIndex:number; readonly actorId:string; readonly kind:'human'|'computer'; readonly playerId:string|null; readonly displayName:string; readonly ready:boolean; readonly aiLevel:1|2|3|4|5|null }
export interface RoomView { readonly id: string; readonly gameId: string; readonly status: 'lobby' | 'started' | 'closed'; readonly hostPlayerId: string; readonly members: readonly RoomMember[]; readonly seats:readonly RoomSeat[]; readonly minSeats: number; readonly maxSeats: number; readonly matchId?: string }
export interface DiscoveryCursor { readonly createdAt: string; readonly id: string }
export interface ResumableRoom { readonly role: RoomMember['role']; readonly roomId: string; readonly gameId: string; readonly status: 'lobby' | 'started'; readonly createdAt: string; readonly matchId?: string }
export interface ResumableMatch { readonly matchId: string; readonly roomId: string; readonly gameId: string; readonly revision: number; readonly lifecycle: 'active' | 'completed' | 'abandoned'; readonly actorId: string; readonly createdAt: string }
export interface MatchView {
  readonly matchId: string; readonly roomId: string; readonly gameId: SupportedGameId; readonly revision: number; readonly lifecycle: 'active' | 'completed' | 'abandoned';
  readonly viewer: { readonly kind: 'actor'; readonly actorId: string } | { readonly kind: 'spectator' };
  readonly state: Json; readonly phase: { readonly id: string; readonly eligibleActors: readonly string[]; readonly pendingActors: readonly string[] };
  readonly availableActions: readonly Json[]; readonly outcome: Json; readonly computerTurn?:null|{readonly actorId:string;readonly level:1|2|3|4|5};
  readonly controls: { readonly drawOffer: null | { readonly actorId: string; readonly acceptedActorIds?: readonly string[]; readonly requiredActorIds?: readonly string[] }; readonly rematchOffer: null | { readonly actorId: string; readonly swapSeats: boolean; readonly acceptedActorIds?: readonly string[]; readonly requiredActorIds?: readonly string[] }; readonly drawUnavailableReason?: 'computer-participants'; readonly rematchUnavailableReason?: 'participant-unavailable'; readonly rematchCanSwapSeats?: boolean; readonly rematchMatchId: string | null; readonly available: readonly LifecycleActionType[] };
  readonly events: readonly { readonly revision: number; readonly ordinal: number; readonly event: Json }[];
  readonly captureHistory?: { readonly events: readonly { readonly revision: number; readonly ordinal: number; readonly event: Json }[]; readonly truncated: boolean };
  readonly reconciliation: { readonly requestedRevision: number; readonly currentRevision: number; readonly completeEventWindow: boolean };
}
export type LifecycleActionType = 'resign' | 'draw.offer' | 'draw.accept' | 'draw.decline' | 'rematch.offer' | 'rematch.accept' | 'rematch.decline';
export type LifecycleAction = { readonly type: Exclude<LifecycleActionType, 'rematch.offer'> } | { readonly type: 'rematch.offer'; readonly swapSeats: boolean };
export interface PendingCommand { readonly commandId: string; readonly commandType: 'game.action' | 'match.lifecycle' | 'match.computers.advance'; readonly matchId: string; readonly expectedRevision: number; readonly action: { readonly type: string; readonly [key: string]: Json }; readonly state: 'sending' | 'uncertain' | 'reconciling' }
export interface PairingRequestView { readonly requestId: string; readonly comparisonCode: string; readonly displayName: string; readonly deviceLabel: string; readonly expiresAt: string; readonly status: 'pending' | 'approved' | 'denied' | 'cancelled' | 'completed' }
interface PendingPairingRequest extends PairingRequestView { readonly requestProof: string }
export interface ClientSnapshot {
  readonly stage: 'setup' | 'connecting' | 'pairing-required' | 'pairing-pending' | 'home' | 'lobby' | 'match'; readonly connectivity: 'offline' | 'connecting' | 'connected' | 'reconnecting' | 'paused';
  readonly connection: ServerConnection | null; readonly gameId: SupportedGameId | null; readonly server: ServerIdentity | null; readonly identity: { readonly playerId: string; readonly displayName: string } | null;
  readonly matches: readonly ResumableMatch[]; readonly matchesNextCursor: DiscoveryCursor | null; readonly rooms: readonly ResumableRoom[]; readonly roomsNextCursor: DiscoveryCursor | null; readonly room: RoomView | null; readonly roomCode: string | null; readonly match: MatchView | null;
  readonly pairingRequest: PairingRequestView | null; readonly pending: PendingCommand | null; readonly notice: string | null; readonly error: string | null;
}
export class ClientError extends Error { constructor(readonly code: string, readonly status = 0) { super(code); this.name = 'ClientError'; } }

const INITIAL: ClientSnapshot = { stage: 'setup', connectivity: 'offline', connection: null, gameId: null, server: null, identity: null, matches: [], matchesNextCursor: null, rooms: [], roomsNextCursor: null, room: null, roomCode: null, match: null, pairingRequest: null, pending: null, notice: null, error: null };
function record(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function exact(value: Record<string, unknown>, keys: readonly string[]): boolean { return Object.keys(value).every(key => keys.includes(key)); }
function strings(value: unknown): value is string[] { return Array.isArray(value) && value.length <= 16 && value.every(item => typeof item === 'string' && ACTOR.test(item)); }
function boundedInteger(value: unknown, minimum: number, maximum: number): boolean { return Number.isSafeInteger(value) && Number(value) >= minimum && Number(value) <= maximum; }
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
interface PendingCommandJournalEntry {
  readonly schemaVersion: 1;
  readonly serverId: string;
  readonly certificatePin: string;
  readonly endpointHost: string;
  readonly endpointPort: number;
  readonly playerId: string;
  readonly gameId: SupportedGameId;
  readonly matchId: string;
  readonly commandId: string;
  readonly commandType: PendingCommand['commandType'];
  readonly expectedRevision: number;
  readonly action: PendingCommand['action'];
}
const JOURNAL_KEYS = ['schemaVersion','serverId','certificatePin','endpointHost','endpointPort','playerId','gameId','matchId','commandId','commandType','expectedRevision','action'] as const;
function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    const unit = value.charCodeAt(index);
    if (unit <= 0x7f) bytes += 1;
    else if (unit <= 0x7ff) bytes += 2;
    else if (unit >= 0xd800 && unit <= 0xdbff && index + 1 < value.length
      && value.charCodeAt(index + 1) >= 0xdc00 && value.charCodeAt(index + 1) <= 0xdfff) { bytes += 4; index += 1; }
    else bytes += 3;
  }
  return bytes;
}
function jsonClone<T>(value: T): T {
  const encoded = JSON.stringify(value);
  if (typeof encoded !== 'string') throw new ClientError('pending-command-storage-invalid');
  return JSON.parse(encoded) as T;
}
function parsePendingJournalEntry(value: unknown, scope: PendingCommandJournalScope, gameId: SupportedGameId): PendingCommandJournalEntry {
  if (!record(value) || Object.keys(value).length !== JOURNAL_KEYS.length || !exact(value, JOURNAL_KEYS)
    || value.schemaVersion !== 1 || value.serverId !== scope.serverId || value.certificatePin !== scope.certificatePin
    || value.endpointHost !== scope.endpointHost || value.endpointPort !== scope.endpointPort
    || value.playerId !== scope.playerId || value.gameId !== gameId || typeof value.matchId !== 'string' || !UUID.test(value.matchId)
    || typeof value.commandId !== 'string' || !ACTOR.test(value.commandId)
    || !['game.action','match.lifecycle','match.computers.advance'].includes(String(value.commandType))
    || !revision(value.expectedRevision) || !record(value.action) || typeof value.action.type !== 'string' || !ACTION_TYPE.test(value.action.type)
    || !isJson(value.action)) throw new ClientError('pending-command-storage-invalid');
  const encoded = JSON.stringify(value);
  if (utf8ByteLength(encoded) > 16_384) throw new ClientError('pending-command-storage-invalid');
  return value as unknown as PendingCommandJournalEntry;
}
function pendingJournalEntry(scope: PendingCommandJournalScope, gameId: SupportedGameId, pending: PendingCommand): PendingCommandJournalEntry {
  return {
    schemaVersion: 1, ...scope, gameId, matchId: pending.matchId, commandId: pending.commandId,
    commandType: pending.commandType, expectedRevision: pending.expectedRevision, action: jsonClone(pending.action),
  };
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
  if (record(body) && body.protocolVersion !== APP_PROTOCOL_VERSION) throw new ClientError('server-update-required');
  if (!record(body) || typeof body.serverId !== 'string' || !/^lgh_[A-Za-z0-9_-]{43}$/.test(body.serverId)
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
  if (body.pairingApproval !== undefined && typeof body.pairingApproval !== 'boolean') throw new ClientError('invalid-server-capabilities');
  return { protocolVersion: APP_PROTOCOL_VERSION, serverId: body.serverId, serverName: body.serverName, certificatePin: expectedPin, games, ...(body.pairingApproval === true ? {pairingApproval: true} : {}) };
}
function parsePairingRequest(body: unknown, secret: boolean): PairingRequestView | PendingPairingRequest {
  const keys = ['requestId', 'comparisonCode', 'displayName', 'deviceLabel', 'expiresAt', 'status', ...(secret ? ['requestProof'] : [])];
  if (!record(body) || Object.keys(body).length !== keys.length || !exact(body, keys)
    || typeof body.requestId !== 'string' || !UUID.test(body.requestId)
    || typeof body.comparisonCode !== 'string' || !/^\d{6}$/.test(body.comparisonCode)
    || typeof body.displayName !== 'string' || !body.displayName.trim() || body.displayName.length > 40 || /\p{C}/u.test(body.displayName) || body.displayName !== body.displayName.normalize('NFKC').trim().replace(/\s+/gu, ' ')
    || typeof body.deviceLabel !== 'string' || !body.deviceLabel.trim() || body.deviceLabel.length > 64 || /\p{C}/u.test(body.deviceLabel) || body.deviceLabel !== body.deviceLabel.normalize('NFKC').trim().replace(/\s+/gu, ' ')
    || typeof body.expiresAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(body.expiresAt)
    || !Number.isFinite(Date.parse(body.expiresAt)) || new Date(body.expiresAt).toISOString() !== body.expiresAt
    || !['pending', 'approved', 'denied', 'cancelled', 'completed'].includes(String(body.status))
    || secret && (body.status !== 'pending' || typeof body.requestProof !== 'string' || !/^req_[A-Za-z0-9_-]{43}$/.test(body.requestProof))) throw new ClientError('invalid-pairing-request-response');
  // Reconstruct public data; never copy a proof into the observable snapshot.
  const view: PairingRequestView = {requestId: body.requestId, comparisonCode: body.comparisonCode, displayName: body.displayName, deviceLabel: body.deviceLabel, expiresAt: body.expiresAt, status: body.status as PairingRequestView['status']};
  return secret ? {...view, requestProof: body.requestProof as string} : view;
}
function publicPairingRequest(request: PairingRequestView): PairingRequestView {
  return {requestId: request.requestId, comparisonCode: request.comparisonCode, displayName: request.displayName, deviceLabel: request.deviceLabel, expiresAt: request.expiresAt, status: request.status};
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
      || member.displayName.length > 40 || !['host', 'member', 'viewer'].includes(String(member.role)) || typeof member.ready !== 'boolean'
      || !(member.seatIndex === null || (Number.isInteger(member.seatIndex) && Number(member.seatIndex) >= 0 && Number(member.seatIndex) < expected.max))
      || !(member.actorId === null || (typeof member.actorId === 'string' && ACTOR.test(member.actorId)))) throw new ClientError('invalid-room-response');
    if (member.role === 'viewer' && (member.ready || member.seatIndex !== null || member.actorId !== null)) throw new ClientError('invalid-room-response');
    if ((member.seatIndex === null) !== (member.actorId === null) || (member.seatIndex !== null && occupied.has(member.seatIndex as number))) throw new ClientError('invalid-room-response');
    players.add(member.playerId); if (member.seatIndex !== null) occupied.add(member.seatIndex as number);
    return member as unknown as RoomMember;
  });
  const hosts = members.filter(member => member.role === 'host');
  if (hosts.length > 1 || hosts.some(member => member.playerId !== value.hostPlayerId) || value.status !== 'closed' && hosts.length !== 1) throw new ClientError('invalid-room-response');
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
  for(const seat of seats)if(seat.kind==='human'&&!members.some(member=>member.role!=='viewer'&&member.playerId===seat.playerId&&member.seatIndex===seat.seatIndex&&member.actorId===seat.actorId))throw new ClientError('invalid-room-response');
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
function parseCursor(value: unknown): DiscoveryCursor | null {
  if (value === undefined || value === null) return null;
  if (!record(value) || !exact(value, ['createdAt', 'id']) || typeof value.createdAt !== 'string'
    || !Number.isFinite(Date.parse(value.createdAt)) || typeof value.id !== 'string' || !UUID.test(value.id)) throw new ClientError('invalid-discovery-cursor');
  return { createdAt: value.createdAt, id: value.id };
}
function cursorPath(path: string, cursor: DiscoveryCursor | null): string {
  return cursor ? `${path}?beforeCreatedAt=${encodeURIComponent(cursor.createdAt)}&beforeId=${encodeURIComponent(cursor.id)}` : path;
}
function parseRooms(value: unknown): ResumableRoom[] {
  if (!record(value) || !Array.isArray(value.rooms) || value.rooms.length > 100) throw new ClientError('invalid-room-list');
  return value.rooms.map(room => {
    if (!record(room) || typeof room.roomId !== 'string' || !UUID.test(room.roomId) || typeof room.gameId !== 'string'
      || !['host', 'member', 'viewer'].includes(String(room.role)) || !['lobby', 'started'].includes(String(room.status)) || typeof room.createdAt !== 'string' || !Number.isFinite(Date.parse(room.createdAt))
      || !(room.matchId === undefined || (typeof room.matchId === 'string' && UUID.test(room.matchId)))) throw new ClientError('invalid-room-list');
    return room as unknown as ResumableRoom;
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
// Keep this lightweight transport allowlist independent of the rendering geometry.
// The engine/client parity test checks its complete canonical territory set.
const CLASSIC_EARTH_IDS=["alaska","northwest-territory","greenland","alberta","ontario","quebec","western-united-states","eastern-united-states","central-america","venezuela","peru","brazil","argentina","iceland","scandinavia","great-britain","northern-europe","western-europe","southern-europe","ukraine","north-africa","egypt","east-africa","congo","south-africa","madagascar","ural","siberia","yakutsk","kamchatka","irkutsk","mongolia","japan","afghanistan","china","middle-east","india","siam","indonesia","new-guinea","western-australia","eastern-australia"] as const;
function captureIds(mapId:string):Set<string>|null{
  if(mapId==='earth-classic-v1')return new Set(CLASSIC_EARTH_IDS);
  if(mapId===CAPTURE_SHATTERED_MAP_ID)return new Set(Array.from({length:59},(_,index)=>String(index+1)));
  if(!Object.prototype.hasOwnProperty.call(CAPTURE_REGION_IDS,mapId))return null;
  return new Set(CAPTURE_REGION_IDS[mapId as keyof typeof CAPTURE_REGION_IDS].flatMap(([region,count])=>Array.from({length:count},(_,index)=>`${region}-${index+1}`)));
}
function captureCard(value:unknown,ids:Set<string>):boolean{return record(value)&&exact(value,['id','territoryId','symbol'])&&Number.isInteger(value.id)&&Number(value.id)>=0&&Number(value.id)<ids.size+2
  &&(value.territoryId===null||(typeof value.territoryId==='string'&&ids.has(value.territoryId)))&&['chevron','diamond','circle','wild'].includes(String(value.symbol));}
const TACTICAL_TYPES=['fortress','critical-hit','impervious-defense','ambush','reinforce','forced-march'];
function tacticalCard(value:unknown, maximum=64):boolean{return record(value)&&exact(value,['id','type'])&&boundedInteger(value.id,0,maximum)&&value.type===TACTICAL_TYPES[Number(value.id)<10?0:Number(value.id)<25?1:Number(value.id)<35?2:Number(value.id)<45?3:Number(value.id)<55?4:5];}
function tacticalIds(value:unknown):value is number[]{return Array.isArray(value)&&value.length<=65&&new Set(value).size===value.length&&value.every(id=>boundedInteger(id,0,64));}
function captureActionHint(value:unknown,ids:Set<string>):boolean{
  if(!record(value)||typeof value.type!=='string')return false;
  const territoryIds=(items:unknown)=>Array.isArray(items)&&items.length<=ids.size&&new Set(items).size===items.length&&items.every(id=>typeof id==='string'&&ids.has(id));
  if(value.type==='place-capital')return exact(value,['type','territoryIds'])&&territoryIds(value.territoryIds);
  if(value.type==='forced-march')return exact(value,['type','cardIds','sources'])&&tacticalIds(value.cardIds)&&Array.isArray(value.sources)&&value.sources.length<=ids.size&&value.sources.every(source=>record(source)&&exact(source,['id','targets'])&&typeof source.id==='string'&&ids.has(source.id)&&territoryIds(source.targets));
  if(value.type==='place-fortress')return exact(value,['type','cardIds','territoryIds'])&&tacticalIds(value.cardIds)&&territoryIds(value.territoryIds);
  if(value.type==='defend')return exact(value,['type','cardIds'])&&tacticalIds(value.cardIds);
  if(value.type==='trade')return exact(value,['type','required','cardIds'])&&typeof value.required==='boolean'&&Array.isArray(value.cardIds)&&value.cardIds.length<=ids.size+2&&new Set(value.cardIds).size===value.cardIds.length&&value.cardIds.every(id=>Number.isInteger(id)&&Number(id)>=0&&Number(id)<ids.size+2);
  if(value.type==='begin-deploy'||value.type==='finish-deploy'||value.type==='end-attack'||value.type==='end-turn')return exact(value,['type']);
  if(value.type==='claim-territory'||value.type==='reinforce-start')return exact(value,['type','territoryIds','remaining'])&&territoryIds(value.territoryIds)&&boundedInteger(value.remaining,1,1_000_000);
  if(value.type==='place-commander')return exact(value,['type','territoryIds','remaining'])&&territoryIds(value.territoryIds)&&boundedInteger(value.remaining,1,2);
  if(value.type==='deploy')return exact(value,['type','territoryIds','remaining'])&&territoryIds(value.territoryIds)&&boundedInteger(value.remaining,0,1_000_000);
  if(value.type==='occupy')return exact(value,['type','minimum','maximum'])&&boundedInteger(value.minimum,1,1_000_000)&&boundedInteger(value.maximum,Number(value.minimum),1_000_000);
  if(value.type==='fortify')return exact(value,['type','territoryIds'])&&territoryIds(value.territoryIds);
  if(value.type!=='attack'||!exact(value,['type','sources'])||!Array.isArray(value.sources)||value.sources.length>ids.size)return false;
  return value.sources.every(source=>record(source)&&exact(source,['id','targets','maxDice'])&&typeof source.id==='string'&&ids.has(source.id)&&territoryIds(source.targets)
    &&Number.isInteger(source.maxDice)&&Number(source.maxDice)>=1&&Number(source.maxDice)<=3);
}
function captureProjection(state:Record<string,unknown>,actions:unknown[],viewerActor:string|null):boolean{
  const ids=typeof state.mapId==='string'?captureIds(state.mapId):null;if(!ids)return false;
  const optionalFields=['customRules','commanderPlacementRemaining','initialTroopsRemaining','tacticalHand','pendingBattle','capitals','tacticalDeckVersion','forcedMarchUsedThisTurn'].filter(key=>key in state);
  const tactical=record(state.customRules)&&state.customRules.tacticalDeck===true;
  const capitals=record(state.customRules)&&state.customRules.capitalCities===true;
  const deckSize=state.tacticalDeckVersion===2?65:55;
  if(state.tacticalDeckVersion!==undefined&&(!tactical||state.tacticalDeckVersion!==2))return false;
  if(state.forcedMarchUsedThisTurn!==undefined&&(!tactical||state.tacticalDeckVersion!==2||typeof state.forcedMarchUsedThisTurn!=='boolean'))return false;
  if(state.phase==='capital-setup'&&!capitals)return false;
  const commanders=record(state.customRules)&&state.customRules.commanders===true;
  const classic=record(state.customRules)&&state.customRules.classicSetup===true,initialPhase=['setup-claim','setup-reinforce'].includes(String(state.phase));
  if(initialPhase&&(!classic||!record(state.initialTroopsRemaining)))return false;
  if(state.initialTroopsRemaining!==undefined&&!initialPhase)return false;
  if(state.customRules!==undefined&&(!record(state.customRules)||!exact(state.customRules,['commanders',...('classicSetup' in state.customRules?['classicSetup']:[]),...('tacticalDeck' in state.customRules?['tacticalDeck']:[]),...('capitalCities' in state.customRules?['capitalCities']:[])])||typeof state.customRules.commanders!=='boolean'||('classicSetup' in state.customRules&&typeof state.customRules.classicSetup!=='boolean')||('tacticalDeck' in state.customRules&&typeof state.customRules.tacticalDeck!=='boolean')||('capitalCities' in state.customRules&&typeof state.customRules.capitalCities!=='boolean')))return false;
  if(state.commanderPlacementRemaining!==undefined&&(!commanders||!boundedInteger(state.commanderPlacementRemaining,1,2)||!['commander-setup','commander-replace'].includes(String(state.phase))))return false;
  if(['commander-setup','commander-replace'].includes(String(state.phase))&&(!commanders||state.commanderPlacementRemaining===undefined))return false;
  if(!exact(state,[...optionalFields,'mapId','turnActorId','phase','reinforcements','pendingOccupation','territories','players','hand','tradeCount','turnNumber','winner','conqueredThisTurn','cardBonusAvailable'])
    ||!(state.turnActorId===null||(typeof state.turnActorId==='string'&&ACTOR.test(state.turnActorId)))
    ||!['trade','deploy','attack','occupy','fortify','completed','commander-setup','commander-replace','setup-claim','setup-reinforce','defend','capital-setup'].includes(String(state.phase))||!boundedInteger(state.reinforcements,0,1_000_000)||!boundedInteger(state.tradeCount,0,1_000_000)||!boundedInteger(state.turnNumber,1,Number.MAX_SAFE_INTEGER)
    ||typeof state.conqueredThisTurn!=='boolean'||typeof state.cardBonusAvailable!=='boolean'||!(state.winner===null||(typeof state.winner==='string'&&ACTOR.test(state.winner)))||!record(state.territories)
    ||Object.keys(state.territories).length!==ids.size||!Array.isArray(state.players)||state.players.length<2||state.players.length>8||!Array.isArray(state.hand)||state.hand.length>ids.size+2)return false;
  if(new Set(Object.keys(state.territories)).size!==ids.size||Object.keys(state.territories).some(id=>!ids.has(id)))return false;
  if(!(state.pendingOccupation===null||(record(state.pendingOccupation)&&exact(state.pendingOccupation,['from','to','minimum','maximum'])
    &&typeof state.pendingOccupation.from==='string'&&ids.has(state.pendingOccupation.from)&&typeof state.pendingOccupation.to==='string'&&ids.has(state.pendingOccupation.to)
    &&boundedInteger(state.pendingOccupation.minimum,1,1_000_000)
    &&boundedInteger(state.pendingOccupation.maximum,Number(state.pendingOccupation.minimum),1_000_000))))return false;
  const actors=new Set<string>(),stats=new Map<string,{territoryCount:number;troopCount:number;cardCount:number}>();
  for(const player of state.players){if(!record(player)||!exact(player,['actorId','eliminated','territoryCount','troopCount','cardCount',...('tacticalCardCount' in player?['tacticalCardCount']:[])])||(tactical? !boundedInteger(player.tacticalCardCount,0,deckSize):player.tacticalCardCount!==undefined)||typeof player.actorId!=='string'||!ACTOR.test(player.actorId)||actors.has(player.actorId)
    ||typeof player.eliminated!=='boolean'||!boundedInteger(player.territoryCount,0,ids.size)||!boundedInteger(player.troopCount,0,ids.size*1_000_000)||!boundedInteger(player.cardCount,0,ids.size+2))return false;
    actors.add(player.actorId);stats.set(player.actorId,{territoryCount:Number(player.territoryCount),troopCount:Number(player.troopCount),cardCount:Number(player.cardCount)});}
  if(state.initialTroopsRemaining!==undefined&&(!record(state.initialTroopsRemaining)||Object.keys(state.initialTroopsRemaining).length!==actors.size||Object.entries(state.initialTroopsRemaining).some(([actor,n])=>!actors.has(actor)||!boundedInteger(n,0,1_000_000))))return false;
  if(capitals){if(!record(state.capitals)||Object.entries(state.capitals).some(([actor,id])=>!actors.has(actor)||typeof id!=='string'||!ids.has(id))||new Set(Object.values(state.capitals)).size!==Object.keys(state.capitals).length)return false;}else if(state.capitals!==undefined)return false;
  const observed=new Map([...actors].map(actor=>[actor,{territoryCount:0,troopCount:0}]));
  const commanderCounts=new Map<string,number>();
  for(const [id,territory] of Object.entries(state.territories)){const pendingDestination=state.phase==='occupy'&&record(state.pendingOccupation)&&state.pendingOccupation.to===id;
    const unclaimed=record(territory)&&territory.owner==='unclaimed'&&state.phase==='setup-claim'&&classic;
    if(!ids.has(id)||!record(territory)||!exact(territory,['owner','troops',...('commander' in territory?['commander']:[]),...('fortress' in territory?['fortress']:[])])||(territory.fortress!==undefined&&(!tactical||!boundedInteger(territory.fortress,0,9)||(territory.owner==='unclaimed'||territory.owner==='neutral-buffer')))||(territory.commander!==undefined&&(territory.commander!==true||!commanders||(territory.owner==='neutral-buffer'||territory.owner==='unclaimed')))||typeof territory.owner!=='string'
    ||(!actors.has(territory.owner)&&territory.owner!=='neutral-buffer'&&!unclaimed)||!boundedInteger(territory.troops,pendingDestination||unclaimed?0:1,1_000_000)||(Number(territory.troops)===0&&!pendingDestination&&!unclaimed)||(unclaimed&&territory.troops!==0))return false;
    if(territory.commander===true){const count=(commanderCounts.get(territory.owner)??0)+1;if(count>2||Number(territory.troops)===0)return false;commanderCounts.set(territory.owner,count);}
    const current=observed.get(territory.owner);if(current){current.territoryCount+=1;current.troopCount+=Number(territory.troops);}}
  for(const actor of actors){const publicStats=stats.get(actor)!,actual=observed.get(actor)!;if(publicStats.territoryCount!==actual.territoryCount||publicStats.troopCount!==actual.troopCount)return false;}
  if((state.turnActorId!==null&&!actors.has(String(state.turnActorId)))||(state.winner!==null&&!actors.has(String(state.winner))))return false;
  if(!state.hand.every(card=>captureCard(card,ids))||new Set((state.hand as Array<{id:number}>).map(card=>card.id)).size!==state.hand.length)return false;
  if(viewerActor===null&&state.hand.length!==0)return false;
  if(viewerActor!==null&&stats.get(viewerActor)?.cardCount!==state.hand.length)return false;
  if(tactical){
    if(!Array.isArray(state.tacticalHand)||state.tacticalHand.length>deckSize||!state.tacticalHand.every(card=>tacticalCard(card,deckSize-1))||new Set(state.tacticalHand.map(card=>(card as {id:number}).id)).size!==state.tacticalHand.length)return false;
    if(viewerActor===null&&state.tacticalHand.length!==0)return false;
    if(viewerActor!==null&&(state.players as Array<Record<string,unknown>>).find(p=>p.actorId===viewerActor)?.tacticalCardCount!==state.tacticalHand.length)return false;
    const fortresses=Object.values(state.territories).filter(t=>record(t)&&t.fortress!==undefined).map(t=>(t as Record<string,unknown>).fortress);
    if(new Set(fortresses).size!==fortresses.length||state.tacticalHand.some(card=>fortresses.includes((card as {id:number}).id)))return false;
  }else if(state.tacticalHand!==undefined||state.pendingBattle!==undefined||state.phase==='defend')return false;
  if(state.phase==='defend'){
    const b=state.pendingBattle;
    if(!tactical||!record(b)||!exact(b,['attackerId','defenderId','from','to','dice','attackerCardTypes'])||typeof b.attackerId!=='string'||typeof b.defenderId!=='string'||!actors.has(b.attackerId)||!actors.has(b.defenderId)||b.attackerId===b.defenderId||state.turnActorId!==b.defenderId||typeof b.from!=='string'||typeof b.to!=='string'||!ids.has(b.from)||!ids.has(b.to)||b.from===b.to||!boundedInteger(b.dice,1,3)||!Array.isArray(b.attackerCardTypes)||b.attackerCardTypes.some(t=>!['critical-hit','ambush'].includes(String(t)))||new Set(b.attackerCardTypes).size!==b.attackerCardTypes.length)return false;
    const from=state.territories[b.from],to=state.territories[b.to];
    if(!record(from)||!record(to)||from.owner!==b.attackerId||to.owner!==b.defenderId||Number(from.troops)<=Number(b.dice))return false;
  }else if(state.pendingBattle!==undefined)return false;
  return actions.every(action=>captureActionHint(action,ids)&&isJson(action));
}
function hasOnlyExactKeys(value:Record<string,unknown>,keys:readonly string[]):boolean{
  return Object.keys(value).length===keys.length&&exact(value,keys);
}
function battleshipProjection(state:Record<string,unknown>,actions:unknown[],viewerActor:string|null,eligibleActors:readonly string[]):boolean{
  const validated=validateBattleshipProjection(state);
  if(!validated.valid||validated.state.viewerActorId!==viewerActor)return false;
  const projection=validated.state as BattleshipProjection;
  if(viewerActor===null)return actions.length===0;
  const eligible=eligibleActors.includes(viewerActor);
  if(projection.phase==='setup'){
    const player=projection.players.find(item=>item.actorId===viewerActor);
    if(!player||player.ready||!eligible)return actions.length===0;
    if(actions.length!==1||!record(actions[0])||!hasOnlyExactKeys(actions[0],['type','boardSize','ships','orientations'])
      ||actions[0].type!=='place_fleet'||actions[0].boardSize!==projection.rules.boardSize
      ||!Array.isArray(actions[0].ships)||actions[0].ships.length!==projection.rules.ships.length
      ||!actions[0].ships.every((ship,index)=>record(ship)&&hasOnlyExactKeys(ship,['id','length'])
        &&ship.id===projection.rules.ships[index]?.id&&ship.length===projection.rules.ships[index]?.length)
      ||!Array.isArray(actions[0].orientations)||actions[0].orientations.length!==2
      ||actions[0].orientations[0]!=='horizontal'||actions[0].orientations[1]!=='vertical')return false;
    return true;
  }
  if(projection.phase==='combat'){
    if(projection.turnActorId!==viewerActor||!eligible)return actions.length===0;
    if(actions.length!==1||!record(actions[0])||!hasOnlyExactKeys(actions[0],['type','boardSize','targetable'])
      ||actions[0].type!=='fire'||actions[0].boardSize!==projection.rules.boardSize||!Array.isArray(actions[0].targetable))return false;
    const own=projection.players.find(player=>player.actorId===viewerActor);
    if(!own)return false;
    const fired=new Set(own.shots.map(shot=>shot.row*projection.rules.boardSize+shot.col));
    const expected=Array.from({length:projection.rules.boardSize**2},(_,index)=>index).filter(index=>!fired.has(index));
    return actions[0].targetable.length===expected.length&&actions[0].targetable.every((value,index)=>value===expected[index]);
  }
  return actions.length===0;
}
function parseMatch(value: unknown, expectedMatchId: string, expectedGame: SupportedGameId): MatchView {
  if (!record(value) || value.matchId !== expectedMatchId || !UUID.test(expectedMatchId) || typeof value.roomId !== 'string' || !UUID.test(value.roomId) || value.gameId !== expectedGame || !revision(value.revision)
    || !['active', 'completed', 'abandoned'].includes(String(value.lifecycle)) || !record(value.viewer) || !['actor', 'spectator'].includes(String(value.viewer.kind))
    || !exact(value.viewer, value.viewer.kind === 'actor' ? ['kind', 'actorId'] : ['kind'])
    || (value.viewer.kind === 'actor' && (typeof value.viewer.actorId !== 'string' || !ACTOR.test(value.viewer.actorId))) || !record(value.state) || !record(value.phase)
    || typeof value.phase.id !== 'string' || !strings(value.phase.eligibleActors) || !strings(value.phase.pendingActors) || !Array.isArray(value.availableActions)
    || value.availableActions.length > 256 || !Array.isArray(value.events) || value.events.length > 256 || !record(value.reconciliation)
    || !revision(value.reconciliation.requestedRevision) || value.reconciliation.currentRevision !== value.revision
    || typeof value.reconciliation.completeEventWindow !== 'boolean' || !isJson(value.outcome) || !validControls(value.controls, value.viewer, value.lifecycle)) throw new ClientError('invalid-match-response');
  if(!(value.computerTurn===undefined||value.computerTurn===null||(record(value.computerTurn)&&exact(value.computerTurn,['actorId','level'])&&typeof value.computerTurn.actorId==='string'
    &&ACTOR.test(value.computerTurn.actorId)&&Number.isInteger(value.computerTurn.level)&&Number(value.computerTurn.level)>=1&&Number(value.computerTurn.level)<=5)))throw new ClientError('invalid-match-response');
  const gamePhase = expectedGame === 'chess.casual.v1' ? value.phase.id === 'move'
    : expectedGame === 'checkers.american.v1' ? ['move', 'forced-continuation'].includes(value.phase.id) : value.phase.id === value.state.phase;
  const terminal = value.lifecycle !== 'active';
  // New servers separate terminal coordinator state from the frozen game state.
  // Older servers exposed the last game phase: accept it, then normalize below.
  if ((!terminal && !gamePhase) || (terminal && (value.phase.id === value.lifecycle
    ? value.phase.eligibleActors.length > 0 || value.phase.pendingActors.length > 0 : !gamePhase))) throw new ClientError('invalid-match-response');
  if (expectedGame === 'chess.casual.v1') { if (!chessProjection(value.state, value.availableActions)) throw new ClientError('invalid-match-response'); }
  else if(expectedGame==='checkers.american.v1'){if (!checkersProjection(value.state, value.availableActions)) throw new ClientError('invalid-match-response');}
  else if(expectedGame==='capture-globe.conquest.v1'){if(!captureProjection(value.state,value.availableActions,value.viewer.kind==='actor'?String(value.viewer.actorId):null))throw new ClientError('invalid-match-response');}
  else if(!battleshipProjection(value.state,value.availableActions,value.viewer.kind==='actor'?String(value.viewer.actorId):null,value.phase.eligibleActors))throw new ClientError('invalid-match-response');
  if ((value.viewer.kind === 'spectator' || value.lifecycle !== 'active') && value.availableActions.length) throw new ClientError('invalid-match-response');
  for (const item of value.events) if (!record(item) || !revision(item.revision) || Number(item.revision) > Number(value.revision) || !Number.isInteger(item.ordinal) || Number(item.ordinal) < 0 || !isJson(item.event)) throw new ClientError('invalid-match-response');
  if (value.captureHistory !== undefined) {
    const history = value.captureHistory;
    if (expectedGame !== 'capture-globe.conquest.v1' || !record(history) || !exact(history, ['events', 'truncated'])
      || typeof history.truncated !== 'boolean' || !Array.isArray(history.events) || history.events.length > 512) throw new ClientError('invalid-match-response');
    let previousRevision = -1, previousOrdinal = -1;
    for (const item of history.events) {
      if (!record(item) || !exact(item, ['revision', 'ordinal', 'event']) || !revision(item.revision) || Number(item.revision) > Number(value.revision)
        || !Number.isSafeInteger(item.ordinal) || Number(item.ordinal) < 0 || !record(item.event) || !isJson(item.event)
        || !['turn.started', 'troops.deployed', 'battle.rolled', 'territory.occupied', 'fortified', 'troops.marched'].includes(String(item.event.type))
        || Number(item.revision) < previousRevision || Number(item.revision) === previousRevision && Number(item.ordinal) <= previousOrdinal) throw new ClientError('invalid-match-response');
      const fields = item.event.type === 'turn.started' ? ['type', 'actorId', 'turnNumber', 'reinforcements']
        : item.event.type === 'troops.deployed' ? ['type', 'actorId', 'territoryId', 'troops']
        : item.event.type === 'battle.rolled' ? ['type', 'actorId', 'from', 'to', 'attackerDice', 'defenderDice', 'attackerLosses', 'defenderLosses']
        : ['type', 'actorId', 'from', 'to', 'troops'];
      if(item.event.type==='battle.rolled'){for(const key of ['attackerCommander','defenderCommander','defenderFortress'])if(key in item.event){if(typeof item.event[key]!=='boolean')throw new ClientError('invalid-match-response');fields.push(key);}}
      if((item.event.type==='fortified'||item.event.type==='troops.marched')&&'commanderMoved' in item.event){if(typeof item.event.commanderMoved!=='boolean')throw new ClientError('invalid-match-response');fields.push('commanderMoved');}
      if (!exact(item.event, fields)) throw new ClientError('invalid-match-response');
      previousRevision = Number(item.revision); previousOrdinal = Number(item.ordinal);
    }
  }
  const actorId = value.viewer.kind === 'actor' ? String(value.viewer.actorId) : null, turnActor = value.state.turnActorId;
  if (value.availableActions.length && (actorId === null || !value.phase.eligibleActors.includes(actorId)
    || expectedGame!=='battleship.naval.v1'&&actorId!==turnActor
    || expectedGame==='battleship.naval.v1'&&value.state.phase!=='setup'&&actorId!==turnActor)) throw new ClientError('invalid-match-response');
  const parsed = value as unknown as MatchView;
  return terminal ? { ...parsed, phase: { id: parsed.lifecycle, eligibleActors: [], pendingActors: [] }, computerTurn: null } : parsed;
}

const LIFECYCLE_ACTIONS: readonly LifecycleActionType[] = [
  'resign', 'draw.offer', 'draw.accept', 'draw.decline',
  'rematch.offer', 'rematch.accept', 'rematch.decline',
];
function validOfferActors(offer: Record<string, unknown>): boolean {
  for (const field of ['acceptedActorIds', 'requiredActorIds']) {
    const ids = offer[field];
    if (ids !== undefined && (!strings(ids) || ids.length === 0 || new Set(ids).size !== ids.length || !ids.includes(String(offer.actorId)))) return false;
  }
  return !Array.isArray(offer.acceptedActorIds) || !Array.isArray(offer.requiredActorIds)
    || offer.acceptedActorIds.every(id => (offer.requiredActorIds as string[]).includes(id));
}
function validControls(value: unknown, viewer: Record<string, unknown>, lifecycle: unknown): boolean {
  if (!record(value) || !exact(value, ['drawOffer', 'rematchOffer', 'rematchMatchId', 'available', 'drawUnavailableReason', 'rematchUnavailableReason', 'rematchCanSwapSeats'])
    || !(value.drawUnavailableReason === undefined || value.drawUnavailableReason === 'computer-participants')
    || !(value.rematchUnavailableReason === undefined || value.rematchUnavailableReason === 'participant-unavailable')
    || !(value.rematchCanSwapSeats === undefined || typeof value.rematchCanSwapSeats === 'boolean')
    || !(value.rematchMatchId === null || (typeof value.rematchMatchId === 'string' && UUID.test(value.rematchMatchId)))
    || !Array.isArray(value.available) || value.available.length > LIFECYCLE_ACTIONS.length
    || value.available.some(item => typeof item !== 'string' || !LIFECYCLE_ACTIONS.includes(item as LifecycleActionType))
    || new Set(value.available).size !== value.available.length) return false;
  if (!(value.drawOffer === null || (record(value.drawOffer) && exact(value.drawOffer, ['actorId', 'acceptedActorIds', 'requiredActorIds']) && validOfferActors(value.drawOffer)
    && typeof value.drawOffer.actorId === 'string' && ACTOR.test(value.drawOffer.actorId)))) return false;
  if (!(value.rematchOffer === null || (record(value.rematchOffer) && exact(value.rematchOffer, ['actorId', 'swapSeats', 'acceptedActorIds', 'requiredActorIds']) && validOfferActors(value.rematchOffer)
    && typeof value.rematchOffer.actorId === 'string' && ACTOR.test(value.rematchOffer.actorId) && typeof value.rematchOffer.swapSeats === 'boolean'))) return false;
  if (viewer.kind !== 'actor' && (value.available.length || value.rematchCanSwapSeats === true)) return false;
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
    'saved-server-identity-mismatch': 'This address now reports a different server identity. No saved credential was sent. Check with the operator; choose Enter another server only after confirming the replacement identity and certificate PIN.',
    'server-identity-mismatch': 'This server does not match the certificate identity you entered.', 'game-not-supported': 'This server does not offer this game.',
    'game-update-required': 'This map or game version needs a matching app and server update. Your saved matches have not been changed.',
    'server-update-required': 'This app and server use different network protocol versions. Update both the app and household server to the matching release before connecting. Your saved credentials and matches have not been changed.',
    'device-revoked': 'The operator revoked this device’s pairing. Choose the server again and ask for a fresh one-time pairing code.',
    'session-revoked': 'This session was revoked. Choose the server again; ask its operator for a fresh pairing code if needed.',
    'session-expired': 'This session expired and could not be renewed. Choose the server again to reconnect securely.', 'pairing-required': 'Enter the one-time pairing code shown by the server operator.',
    'authentication-required': 'This device is no longer paired at this address. Choose the server and ask its operator for a fresh pairing code.', 'invalid-pairing-code': 'That pairing code was not accepted.',
    'pairing-code-expired': 'That pairing code expired. On the host, choose Pair phone again, then scan the new QR code or enter its manual details.',
    'pairing-cleanup-unconfirmed': 'A previous approval could not be safely cleared from this device. No saved credential was sent. Ask the host operator to review this device and check device storage before pairing again.',
    'pairing-storage-unavailable': 'Safe device storage is unavailable in this app. Use an updated app before requesting host approval.',
    'pairing-approval-unavailable': 'This host needs an update for printed QR approval. Ask its operator for a fresh one-time pairing QR instead.',
    'invalid-pairing-request': 'This approval request expired or is no longer available. Ask the host before sending a new request.',
    'invalid-pairing-request-response': 'The host returned an unexpected approval response. The request was stopped; ask the host before trying again.',
    'pairing-request-not-approved': 'This device has not been approved yet. Compare the code on the host.',
    'pairing-request-completed': 'This approval request was already used. Its result is uncertain on this device; ask the host to review it before requesting approval again.',
    'invalid-pairing-name': 'Enter your name (up to 40 characters) and a device name (up to 64 characters).',
    'pairing-code-consumed': 'That pairing code has already linked a device. On the host, choose Pair phone again for a new QR code.',
    'origin-forbidden': 'This app origin is not allowed by the server.', 'rate-limited': 'Too many requests. Wait a moment and try again.',
    'invalid-room-code': 'That room code was not accepted. Check the code with the host.',
    'room-code-unavailable': 'The server could not allocate a room code. Please try creating the room again.',
    'room-code-expired': 'That room code has expired. Ask the host for a code for a new room.',
    'rematch-unavailable': 'The rematch is not available to watch yet. Refresh this game and try again after the players start it.',
    'room-capacity-reached': 'This room has reached its member limit. Ask the host to make space or share a different room code.',
    'room-not-joinable': 'This room is no longer open for players. Use Watch room for a running game.',
    'membership-mode-conflict': 'You already joined this room in a different role. Leave the room before joining in another role.',
    'viewer-read-only': 'You are watching this room. Only players can change the game.',
    'invalid-room-response': 'The server returned an unsafe room. It was not opened.',
    'invalid-match-response': 'The server returned an unsafe game position. This match was not opened.',
    'pending-command-storage-unavailable': 'Private recovery storage is unavailable. Nothing was sent. Free secure storage or restart the app, then try again.',
    'pending-command-storage-invalid': 'A saved network request could not be verified. Nothing will be repeated automatically. Reopen the match and review its server-confirmed position.',
    'pending-command-cleanup-unavailable': 'The server confirmed this request, but private recovery cleanup failed. Retry the same request after secure storage is available; do not make a different move yet.' } as Record<string, string>)[code]
    ?? 'The local server is unavailable. Check the server is running and both devices are on the same Wi-Fi or LAN, then retry. If its address changed, choose the saved server and update its address.';
}

interface OperationContext { readonly generation: number; readonly transport: RequestTransport; readonly connection: ServerConnection; serverId: string | null; vaultKey: string | null; credentials: StoredCredentials | null }

export class LanMultiplayerClient {
  #snapshot: ClientSnapshot = INITIAL;
  #listeners = new Set<() => void>();
  #context: OperationContext | null = null;
  #generation = 0;
  #navigation = 0;
  #pollTimer: ReturnType<typeof setTimeout> | null = null;
  #pollOwner: symbol | null = null;
  #roomRead = 0;
  #recovery: { context: OperationContext; navigation: number; promise: Promise<void> } | null = null;
  #approval: {context: OperationContext; navigation: number; request: PendingPairingRequest | null; issuedCredential: {key: string; credential: string} | null; busy: boolean} | null = null;
  #approvalTimer: ReturnType<typeof setTimeout> | null = null;
  #approvalExpiryTimer: ReturnType<typeof setTimeout> | null = null;
  readonly #abandonedCredentials = new Set<string>();
  #paused = false;
  #authenticationRequired = false;
  #pendingByMatch = new Map<string, PendingCommand>();
  #pendingLeaveByRoom = new Map<string, string>();
  #deliveryOwners = new Map<string, symbol>();
  constructor(readonly createTransport: (connection: ServerConnection) => RequestTransport, readonly vault: CredentialVault,
    readonly commandId: () => string = () => { const randomUUID = globalThis.crypto?.randomUUID?.bind(globalThis.crypto); return `cmd_${randomUUID ? randomUUID().replaceAll('-', '_') : `${Date.now()}_${Math.random().toString(36).slice(2)}`}`; }, readonly pollMs = 2_500,
    readonly pendingStore: PendingCommandStore | null = null) {}
  getSnapshot = (): ClientSnapshot => this.#snapshot;
  subscribe = (listener: () => void): (() => void) => { this.#listeners.add(listener); return () => this.#listeners.delete(listener); };
  #nextNavigation(): number { this.#discardApproval(); this.#pollOwner = null; this.#recovery = null; this.#roomRead += 1; this.#stopPolling(); return ++this.#navigation; }
  #publish(patch: Partial<ClientSnapshot>): void { this.#snapshot = { ...this.#snapshot, ...patch }; this.#listeners.forEach(listener => listener()); }
  #assert(context: OperationContext, allowPaused = false): void { if (this.#context !== context || context.generation !== this.#generation || (!allowPaused && this.#paused)) throw new ClientError('stale-operation'); }
  #pendingScope(context: OperationContext): PendingCommandJournalScope {
    if (!context.serverId || !context.credentials) throw new ClientError('stale-operation');
    return {
      serverId: context.serverId, certificatePin: context.connection.certificatePin,
      endpointHost: context.connection.host, endpointPort: context.connection.port,
      playerId: context.credentials.playerId,
    };
  }
  async #restorePending(context: OperationContext, gameId: SupportedGameId): Promise<void> {
    if (!this.pendingStore) return;
    const scope = this.#pendingScope(context);
    let values: readonly unknown[];
    try { values = await this.pendingStore.load(scope); }
    catch { throw new ClientError('pending-command-storage-unavailable'); }
    this.#assert(context);
    if (!Array.isArray(values) || values.length > 16) throw new ClientError('pending-command-storage-invalid');
    const restored = new Map<string, PendingCommand>();
    for (const value of values) {
      if (record(value) && value.gameId !== gameId) continue;
      const entry = parsePendingJournalEntry(value, scope, gameId);
      if (restored.has(entry.matchId)) throw new ClientError('pending-command-storage-invalid');
      restored.set(entry.matchId, {
        commandId: entry.commandId, commandType: entry.commandType, matchId: entry.matchId,
        expectedRevision: entry.expectedRevision, action: jsonClone(entry.action), state: 'uncertain',
      });
    }
    for (const [matchId, pending] of this.#pendingByMatch) if (pending.state !== 'uncertain') {
      this.#pendingByMatch.set(matchId, { ...pending, state: 'uncertain' });
    }
    for (const [matchId, pending] of restored) this.#pendingByMatch.set(matchId, pending);
  }
  async #removePending(context: OperationContext, pending: PendingCommand): Promise<boolean> {
    if (this.pendingStore) {
      try { await this.pendingStore.remove(this.#pendingScope(context), pending.matchId, pending.commandId); }
      catch {
        const uncertain = { ...pending, state: 'uncertain' as const };
        this.#pendingByMatch.set(pending.matchId, uncertain);
        return false;
      }
      this.#assert(context);
    }
    this.#pendingByMatch.delete(pending.matchId);
    return true;
  }
  #assertView(context: OperationContext, navigation: number, stage?: ClientSnapshot['stage'], id?: string): void {
    this.#assert(context);
    if (navigation !== this.#navigation || (stage && this.#snapshot.stage !== stage) || (stage === 'match' && id && this.#snapshot.match?.matchId !== id)
      || (stage === 'lobby' && id && this.#snapshot.room?.id !== id)) throw new ClientError('stale-operation');
  }
  #reportFailure(context: OperationContext, navigation: number, error: unknown): boolean {
    if (error instanceof ClientError && error.code === 'stale-operation') return false;
    try {
      this.#assertView(context, navigation);
      const rejectedRequest = error instanceof ClientError && error.status >= 400 && error.status < 500 && error.status !== 401 && error.status !== 429;
      this.#publish({ connectivity: rejectedRequest ? 'connected' : 'reconnecting', error: publicMessage(error) }); return true;
    } catch { return false; }
  }
  async #viewerAccessEnded(context: OperationContext, navigation: number, error: unknown, requestedRoomId?: string): Promise<boolean> {
    if (!(error instanceof ClientError) || ![403, 404].includes(error.status)
      || !['membership-required', 'match-membership-required', 'match-membership-revoked', 'room-not-found', 'match-not-found'].includes(error.code)) return false;
    try { this.#assertView(context, navigation); } catch { return false; }
    const roomId = requestedRoomId ?? this.#snapshot.room?.id ?? this.#snapshot.match?.roomId;
    if (!roomId) return false;
    const member = this.#snapshot.room?.id === roomId ? this.#snapshot.room.members.find(item => item.playerId === context.credentials?.playerId) : null;
    if (member?.role !== 'viewer' && !this.#snapshot.rooms.some(room => room.roomId === roomId && room.role === 'viewer')) return false;
    const notice = 'Your viewing access to this room has ended. Ask the host for a new room code to watch another game.';
    const next = this.#nextNavigation();
    this.#publish({ stage: 'home', room: null, roomCode: null, match: null, pending: null,
      rooms: this.#snapshot.rooms.filter(room => room.roomId !== roomId), connectivity: 'connected', error: null, notice });
    try {
      await this.#refreshMatches(context, next, 'home');
      this.#assertView(context, next, 'home'); this.#publish({ notice });
    } catch (refreshError) { this.#reportFailure(context, next, refreshError); }
    finally { if (this.#context === context && this.#navigation === next) this.#schedulePoll(); }
    return true;
  }
  async #requestOnce(context: OperationContext, method: 'GET' | 'POST' | 'PUT', path: string, body: unknown, token?: string): Promise<TransportResponse> {
    this.#assert(context);
    // Negotiate per request, including saved-room resume and retried commands.
    // Legacy servers keep their exact existing URL/body contract.
    if (this.#snapshot.gameId === 'capture-globe.conquest.v1'
      && this.#snapshot.server?.games.some(game => game.gameId === 'capture-globe.conquest.v1' && game.clientCapabilities.includes(CAPTURE_EARTH_CAPABILITY))
      && /^\/v1\/(rooms|matches)(?:\/|\?|$)/.test(path)) {
      const maps = [CAPTURE_EARTH_MAP_ID];
      if (this.#snapshot.server?.games.some(game => game.gameId === 'capture-globe.conquest.v1' && game.clientCapabilities.includes(CAPTURE_SHATTERED_CAPABILITY))) maps.push(CAPTURE_SHATTERED_MAP_ID);
      if(this.#snapshot.server?.games.some(game=>game.gameId==='capture-globe.conquest.v1'&&game.clientCapabilities.includes(CAPTURE_COMMANDERS_CAPABILITY)))maps.push(CAPTURE_COMMANDERS_SUPPORT);
      if(this.#snapshot.server?.games.some(game=>game.gameId==='capture-globe.conquest.v1'&&game.clientCapabilities.includes(CAPTURE_CLASSIC_SETUP_CAPABILITY)))maps.push(CAPTURE_CLASSIC_SETUP_SUPPORT);
      if(this.#snapshot.server?.games.some(game=>game.gameId==='capture-globe.conquest.v1'&&game.clientCapabilities.includes(CAPTURE_TACTICAL_CAPABILITY)))maps.push(CAPTURE_TACTICAL_SUPPORT);
      if(this.#snapshot.server?.games.some(game=>game.gameId==='capture-globe.conquest.v1'&&game.clientCapabilities.includes(CAPTURE_CAPITAL_CAPABILITY)))maps.push(CAPTURE_CAPITAL_SUPPORT);
      if(this.#snapshot.server?.games.some(game=>game.gameId==='capture-globe.conquest.v1'&&game.clientCapabilities.includes(CAPTURE_MARCH_CAPABILITY)))maps.push(CAPTURE_MARCH_SUPPORT);
      path += `${path.includes('?') ? '&' : '?'}supportedCaptureMaps=${maps.join(',')}`;
    }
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
    let response: TransportResponse;
    try { response = await this.#requestOnce(context, 'POST', '/v1/sessions/resume', { deviceCredential: previous.deviceCredential }); this.#body(response); }
    catch (error) { if (this.#context === context && error instanceof ClientError && error.status === 401) this.#authenticationRequired = true; throw error; }
    const next = parseCredentials(response.body);
    if (next.deviceCredential !== previous.deviceCredential || next.playerId !== previous.playerId) throw new ClientError('invalid-identity-response');
    this.#assert(context); await this.vault.save(vaultKey, next); this.#assert(context);
    context.credentials = next; this.#authenticationRequired = false; this.#publish({ identity: { playerId: next.playerId, displayName: next.displayName } }); return next;
  }
  async #raw(context: OperationContext, method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown, authenticated = true, authorize?: () => void): Promise<unknown> {
    this.#assert(context); authorize?.(); const credentials = authenticated ? context.credentials : null;
    const first = await this.#requestOnce(context, method, path, body, credentials?.sessionToken);
    if (first.status !== 401 || !authenticated || !credentials) return this.#body(first);
    const resumed = await this.#resumeCredentials(context, credentials); this.#assert(context); authorize?.();
    return this.#body(await this.#requestOnce(context, method, path, body, resumed.sessionToken));
  }
  async #pair(context: OperationContext, pairingCode: string, deviceLabel: string): Promise<void> {
    this.#assert(context); const vaultKey = context.vaultKey; if (!vaultKey) throw new ClientError('network-unavailable');
    const next = parseCredentials(await this.#raw(context, 'POST', '/v1/pairings/redeem', { pairingCode, deviceLabel }, false));
    this.#assert(context); await this.vault.save(vaultKey, next); this.#assert(context);
    context.credentials = next; this.#authenticationRequired = false; this.#publish({ identity: { playerId: next.playerId, displayName: next.displayName }, error: null });
  }
  async connect(connection: ServerConnection, gameId: SupportedGameId, pairingCode?: string, deviceLabel = 'Android device', expectedServerId?: string): Promise<void> {
    this.#stopPolling(); this.#context?.transport.cancelAll(); this.#context = null; this.#pendingByMatch.clear(); this.#pendingLeaveByRoom.clear(); this.#deliveryOwners.clear(); this.#recovery = null; this.#authenticationRequired = false; this.#paused = false;
    const generation = ++this.#generation, navigation = this.#nextNavigation();
    this.#publish({ ...INITIAL, stage: 'connecting', connectivity: 'connecting', gameId });
    let context: OperationContext | null = null;
    try {
      const selected = checkedConnection(connection);
      context = { generation, transport: this.createTransport(selected), connection: selected, serverId: null, vaultKey: null, credentials: null }; this.#context = context; this.#publish({ connection: selected });
      const identity = parseServerIdentity(await this.#raw(context, 'GET', '/v1/server', undefined, false), selected.certificatePin);
      if (expectedServerId && identity.serverId !== expectedServerId) throw new ClientError('saved-server-identity-mismatch');
      requireSupported(identity, gameId);
      this.#assertView(context, navigation, 'connecting');
      // A verified TLS key/server identity owns credentials; a DHCP address is
      // only a connection hint. Identity negotiation above must precede every
      // vault read so a new pin cannot solicit another host's credential.
      const vaultKey = `server-v2|${identity.serverId}|${identity.certificatePin}`;
      const legacyKey = `${selected.host}:${selected.port}|${identity.serverId}|${identity.certificatePin}`;
      context.serverId = identity.serverId; context.vaultKey = vaultKey;
      let storedKey = vaultKey;
      let storedValue = await this.vault.load(vaultKey); this.#assertView(context, navigation, 'connecting');
      if (!storedValue) {
        storedKey = legacyKey;
        storedValue = await this.vault.load(legacyKey); this.#assertView(context, navigation, 'connecting');
      }
      const stored = storedValue ? parseCredentials(storedValue) : null;
      if (stored) {
        const blockedKey = [vaultKey, storedKey].find(key => this.#abandonedCredentials.has(`${key}\0${stored.deviceCredential}`));
        if (blockedKey) {
          if (this.vault.removeIfMatches) {
            try { await this.vault.removeIfMatches(storedKey, stored.deviceCredential); this.#abandonedCredentials.delete(`${blockedKey}\0${stored.deviceCredential}`); }
            catch { /* Keep this exact identity blocked in this running client. */ }
          }
          throw new ClientError('pairing-cleanup-unconfirmed');
        }
        context.credentials = stored;
        try {
          // Resume authenticates the legacy credential and durably saves the
          // refreshed session under the stable key before any legacy removal.
          await this.#resumeCredentials(context, stored);
          this.#assertView(context, navigation, 'connecting');
          if (storedKey !== vaultKey && this.vault.removeIfMatches) {
            try { await this.vault.removeIfMatches(storedKey, stored.deviceCredential); }
            catch { /* The authenticated stable copy is saved; retain the legacy copy if cleanup cannot be confirmed. */ }
            this.#assertView(context, navigation, 'connecting');
          }
        } catch (error) {
          if (!(error instanceof ClientError) || error.status !== 401) throw error;
          this.#assert(context);
          // Never delete a newer credential written by a concurrent operation.
          // A vault without compare/remove retains the rejected old copy; a
          // successful explicit pairing will supersede it under the stable key.
          if (this.vault.removeIfMatches) await this.vault.removeIfMatches(storedKey, stored.deviceCredential);
          this.#assert(context); context.credentials = null; this.#authenticationRequired = false;
        }
      }
      this.#assertView(context, navigation, 'connecting'); this.#publish({ server: identity });
      if (!context.credentials) {
        if (!pairingCode?.trim()) { this.#publish({ stage: 'pairing-required', connectivity: 'connected', error: identity.pairingApproval ? 'Request approval on the host, or enter a fresh one-time pairing code.' : publicMessage(new ClientError('pairing-required')) }); return; }
        await this.#pair(context, pairingCode, deviceLabel);
      }
      this.#assert(context); await this.#refreshMatches(context, navigation, 'connecting');
      try { await this.#restorePending(context, gameId); }
      catch (journalError) {
        this.#assertView(context, navigation, 'home');
        this.#publish({ error: publicMessage(journalError) });
      }
    } catch (error) {
      const ownsGeneration = generation === this.#generation && ((context === null && this.#context === null) || this.#context === context);
      if (ownsGeneration && !(error instanceof ClientError && error.code === 'stale-operation')) this.#publish({ stage: 'setup', connectivity: 'offline', error: publicMessage(error) });
      if (!(error instanceof ClientError && error.code === 'stale-operation')) throw error;
    }
  }
  #stopApprovalTimer(): void { if (this.#approvalTimer) clearTimeout(this.#approvalTimer); this.#approvalTimer = null; }
  #cancelApprovalOnServer(context: OperationContext, request: PendingPairingRequest): void {
    // Deliberately bypass operation-view assertions only for best-effort cancellation.
    // No secret in paths, query strings, diagnostics, or persistent storage.
    let cancellation: RequestTransport;
    try { cancellation = this.createTransport(context.connection); } catch { return; }
    void Promise.resolve().then(() => cancellation.request({method: 'POST', path: '/v1/pairing-requests/cancel', body: {requestId: request.requestId, requestProof: request.requestProof}})).catch(() => undefined).finally(() => { try { cancellation.cancelAll(); } catch { /* Best effort only. */ } });
  }
  #finishApproval(): void { this.#stopApprovalTimer(); if (this.#approvalExpiryTimer) clearTimeout(this.#approvalExpiryTimer); this.#approvalExpiryTimer = null; this.#approval = null; }
  #blockAbandonedCredential(key: string, credential: string): void {
    // New requests stop at the bound; never evict a blocked exact credential or block another host.
    this.#abandonedCredentials.add(`${key}\0${credential}`);
  }
  #warnUnconfirmedCleanup(context: OperationContext): void {
    const current = this.#snapshot.connection;
    if (!current || current.host !== context.connection.host || current.port !== context.connection.port || current.certificatePin !== context.connection.certificatePin || this.#snapshot.identity) return;
    const warning = 'Device-storage cleanup could not be confirmed. Ask the host operator to review the previously approved device before trying again. That exact credential is blocked in this running app.';
    if (!this.#snapshot.notice?.includes(warning)) this.#publish({notice: this.#snapshot.notice ? `${this.#snapshot.notice} ${warning}` : warning});
  }
  #discardApproval(): void {
    const previous = this.#approval; if (previous?.issuedCredential) this.#blockAbandonedCredential(previous.issuedCredential.key, previous.issuedCredential.credential); this.#finishApproval();
    if (previous?.request) this.#cancelApprovalOnServer(previous.context, previous.request);
  }
  cancelPairingRequest(): void {
    if (!this.#approval && this.#snapshot.stage !== 'pairing-pending') return;
    this.#nextNavigation(); this.#context?.transport.cancelAll();
    this.#publish({stage: this.#context ? 'pairing-required' : 'setup', pairingRequest: null, error: null, notice: 'Approval was stopped here and cleanup is being attempted. If the host already approved, ask the host operator to review this device before requesting again.'});
  }
  async requestPairingApproval(displayName: string, deviceLabel = 'Android device'): Promise<void> {
    const context = this.#context;
    if (!context || context.credentials || this.#snapshot.stage !== 'pairing-required' || this.#approval) return;
    const navigation = this.#navigation;
    try {
      this.#assertView(context, navigation, 'pairing-required');
      if (!this.#snapshot.server?.pairingApproval) throw new ClientError('pairing-approval-unavailable');
      if (!this.vault.removeIfMatches) throw new ClientError('pairing-storage-unavailable');
      if (this.#abandonedCredentials.size >= 64) throw new ClientError('pairing-cleanup-unconfirmed');
      if (/\p{C}/u.test(displayName + deviceLabel)) throw new ClientError('invalid-pairing-name');
      const name = displayName.normalize('NFKC').trim().replace(/\s+/gu, ' '), label = deviceLabel.normalize('NFKC').trim().replace(/\s+/gu, ' ');
      if (!name || name.length > 40 || !label || label.length > 64 || /\p{C}/u.test(name + label)) throw new ClientError('invalid-pairing-name');
      const pending = {context, navigation, request: null as PendingPairingRequest | null, issuedCredential: null as {key: string; credential: string} | null, busy: true};
      this.#approval = pending; this.#publish({stage: 'pairing-pending', pairingRequest: null, error: null, notice: null});
      // Read a late creation response so an abandoned request can be cancelled.
      const response = await context.transport.request({method: 'POST', path: '/v1/pairing-requests', body: {displayName: name, deviceLabel: label}});
      const request = parsePairingRequest(this.#body(response), true) as PendingPairingRequest;
      if (this.#approval !== pending || this.#paused || this.#context !== context || this.#navigation !== navigation) { this.#cancelApprovalOnServer(context, request); return; }
      pending.request = request;
      const remaining = Date.parse(request.expiresAt) - Date.now();
      if (request.displayName !== name || request.deviceLabel !== label || remaining <= 0 || remaining > 15 * 60_000) throw new ClientError('invalid-pairing-request-response');
      this.#approvalExpiryTimer = setTimeout(() => {
        if (this.#approval !== pending) return;
        this.#discardApproval(); this.#publish({stage: 'pairing-required', pairingRequest: null, error: publicMessage(new ClientError('invalid-pairing-request'))});
      }, remaining);
      pending.busy = false; this.#publish({pairingRequest: publicPairingRequest(request), connectivity: 'connected'}); this.#scheduleApprovalPoll();
    } catch (error) {
      if (this.#context !== context || this.#navigation !== navigation || this.#paused) return;
      this.#discardApproval(); this.#publish({stage: 'pairing-required', pairingRequest: null, error: publicMessage(error)}); throw error;
    }
  }
  #scheduleApprovalPoll(): void {
    this.#stopApprovalTimer(); const pending = this.#approval;
    if (!pending?.request || pending.busy || this.#paused) return;
    const remaining = Date.parse(pending.request.expiresAt) - Date.now();
    if (remaining <= 0) { this.#discardApproval(); this.#publish({stage: 'pairing-required', pairingRequest: null, error: publicMessage(new ClientError('invalid-pairing-request'))}); return; }
    const interval = Math.max(2_000, this.pollMs);
    if (remaining > interval) this.#approvalTimer = setTimeout(() => void this.#pollApproval(), interval);
  }
  async #pollApproval(): Promise<void> {
    this.#approvalTimer = null; const pending = this.#approval;
    if (!pending?.request || pending.busy || this.#paused) return;
    const {context, navigation, request} = pending;
    if (Date.parse(request.expiresAt) <= Date.now()) { this.#scheduleApprovalPoll(); return; }
    pending.busy = true;
    let completing = false;
    let issuedCredential: {key: string; credential: string} | null = null;
    try {
      this.#assertView(context, navigation, 'pairing-pending');
      const body = {requestId: request.requestId, requestProof: request.requestProof};
      const status = parsePairingRequest(await this.#raw(context, 'POST', '/v1/pairing-requests/status', body, false), false);
      if (this.#approval !== pending) return;
      if (status.requestId !== request.requestId || status.comparisonCode !== request.comparisonCode || status.displayName !== request.displayName
        || status.deviceLabel !== request.deviceLabel || status.expiresAt !== request.expiresAt) throw new ClientError('invalid-pairing-request-response');
      this.#publish({pairingRequest: publicPairingRequest(status), connectivity: 'connected', error: null});
      if (status.status === 'pending') return;
      if (status.status !== 'approved') {
        this.#finishApproval(); this.#publish({stage: 'pairing-required', pairingRequest: null, notice: status.status === 'denied' ? 'The host declined this request. Check with the host before trying again.' : status.status === 'cancelled' ? 'This approval request was cancelled.' : null, error: status.status === 'completed' ? publicMessage(new ClientError('pairing-request-completed')) : null}); return;
      }
      completing = true;
      const next = parseCredentials(await this.#raw(context, 'POST', '/v1/pairing-requests/complete', body, false));
      if (next.displayName !== request.displayName) throw new ClientError('invalid-pairing-request-response');
      this.#assertView(context, navigation, 'pairing-pending'); if (this.#approval !== pending) return;
      const vaultKey = context.vaultKey; if (!vaultKey) throw new ClientError('invalid-pairing-request-response');
      // Approval proof is never persisted; only normal post-approval credentials are.
      issuedCredential = {key: vaultKey, credential: next.deviceCredential}; pending.issuedCredential = issuedCredential;
      await this.vault.save(vaultKey, next); this.#assertView(context, navigation, 'pairing-pending'); if (this.#approval !== pending) throw new ClientError('stale-operation');
      context.credentials = next; issuedCredential = null; pending.issuedCredential = null; this.#authenticationRequired = false; this.#finishApproval();
      this.#publish({stage: 'home', pairingRequest: null, identity: {playerId: next.playerId, displayName: next.displayName}, error: null, notice: 'The host approved this device.'});
      try { await this.#refreshMatches(context, navigation, 'home'); }
      catch (refreshError) { this.#reportFailure(context, navigation, refreshError); }
    } catch (error) {
      if (issuedCredential) {
        this.#blockAbandonedCredential(issuedCredential.key, issuedCredential.credential);
        try { await this.vault.removeIfMatches!(issuedCredential.key, issuedCredential.credential); this.#abandonedCredentials.delete(`${issuedCredential.key}\0${issuedCredential.credential}`); pending.issuedCredential = null; }
        catch { this.#warnUnconfirmedCleanup(context); }
      }
      if (this.#approval !== pending || this.#context !== context || this.#navigation !== navigation || this.#paused) return;
      const terminal = completing || error instanceof ClientError && (error.status >= 400 && error.status < 500 && error.status !== 429 || error.code === 'invalid-pairing-request-response');
      if (terminal) {
        this.#discardApproval(); this.#publish({stage: 'pairing-required', pairingRequest: null, error: completing ? 'The approval result could not be confirmed. Do not keep retrying. Ask the host to review this device before making a new request.' : publicMessage(error)});
      } else this.#publish({connectivity: 'reconnecting', error: publicMessage(error)});
    } finally { if (this.#approval === pending) { pending.busy = false; this.#scheduleApprovalPoll(); } }
  }
  async pair(pairingCode: string, deviceLabel = 'Android device'): Promise<void> {
    const context = this.#context; if (!context || this.#snapshot.stage !== 'pairing-required' || this.#approval) return; const navigation = this.#navigation;
    try { await this.#pair(context, pairingCode, deviceLabel); this.#assertView(context, navigation, 'pairing-required'); await this.#refreshMatches(context, navigation, 'pairing-required'); }
    catch (error) { if (this.#context === context && navigation === this.#navigation) this.#publish({ error: publicMessage(error) }); if (!(error instanceof ClientError && error.code === 'stale-operation')) throw error; }
  }
  async #discovery(context: OperationContext, path: '/v1/matches' | '/v1/rooms', cursor: DiscoveryCursor | null = null): Promise<{ items: ResumableMatch[] | ResumableRoom[]; cursor: DiscoveryCursor | null; unavailable?: boolean }> {
    let value: unknown;
    try { value = await this.#raw(context, 'GET', cursorPath(path, cursor)); }
    catch (error) {
      if (path === '/v1/rooms' && error instanceof ClientError && error.status === 404) return { items: [], cursor: null, unavailable: true };
      throw error;
    }
    const next = parseCursor(record(value) ? value.nextCursor : undefined);
    if (cursor && next?.createdAt === cursor.createdAt && next.id === cursor.id) throw new ClientError('invalid-discovery-cursor');
    return { items: path === '/v1/matches' ? parseMatches(value) : parseRooms(value), cursor: next };
  }
  async #refreshMatches(context: OperationContext, navigation: number, stage: ClientSnapshot['stage']): Promise<void> {
    const matches = await this.#discovery(context, '/v1/matches'); this.#assertView(context, navigation, stage);
    const rooms = await this.#discovery(context, '/v1/rooms'); this.#assertView(context, navigation, stage); const gameId = this.#snapshot.gameId;
    this.#publish({ stage: 'home', connectivity: 'connected', matches: (matches.items as ResumableMatch[]).filter(match => !gameId || match.gameId === gameId), matchesNextCursor: matches.cursor,
      rooms: (rooms.items as ResumableRoom[]).filter(room => !gameId || room.gameId === gameId), roomsNextCursor: rooms.cursor,
      room: null, roomCode: null, match: null, pending: null, notice: rooms.unavailable ? 'This server needs an update to find unfinished lobbies. You can still rejoin with the room code.' : null, error: null });
  }
  async refreshMatches(): Promise<void> {
    if (this.#paused) { await this.reconnect(); return; }
    const context = this.#context; if (!context) return; const navigation = this.#nextNavigation();
    try { await this.#refreshMatches(context, navigation, this.#snapshot.stage); }
    catch (error) { try { this.#assertView(context, navigation); this.#publish({ connectivity: 'reconnecting', error: publicMessage(error) }); } catch { return; } throw error; }
    finally { if (this.#context === context && this.#navigation === navigation) this.#schedulePoll(); }
  }
  async #loadMore(kind: 'matches' | 'rooms'): Promise<void> {
    const context = this.#context, cursor = kind === 'matches' ? this.#snapshot.matchesNextCursor : this.#snapshot.roomsNextCursor;
    if (!context || !cursor || this.#snapshot.stage !== 'home' || this.#paused) return;
    const navigation = this.#nextNavigation();
    try {
      const page = await this.#discovery(context, kind === 'matches' ? '/v1/matches' : '/v1/rooms', cursor);
      this.#assertView(context, navigation, 'home'); const gameId = this.#snapshot.gameId;
      if (kind === 'matches') {
        const values = [...this.#snapshot.matches, ...(page.items as ResumableMatch[]).filter(item => !gameId || item.gameId === gameId)];
        this.#publish({ matches: [...new Map(values.map(item => [item.matchId, item])).values()], matchesNextCursor: page.cursor, connectivity: 'connected', error: null });
      } else {
        const values = [...this.#snapshot.rooms, ...(page.items as ResumableRoom[]).filter(item => !gameId || item.gameId === gameId)];
        this.#publish({ rooms: [...new Map(values.map(item => [item.roomId, item])).values()], roomsNextCursor: page.cursor, connectivity: 'connected', error: null });
      }
    } catch (error) {
      try { this.#assertView(context, navigation, 'home'); this.#publish({ connectivity: 'reconnecting', error: publicMessage(error) }); } catch { return; }
      throw error;
    } finally { if (this.#context === context && this.#navigation === navigation) this.#schedulePoll(); }
  }
  async loadMoreMatches(): Promise<void> { await this.#loadMore('matches'); }
  async loadMoreRooms(): Promise<void> { await this.#loadMore('rooms'); }
  async openRoom(roomId: string): Promise<void> {
    const context = this.#context, gameId = this.#snapshot.gameId; if (!context || !gameId || this.#paused) return;
    if (!UUID.test(roomId)) throw new ClientError('invalid-room-response');
    const navigation = this.#nextNavigation(), stage = this.#snapshot.stage;
    try {
      const room = parseRoom(await this.#raw(context, 'GET', `/v1/rooms/${roomId}`), gameId);
      this.#assertView(context, navigation, stage);
      if (room.id !== roomId || !room.members.some(member => member.playerId === context.credentials?.playerId)) throw new ClientError('invalid-room-response');
      const savedRoom = this.#snapshot.rooms.find(item => item.roomId === roomId), member = room.members.find(item => item.playerId === context.credentials?.playerId)!;
      if (savedRoom && (savedRoom.role === 'viewer') !== (member.role === 'viewer')) throw new ClientError('invalid-room-response');
      if (room.status === 'closed') {
        await this.#refreshMatches(context, navigation, stage);
        this.#publish({ notice: 'This room has closed. Ask the host for a new room code.' });
        return;
      }
      this.#publish({ stage: 'lobby', room, roomCode: null, match: null, pending: null, connectivity: 'connected', error: null, notice: room.members.some(member => member.playerId === context.credentials?.playerId && member.role === 'viewer') ? 'Watching restored. You can inspect the game without changing it.' : 'Your room membership was restored. Check your seat and readiness before starting.' });
      if (room.matchId) await this.#openMatch(context, navigation, room.matchId, 'lobby');
    } catch (error) { if (await this.#viewerAccessEnded(context, navigation, error, roomId)) return; if (this.#reportFailure(context, navigation, error)) throw error; }
    finally { if (this.#context === context && this.#navigation === navigation) this.#schedulePoll(); }
  }
  async createRoom(settings:Json={}): Promise<void> {
    const context = this.#context, gameId = this.#snapshot.gameId; if (!context || !gameId || this.#paused || this.#snapshot.stage !== 'home') return; const navigation = this.#nextNavigation();
    if(!isJson(settings))throw new ClientError('invalid-room-response');
    if(gameId==='battleship.naval.v1'){
      if(!record(settings)||!hasOnlyExactKeys(settings,['preset','rulesVersion'])
        ||!['classic','quick-fleet'].includes(String(settings.preset))||settings.rulesVersion!=='naval-1')throw new ClientError('invalid-room-response');
      settings={preset:settings.preset as 'classic'|'quick-fleet',rulesVersion:'naval-1'};
    }
    if (gameId === 'capture-globe.conquest.v1' && record(settings)) {
      settings = {...settings, mapId: settings.mapId ?? CAPTURE_EARTH_MAP_ID};
      if (settings.mapId !== CAPTURE_EARTH_MAP_ID && settings.mapId !== CAPTURE_SHATTERED_MAP_ID) throw new ClientError('game-update-required');
    }
    if (gameId === 'capture-globe.conquest.v1' && record(settings)
      && !this.#snapshot.server?.games.some(game => game.gameId === gameId && game.clientCapabilities.includes(settings.mapId === CAPTURE_SHATTERED_MAP_ID ? CAPTURE_SHATTERED_CAPABILITY : CAPTURE_EARTH_CAPABILITY))) {
      const error = new ClientError('game-update-required');
      this.#publish({ error: publicMessage(error) });
      throw error;
    }
    if(gameId==='capture-globe.conquest.v1'&&record(settings)&&record(settings.customRules)&&settings.customRules.commanders===true&&!this.#snapshot.server?.games.some(game=>game.gameId===gameId&&game.clientCapabilities.includes(CAPTURE_COMMANDERS_CAPABILITY))){const error=new ClientError('game-update-required');this.#publish({error:publicMessage(error)});throw error;}
    if(gameId==='capture-globe.conquest.v1'&&record(settings)&&record(settings.customRules)&&settings.customRules.classicSetup===true&&!this.#snapshot.server?.games.some(game=>game.gameId===gameId&&game.clientCapabilities.includes(CAPTURE_CLASSIC_SETUP_CAPABILITY))){const error=new ClientError('game-update-required');this.#publish({error:publicMessage(error)});throw error;}
    if(gameId==='capture-globe.conquest.v1'&&record(settings)&&record(settings.customRules)&&settings.customRules.tacticalDeck===true&&!this.#snapshot.server?.games.some(game=>game.gameId===gameId&&game.clientCapabilities.includes(CAPTURE_TACTICAL_CAPABILITY))){const error=new ClientError('game-update-required');this.#publish({error:publicMessage(error)});throw error;}
    if(gameId==='capture-globe.conquest.v1'&&record(settings)&&record(settings.customRules)&&settings.customRules.capitalCities===true&&!this.#snapshot.server?.games.some(game=>game.gameId===gameId&&game.clientCapabilities.includes(CAPTURE_CAPITAL_CAPABILITY))){const error=new ClientError('game-update-required');this.#publish({error:publicMessage(error)});throw error;}
    if(gameId==='capture-globe.conquest.v1'&&record(settings)&&record(settings.customRules)&&settings.customRules.tacticalDeck===true&&!this.#snapshot.server?.games.some(game=>game.gameId===gameId&&game.clientCapabilities.includes(CAPTURE_MARCH_CAPABILITY))){const error=new ClientError('game-update-required');this.#publish({error:publicMessage(error)});throw error;}
    let value: unknown;
    try {
      value = await this.#raw(context, 'POST', '/v1/rooms', { gameId, settings }, true, () => this.#assertView(context, navigation, 'home'));
    } catch (error) {
      if (error instanceof ClientError && error.code === 'room-code-unavailable') {
        this.#assertView(context, navigation, 'home');
        this.#publish({ error: publicMessage(error) });
      }
      throw error;
    }
    this.#assertView(context, navigation, 'home');
    if (!record(value) || typeof value.roomCode !== 'string' || !/^(?:[A-HJ-NP-Z2-9]{4}|[A-HJ-NP-Z2-9]{10})$/.test(value.roomCode)) throw new ClientError('invalid-room-response');
    const room = parseRoom(value.room, gameId);
    if (room.status !== 'lobby' || room.hostPlayerId !== context.credentials?.playerId) throw new ClientError('invalid-room-response');
    this.#publish({ stage: 'lobby', room, roomCode: value.roomCode, error: null, notice: 'Room created. Share the room code with the other player.' }); this.#schedulePoll();
  }
  async watchRoom(roomCode: string): Promise<void> { await this.joinRoom(roomCode, 'viewer'); }
  async joinRoom(roomCode: string, mode: 'player' | 'viewer' = 'player'): Promise<void> {
    const context = this.#context, gameId = this.#snapshot.gameId;
    if (!context || !gameId || this.#paused || this.#snapshot.stage !== 'home') return;
    if (mode !== 'player' && mode !== 'viewer') throw new ClientError('invalid-room-response');
    const navigation = this.#nextNavigation();
    try {
      roomCode = roomCode.trim().replace(/[a-z]/g, character => character.toUpperCase());
      if (!/^(?:[A-HJ-NP-Z2-9]{4}|[A-HJ-NP-Z2-9]{10})$/.test(roomCode)) throw new ClientError('invalid-room-code');
      const room = parseRoom(await this.#raw(context, 'POST', '/v1/rooms/join', { roomCode, ...(mode === 'viewer' ? { mode } : {}) }, true, () => this.#assertView(context, navigation, 'home')), gameId);
      this.#assertView(context, navigation, 'home');
      const member = room.members.find(item => item.playerId === context.credentials?.playerId);
      if (!member || (member.role === 'viewer') !== (mode === 'viewer') || room.status === 'closed') throw new ClientError('invalid-room-response');
      this.#pendingLeaveByRoom.delete(room.id);
      this.#publish({ stage: 'lobby', room, roomCode: null, match: null, pending: null, connectivity: 'connected', error: null,
        notice: mode === 'viewer' ? 'Watching this room. You can inspect the game without changing it.' : 'Joined the room. Choose a seat when you are ready.' });
      if (room.matchId) await this.#openMatch(context, navigation, room.matchId, 'lobby');
    } catch (error) { if (await this.#viewerAccessEnded(context, navigation, error)) return; if (this.#reportFailure(context, navigation, error)) throw error; }
    finally { if (this.#context === context && this.#navigation === navigation) this.#schedulePoll(); }
  }
  #canChangeRoom(): boolean {
    return !this.#paused && this.#snapshot.stage === 'lobby' && this.#snapshot.room?.status === 'lobby'
      && this.#snapshot.room?.members.some(member => member.playerId === this.#snapshot.identity?.playerId && member.role !== 'viewer') === true;
  }
  #assertActor(context: OperationContext, navigation: number, matchId: string): void {
    this.#assertView(context, navigation, 'match', matchId);
    if (this.#snapshot.match?.viewer.kind !== 'actor') throw new ClientError('viewer-read-only');
  }
  async #updateRoom(context: OperationContext, navigation: number, roomId: string, method: 'GET' | 'PUT', path: string, body?: unknown): Promise<void> {
    const gameId = this.#snapshot.gameId; if (!gameId) return; const read = ++this.#roomRead; const room = parseRoom(await this.#raw(context, method, path, body, true, method === 'PUT' ? () => { this.#assertView(context, navigation, 'lobby', roomId); if (!this.#canChangeRoom()) throw new ClientError('viewer-read-only'); } : undefined), gameId);
    this.#assertView(context, navigation, 'lobby', roomId);
    const previous = this.#snapshot.room?.members.find(member => member.playerId === context.credentials?.playerId);
    const member = room.members.find(item => item.playerId === context.credentials?.playerId);
    if (room.id !== roomId || !member || previous && (previous.role === 'viewer') !== (member.role === 'viewer')) throw new ClientError('invalid-room-response');
    if (read !== this.#roomRead) throw new ClientError('stale-operation');
    if (room.status === 'closed') {
      await this.#refreshMatches(context, navigation, 'lobby');
      this.#publish({ notice: member.role === 'viewer' ? 'The room you were watching has closed. Ask the host for a new room code to watch another game.' : 'This room has closed. Ask the host for a new room code.' });
      return;
    }
    this.#publish({ room, connectivity: 'connected', error: null });
    if (room.matchId) await this.#openMatch(context, navigation, room.matchId, 'lobby');
  }
  async claimSeat(index: number): Promise<void> {
    const context = this.#context, room = this.#snapshot.room; if (!context || !room || !this.#canChangeRoom()) return; const navigation = this.#nextNavigation();
    try { await this.#updateRoom(context, navigation, room.id, 'PUT', `/v1/rooms/${room.id}/seats/${index}`); }
    finally { if (this.#context === context && this.#navigation === navigation && this.#snapshot.stage === 'lobby') this.#schedulePoll(); }
  }
  async setReady(ready: boolean): Promise<void> {
    const context = this.#context, room = this.#snapshot.room; if (!context || !room || !this.#canChangeRoom()) return; const navigation = this.#nextNavigation();
    try { await this.#updateRoom(context, navigation, room.id, 'PUT', `/v1/rooms/${room.id}/readiness`, { ready }); }
    finally { if (this.#context === context && this.#navigation === navigation && this.#snapshot.stage === 'lobby') this.#schedulePoll(); }
  }
  async setComputerSeat(index:number,level:1|2|3|4|5|null):Promise<void>{
    const context=this.#context,room=this.#snapshot.room;if(!context||!room||!this.#canChangeRoom())return;const navigation=this.#nextNavigation();
    try{await this.#updateRoom(context,navigation,room.id,'PUT',`/v1/rooms/${room.id}/computers/${index}`,{level});}
    finally{if(this.#context===context&&this.#navigation===navigation&&this.#snapshot.stage==='lobby')this.#schedulePoll();}
  }
  async startMatch(): Promise<void> {
    const context = this.#context, room = this.#snapshot.room; if (!context || !room || !this.#canChangeRoom()) return; const navigation = this.#nextNavigation();
    try {
      const value = await this.#raw(context, 'POST', `/v1/rooms/${room.id}/start`, undefined, true, () => { this.#assertView(context, navigation, 'lobby', room.id); if (!this.#canChangeRoom()) throw new ClientError('viewer-read-only'); }); this.#assertView(context, navigation, 'lobby', room.id);
      if (!record(value) || typeof value.matchId !== 'string' || !UUID.test(value.matchId)) throw new ClientError('invalid-match-response');
      await this.#openMatch(context, navigation, value.matchId, 'lobby');
    } finally { if (this.#context === context && this.#navigation === navigation && this.#snapshot.stage === 'lobby') this.#schedulePoll(); }
  }
  async leaveRoom(): Promise<void> {
    const context = this.#context, stage = this.#snapshot.stage;
    const roomId = stage === 'lobby' ? this.#snapshot.room?.id : stage === 'match' ? this.#snapshot.match?.roomId : null;
    if (!context || !roomId || (stage !== 'lobby' && stage !== 'match') || this.#snapshot.pending) return;
    const navigation = this.#nextNavigation();
    const commandId = this.#pendingLeaveByRoom.get(roomId) ?? this.commandId();
    this.#pendingLeaveByRoom.set(roomId, commandId);
    try {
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
    } catch (error) { if (await this.#viewerAccessEnded(context, navigation, error, roomId)) return; if (this.#reportFailure(context, navigation, error)) throw error; }
    finally { if (this.#context === context && this.#navigation === navigation) this.#schedulePoll(); }
  }
  async #openMatch(context: OperationContext, navigation: number, matchId: string, fromStage: ClientSnapshot['stage']): Promise<void> {
    const gameId = this.#snapshot.gameId; if (!gameId) return;
    const match = parseMatch(await this.#raw(context, 'GET', `/v1/matches/${matchId}?sinceRevision=0`), matchId, gameId);
    this.#assertView(context, navigation, fromStage, fromStage === 'lobby' ? this.#snapshot.room?.id : undefined);
    if (fromStage === 'lobby' && this.#snapshot.room?.id !== match.roomId) throw new ClientError('invalid-match-response');
    const room = this.#snapshot.room?.id === match.roomId ? this.#snapshot.room : null;
    const member = room?.members.find(item => item.playerId === context.credentials?.playerId);
    const savedRoom = this.#snapshot.rooms.find(item => item.roomId === match.roomId);
    if (savedRoom?.role === 'viewer' && match.viewer.kind !== 'spectator') throw new ClientError('invalid-match-response');
    if (room && room.matchId && room.matchId !== matchId || member?.role === 'viewer' && match.viewer.kind !== 'spectator'
      || member && match.viewer.kind === 'actor' && member.actorId !== match.viewer.actorId) throw new ClientError('invalid-match-response');
    let journalCleanupFailed = false;
    if (match.viewer.kind === 'spectator') {
      const inaccessible = this.#pendingByMatch.get(matchId);
      if (inaccessible) journalCleanupFailed = !(await this.#removePending(context, inaccessible));
      this.#assertView(context, navigation, fromStage, fromStage === 'lobby' ? this.#snapshot.room?.id : undefined);
    }
    const pending = match.viewer.kind === 'actor' ? this.#pendingByMatch.get(matchId) ?? null : null;
    const roomCode = member?.role === 'host' ? this.#snapshot.roomCode : null;
    this.#publish({ stage: 'match', match, room, roomCode, connectivity: 'connected', pending,
      notice: pending ? 'An earlier request still needs confirmation. Retry it safely.' : null,
      error: journalCleanupFailed ? publicMessage(new ClientError('pending-command-cleanup-unavailable')) : null }); this.#schedulePoll();
  }
  async openMatch(matchId: string): Promise<void> {
    const context = this.#context; if (!context) return; const navigation = this.#nextNavigation();
    try { await this.#openMatch(context, navigation, matchId, this.#snapshot.stage); }
    catch (error) { if (this.#reportFailure(context, navigation, error)) throw error; }
    finally { if (this.#context === context && this.#navigation === navigation) this.#schedulePoll(); }
  }
  async watchRematch(): Promise<void> {
    const context = this.#context, source = this.#snapshot.match, gameId = this.#snapshot.gameId;
    if (!context || !source || !gameId || this.#paused || this.#snapshot.stage !== 'match'
      || source.viewer.kind !== 'spectator' || source.lifecycle !== 'completed' || !source.controls.rematchMatchId || this.#snapshot.pending
      || this.#snapshot.room?.id !== source.roomId || !this.#snapshot.room.members.some(member => member.playerId === context.credentials?.playerId && member.role === 'viewer')) return;
    const targetMatchId = source.controls.rematchMatchId, navigation = this.#nextNavigation();
    const authorize = () => {
      this.#assertView(context, navigation, 'match', source.matchId);
      const current = this.#snapshot.match;
      if (current?.viewer.kind !== 'spectator' || current.lifecycle !== 'completed' || current.controls.rematchMatchId !== targetMatchId
        || !this.#snapshot.room?.members.some(member => member.playerId === context.credentials?.playerId && member.role === 'viewer')) throw new ClientError('stale-operation');
    };
    try {
      const room = parseRoom(await this.#raw(context, 'POST', `/v1/matches/${source.matchId}/watch-rematch`, undefined, true, authorize), gameId);
      authorize();
      const member = room.members.find(item => item.playerId === context.credentials?.playerId);
      if (room.status !== 'started' || room.id === source.roomId || room.matchId !== targetMatchId || member?.role !== 'viewer') throw new ClientError('invalid-room-response');
      this.#pendingLeaveByRoom.delete(room.id);
      this.#publish({ stage: 'lobby', room, roomCode: null, match: null, pending: null, connectivity: 'connected', error: null, notice: 'Watching the rematch. You can inspect the game without changing it.' });
      await this.#openMatch(context, navigation, targetMatchId, 'lobby');
    } catch (error) { if (await this.#viewerAccessEnded(context, navigation, error)) return; if (this.#reportFailure(context, navigation, error)) throw error; }
    finally { if (this.#context === context && this.#navigation === navigation) this.#schedulePoll(); }
  }
  async #reconcile(context: OperationContext, navigation: number, matchId: string, resolution?: { commandId: string; minimumRevision: number; notice?: string | null }): Promise<void> {
    const current = this.#snapshot.match, gameId = this.#snapshot.gameId; if (!current || current.matchId !== matchId || !gameId) return;
    const match = parseMatch(await this.#raw(context, 'GET', `/v1/matches/${matchId}?sinceRevision=${current.revision}`), matchId, gameId);
    this.#assertView(context, navigation, 'match', matchId);
    if (match.roomId !== current.roomId || match.viewer.kind !== current.viewer.kind
      || match.viewer.kind === 'actor' && current.viewer.kind === 'actor' && match.viewer.actorId !== current.viewer.actorId) throw new ClientError('invalid-match-response');
    const latestRevision = this.#snapshot.match?.revision ?? 0;
    let pending = this.#snapshot.pending;
    let cleanupFailed = false;
    const resolvePending = async (): Promise<void> => {
      if (!pending) return;
      const resolved = pending;
      if (await this.#removePending(context, resolved)) { pending = null; cleanupFailed = false; }
      else { pending = { ...resolved, state: 'uncertain' }; cleanupFailed = true; }
      this.#assertView(context, navigation, 'match', matchId);
    };
    if (resolution && pending?.commandId === resolution.commandId && latestRevision >= resolution.minimumRevision) await resolvePending();
    if (match.revision < latestRevision) {
      if (pending !== this.#snapshot.pending) this.#publish({ pending, connectivity: 'connected',
        error: cleanupFailed ? publicMessage(new ClientError('pending-command-cleanup-unavailable')) : null,
        notice: cleanupFailed ? 'The confirmed request remains locked until private recovery cleanup succeeds.'
          : resolution?.notice !== undefined ? resolution.notice : 'Confirmation received. The server-confirmed match is current.' });
      return;
    }
    const gap = match.revision > current.revision + 1 || !match.reconciliation.completeEventWindow;
    if (resolution && pending?.commandId === resolution.commandId && match.revision >= resolution.minimumRevision) await resolvePending();
    this.#publish({ match, pending, connectivity: 'connected',
      error: cleanupFailed ? publicMessage(new ClientError('pending-command-cleanup-unavailable')) : null,
      notice: cleanupFailed ? 'The confirmed request remains locked until private recovery cleanup succeeds.'
        : resolution?.notice !== undefined ? resolution.notice : (gap ? 'The latest authoritative position was restored after missed updates.' : pending ? this.#snapshot.notice : resolution ? 'The authoritative position is up to date.' : null) });
  }
  async reconcile(): Promise<void> {
    if (this.#paused) { await this.reconnect(); return; }
    this.#stopPolling();
    const context = this.#context, match = this.#snapshot.match; if (!context || !match) return; const navigation = this.#navigation;
    try { await this.#reconcile(context, navigation, match.matchId); }
    catch (error) { if (await this.#viewerAccessEnded(context, navigation, error)) return; try { this.#assertView(context, navigation, 'match', match.matchId); this.#publish({ connectivity: 'reconnecting', error: publicMessage(error) }); } catch { return; } throw error; }
    finally { if (this.#context === context && this.#navigation === navigation) this.#schedulePoll(); }
  }
  async sendAction(action: PendingCommand['action']): Promise<void> {
    const context = this.#context, match = this.#snapshot.match; if (!context || !match || this.#paused || match.viewer.kind !== 'actor' || this.#snapshot.pending || match.lifecycle !== 'active') return;
    const pending: PendingCommand = { commandId: this.commandId(), commandType: 'game.action', matchId: match.matchId, expectedRevision: match.revision, action: { ...action }, state: 'sending' };
    await this.#sendPending(context, pending, 'Waiting for the server to confirm this move.');
  }
  async sendLifecycle(action: LifecycleAction): Promise<void> {
    const context = this.#context, match = this.#snapshot.match;
    if (!context || !match || this.#paused || match.viewer.kind !== 'actor' || this.#snapshot.pending || !match.controls.available.includes(action.type)) return;
    const pending: PendingCommand = { commandId: this.commandId(), commandType: 'match.lifecycle', matchId: match.matchId, expectedRevision: match.revision, action: { ...action }, state: 'sending' };
    await this.#sendPending(context, pending, 'Waiting for the server to confirm this match decision.');
  }
  async advanceComputers():Promise<void>{
    const context=this.#context,match=this.#snapshot.match;if(!context||!match||this.#paused||match.viewer.kind!=='actor'||this.#snapshot.pending||match.lifecycle!=='active')return;
    const pending:PendingCommand={commandId:this.commandId(),commandType:'match.computers.advance',matchId:match.matchId,expectedRevision:match.revision,action:{type:'advance'},state:'sending'};
    await this.#sendPending(context,pending,'Waiting for the server to finish bounded computer work.');
  }
  async #sendPending(context: OperationContext, pending: PendingCommand, notice: string): Promise<void> {
    const navigation = this.#navigation, gameId = this.#snapshot.gameId;
    this.#assertActor(context, navigation, pending.matchId);
    if (this.pendingStore) {
      if (!gameId) return;
      try { await this.pendingStore.save(this.#pendingScope(context), pendingJournalEntry(this.#pendingScope(context), gameId, pending)); }
      catch {
        try {
          this.#assertActor(context, navigation, pending.matchId);
          this.#publish({ error: publicMessage(new ClientError('pending-command-storage-unavailable')),
            notice: 'The request was not sent because private recovery could not be saved.' });
        } catch { /* The old screen no longer owns this intent. */ }
        return;
      }
      try { this.#assertActor(context, navigation, pending.matchId); } catch { return; }
    }
    const owner = Symbol(pending.commandId); this.#deliveryOwners.set(pending.matchId, owner);
    this.#pendingByMatch.set(pending.matchId, pending); this.#publish({ pending, error: null, notice }); await this.#deliver(context, navigation, pending, owner);
  }
  async retryPending(): Promise<void> {
    const context = this.#context, pending = this.#snapshot.pending;
    if (!context || !pending || this.#paused || this.#snapshot.match?.viewer.kind !== 'actor' || pending.state !== 'uncertain' || pending.matchId !== this.#snapshot.match?.matchId || this.#deliveryOwners.has(pending.matchId)) return;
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
      const body = await this.#raw(context, 'POST', `/v1/matches/${pending.matchId}/${path}`, requestBody, true, () => this.#assertActor(context, navigation, pending.matchId));
      this.#assertView(context, navigation, 'match', pending.matchId);
      if (this.#deliveryOwners.get(pending.matchId) !== owner || this.#snapshot.pending?.commandId !== pending.commandId) return;
      if (!record(body) || body.commandId !== pending.commandId || !['accepted', 'rejected'].includes(String(body.status))) throw new ClientError('invalid-command-response');
      if(pending.commandType==='match.computers.advance'&&body.status==='accepted'
        &&(!Number.isInteger(body.actions)||Number(body.actions)<1||Number(body.actions)>64||typeof body.complete!=='boolean'))throw new ClientError('invalid-command-response');
      const minimumRevision = body.status === 'accepted' && revision(body.revision) ? body.revision : body.status === 'rejected' && revision(body.currentRevision) ? body.currentRevision : null;
      if (minimumRevision === null) throw new ClientError('invalid-command-response');
      // Every connected human may drive bounded computer work. A newer revision
      // means another client won that race, not that a player's move failed.
      // Keep the pending command until the authoritative read confirms that revision.
      const computerRevisionRace = pending.commandType === 'match.computers.advance'
        && body.status === 'rejected' && body.code === 'revision-conflict'
        && minimumRevision > pending.expectedRevision;
      const reconciling = { ...pending, state: 'reconciling' as const }; this.#pendingByMatch.set(pending.matchId, reconciling);
      this.#publish({ pending: reconciling, notice: computerRevisionRace ? null : body.status === 'accepted' ? (pending.commandType === 'game.action' ? 'Move confirmed.' : pending.commandType==='match.lifecycle'?'Match decision confirmed.':'Computer work confirmed.') : 'The server refused that request. Restoring the current match.' });
      const rejectionNotice = computerRevisionRace ? null : body.status !== 'rejected' ? undefined : body.gameCode === 'state-limit-reached' || body.reason === 'state-limit-reached'
        ? 'This move exceeds the game’s safe troop or turn limit. Try a smaller move or start a new game.'
        : body.gameCode==='initial-setup-in-progress'||body.reason==='initial-setup-in-progress'
          ? 'Finish territory selection and starting troop placement before resigning. You can leave this screen and resume later.'
          : 'The server refused that request. The current match has been restored.';
      await this.#reconcile(context, navigation, pending.matchId, { commandId: pending.commandId, minimumRevision, notice: rejectionNotice });
    } catch (error) {
      try { this.#assertView(context, navigation, 'match', pending.matchId); } catch { return; }
      const current = this.#snapshot.pending; if (this.#deliveryOwners.get(pending.matchId) !== owner || current?.commandId !== pending.commandId) return;
      const uncertain = { ...pending, state: 'uncertain' as const }; this.#pendingByMatch.set(pending.matchId, uncertain);
      this.#publish({ pending: uncertain, connectivity: 'reconnecting', error: this.#authenticationRequired ? `${publicMessage(error)} The pending request has not been confirmed.` : 'The result is uncertain. Reconnect or retry the same request safely.' });
    } finally { if (this.#deliveryOwners.get(pending.matchId) === owner) this.#deliveryOwners.delete(pending.matchId); }
  }
  pause(): void {
    if (this.#paused) return; const wasApproval = !!this.#approval || this.#snapshot.stage === 'pairing-pending'; const abandonedApproval = this.#approval; if (abandonedApproval?.issuedCredential) this.#blockAbandonedCredential(abandonedApproval.issuedCredential.key, abandonedApproval.issuedCredential.credential); this.#finishApproval(); this.#paused = true; this.#pollOwner = null; this.#roomRead += 1; this.#recovery = null; this.#generation += 1; if (this.#context) this.#context = { ...this.#context, generation: this.#generation };
    this.#context?.transport.cancelAll(); if (abandonedApproval?.request) this.#cancelApprovalOnServer(abandonedApproval.context, abandonedApproval.request); this.#deliveryOwners.clear(); this.#stopPolling(); const pending = this.#snapshot.pending ? { ...this.#snapshot.pending, state: 'uncertain' as const } : null;
    if (pending) this.#pendingByMatch.set(pending.matchId, pending); this.#publish({ stage: wasApproval ? 'pairing-required' : this.#snapshot.stage === 'connecting' ? 'setup' : this.#snapshot.stage, pairingRequest: null, connectivity: 'paused', pending, notice: wasApproval ? 'Approval stopped when the app paused and cleanup is being attempted. If already approved, ask the host operator to review this device before requesting again.' : 'Local network play is paused. The match stays on the server.' });
  }
  async resume(): Promise<void> {
    if (!this.#paused && this.#snapshot.connectivity !== 'reconnecting') return;
    await this.reconnect();
  }
  async reconnect(): Promise<void> {
    const context = this.#context, navigation = this.#navigation; if (!context) return;
    if (this.#recovery?.context === context && this.#recovery.navigation === navigation) return this.#recovery.promise;
    this.#paused = false; this.#stopPolling();
    if (this.#snapshot.stage === 'setup') { this.#publish({ connectivity: 'offline', notice: 'Connection was interrupted. Check the server details and choose Connect securely when ready.' }); return; }
    this.#publish({ connectivity: 'reconnecting', error: null });
    const promise = (async () => {
      try {
        if (this.#snapshot.stage === 'match' && this.#snapshot.match) {
          const matchId = this.#snapshot.match.matchId; await this.#reconcile(context, navigation, matchId);
          this.#assertView(context, navigation, 'match', matchId); if (this.#snapshot.pending?.state === 'uncertain') await this.retryPending();
        } else if (this.#snapshot.stage === 'lobby' && this.#snapshot.room) {
          await this.#updateRoom(context, navigation, this.#snapshot.room.id, 'GET', `/v1/rooms/${this.#snapshot.room.id}`);
        } else if (context.credentials) await this.#refreshMatches(context, navigation, this.#snapshot.stage);
        else this.#publish({ connectivity: 'connected' });
      } catch (error) {
        if (await this.#viewerAccessEnded(context, navigation, error)) return;
        if (error instanceof ClientError && error.code === 'stale-operation') return;
        try { this.#assertView(context, navigation); this.#publish({ connectivity: 'reconnecting', error: publicMessage(error) }); } catch { /* stale reconnect */ }
      } finally {
        if (this.#context === context && this.#navigation === navigation) this.#schedulePoll();
      }
    })();
    const recovery = { context, navigation, promise }; this.#recovery = recovery;
    try { await promise; } finally { if (this.#recovery === recovery) this.#recovery = null; }
  }
  async selectGame(gameId: SupportedGameId): Promise<void> {
    if (this.#snapshot.gameId === gameId) return;
    const context = this.#context, identity = this.#snapshot.server;
    if (identity) requireSupported(identity, gameId);
    this.#nextNavigation(); context?.transport.cancelAll(); this.#deliveryOwners.clear();
    for (const [matchId, pending] of this.#pendingByMatch) if (pending.state !== 'uncertain') this.#pendingByMatch.set(matchId, { ...pending, state: 'uncertain' });
    const navigation = this.#navigation;
    this.#publish({ gameId, stage: context?.credentials ? 'home' : identity ? 'pairing-required' : 'setup', room: null, roomCode: null, match: null, pairingRequest: null, pending: null, matches: [], matchesNextCursor: null, rooms: [], roomsNextCursor: null, notice: null, error: null });
    if (context?.credentials) {
      try {
        await this.#refreshMatches(context, navigation, 'home');
        try { await this.#restorePending(context, gameId); }
        catch (journalError) { this.#assertView(context, navigation, 'home'); this.#publish({ error: publicMessage(journalError) }); }
      }
      catch (error) { if (this.#reportFailure(context, navigation, error)) throw error; }
      finally { if (this.#context === context && this.#navigation === navigation) this.#schedulePoll(); }
    }
  }
  leaveScreen(): void {
    this.#nextNavigation(); this.#deliveryOwners.clear(); this.#context?.transport.cancelAll();
    for (const [matchId, pending] of this.#pendingByMatch) if (pending.state !== 'uncertain') this.#pendingByMatch.set(matchId, { ...pending, state: 'uncertain' });
    this.#publish({ stage: this.#context?.credentials ? 'home' : 'setup', room: null, roomCode: null, match: null, pairingRequest: null, pending: null, notice: 'You left the screen without resigning. The server keeps the match available.', error: null });
  }
  changeServer(): void {
    this.#nextNavigation(); this.#generation += 1; const old = this.#context; this.#context = null; old?.transport.cancelAll();
    this.#pendingByMatch.clear(); this.#pendingLeaveByRoom.clear(); this.#deliveryOwners.clear(); this.#authenticationRequired = false; this.#paused = false; this.#snapshot = INITIAL; this.#listeners.forEach(listener => listener());
  }
  #schedulePoll(): void {
    this.#stopPolling();
    const stage = this.#snapshot.stage;
    if (!this.#paused && !this.#authenticationRequired && this.#context && (stage === 'match' || stage === 'lobby' && this.#snapshot.room?.status !== 'closed' || (stage === 'home' && this.#snapshot.connectivity === 'reconnecting'))) {
      this.#pollTimer = setTimeout(() => void this.#runPoll(), this.pollMs);
    }
  }
  async #runPoll(): Promise<void> {
    this.#pollTimer = null; if (this.#paused) return;
    if (this.#pollOwner || this.#recovery) { this.#schedulePoll(); return; }
    const context = this.#context; if (!context) return; const navigation = this.#navigation, stage = this.#snapshot.stage;
    const id = stage === 'match' ? this.#snapshot.match?.matchId : stage === 'lobby' ? this.#snapshot.room?.id : null;
    if (!id && stage !== 'home') return;
    const owner = Symbol('poll'); this.#pollOwner = owner;
    try {
      if (stage === 'match' && id) await this.#reconcile(context, navigation, id);
      else if (stage === 'lobby' && id) await this.#updateRoom(context, navigation, id, 'GET', `/v1/rooms/${id}`);
      else await this.#refreshMatches(context, navigation, stage);
    } catch (error) { if (await this.#viewerAccessEnded(context, navigation, error)) return; if (error instanceof ClientError && error.code === 'stale-operation') return; try { this.#assertView(context, navigation, stage, id ?? undefined); this.#publish({ connectivity: 'reconnecting', error: publicMessage(error) }); } catch { /* stale poll */ } }
    finally {
      if (this.#pollOwner === owner) {
        this.#pollOwner = null;
        if (this.#context === context && this.#navigation === navigation && !this.#paused) this.#schedulePoll();
      }
    }
  }
  #stopPolling(): void { if (this.#pollTimer) clearTimeout(this.#pollTimer); this.#pollTimer = null; }
}

export function createMemoryVault(): CredentialVault {
  const values = new Map<string, StoredCredentials>();
  return { async load(key) { return values.get(key) ?? null; }, async save(key, value) { values.set(key, { ...value }); }, async remove(key) { values.delete(key); }, async removeIfMatches(key, deviceCredential) { if (values.get(key)?.deviceCredential === deviceCredential) values.delete(key); } };
}
