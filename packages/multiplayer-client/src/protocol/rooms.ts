import { ClientError } from '../errors.js';
import { captureSettings } from './captureSupport.js';
import { SUPPORTED_GAMES, type SupportedGameId } from './server.js';
import { ACTOR, hasOnlyExactKeys, isJson, type Json, record, UUID } from './wire.js';

export interface RoomMember {
  readonly playerId: string;
  readonly displayName: string;
  readonly role: 'host' | 'member' | 'viewer';
  readonly ready: boolean;
  readonly seatIndex: number | null;
  readonly actorId: string | null;
}

export interface RoomSeat {
  readonly seatIndex: number;
  readonly actorId: string;
  readonly kind: 'human' | 'computer';
  readonly playerId: string | null;
  readonly displayName: string;
  readonly ready: boolean;
  readonly aiLevel: 1 | 2 | 3 | 4 | 5 | null;
}

export interface RoomView {
  readonly id: string;
  readonly gameId: string;
  readonly status: 'lobby' | 'started' | 'closed';
  readonly hostPlayerId: string;
  readonly members: readonly RoomMember[];
  readonly seats: readonly RoomSeat[];
  readonly minSeats: number;
  readonly maxSeats: number;
  readonly matchId?: string;
}

export function parseRoom(value: unknown, expectedGame: SupportedGameId): RoomView {
  const expected = SUPPORTED_GAMES[expectedGame].playerCount;
  if (!record(value) || typeof value.id !== 'string' || !UUID.test(value.id) || value.gameId !== expectedGame
    || !['lobby', 'started', 'closed'].includes(String(value.status)) || typeof value.hostPlayerId !== 'string'
    || !UUID.test(value.hostPlayerId) || value.minSeats !== expected.min || value.maxSeats !== expected.max
    || !Array.isArray(value.members) || value.members.length > 24 || !(value.seats === undefined || Array.isArray(value.seats))
    || (value.matchId !== undefined && (typeof value.matchId !== 'string' || !UUID.test(value.matchId))))
    throw new ClientError('invalid-room-response');
  const occupied = new Set<number>(),
    players = new Set<string>();
  const members = value.members.map(member => {
    if (!record(member) || typeof member.playerId !== 'string' || !UUID.test(member.playerId) || players.has(member.playerId)
      || typeof member.displayName !== 'string' || member.displayName.length > 40
      || !['host', 'member', 'viewer'].includes(String(member.role)) || typeof member.ready !== 'boolean'
      || !(member.seatIndex === null || (Number.isInteger(member.seatIndex) && Number(member.seatIndex) >= 0
      && Number(member.seatIndex) < expected.max)) || !(member.actorId === null || (typeof member.actorId === 'string'
      && ACTOR.test(member.actorId)))) throw new ClientError('invalid-room-response');
    if (member.role === 'viewer' && (member.ready || member.seatIndex !== null || member.actorId !== null))
      throw new ClientError('invalid-room-response');
    if ((member.seatIndex === null) !== (member.actorId === null) || (member.seatIndex !== null
      && occupied.has(member.seatIndex as number))) throw new ClientError('invalid-room-response');
    players.add(member.playerId);
    if (member.seatIndex !== null) occupied.add(member.seatIndex as number);
    return member as unknown as RoomMember;
  });
  const hosts = members.filter(member => member.role === 'host');
  if (hosts.length > 1 || hosts.some(member => member.playerId !== value.hostPlayerId) || value.status !== 'closed'
    && hosts.length !== 1) throw new ClientError('invalid-room-response');
  const rawSeats = value.seats ?? members.filter(member => member.seatIndex !== null).map(member => ({
    seatIndex: member.seatIndex,
    actorId: member.actorId,
    kind: 'human',
    playerId: member.playerId,
    displayName: member.displayName,
    ready: member.ready,
    aiLevel: null
  }));
  const seatIndexes = new Set<number>(),
    actors = new Set<string>();
  const seats = (rawSeats as unknown[]).map(seat => {
    if (!record(seat) || !Number.isInteger(seat.seatIndex) || Number(seat.seatIndex) < 0
      || Number(seat.seatIndex) >= expected.max || seatIndexes.has(Number(seat.seatIndex)) || typeof seat.actorId !== 'string'
      || !ACTOR.test(seat.actorId) || actors.has(seat.actorId) || !['human', 'computer'].includes(String(seat.kind))
      || typeof seat.displayName !== 'string' || seat.displayName.length > 64 || typeof seat.ready !== 'boolean'
      || !(seat.kind === 'human' && typeof seat.playerId === 'string' && UUID.test(seat.playerId) && seat.aiLevel === null
      && players.has(seat.playerId) || seat.kind === 'computer' && seat.playerId === null && Number.isInteger(seat.aiLevel)
      && Number(seat.aiLevel) >= 1 && Number(seat.aiLevel) <= 5)) throw new ClientError('invalid-room-response');
    seatIndexes.add(Number(seat.seatIndex));
    actors.add(seat.actorId);
    return seat as unknown as RoomSeat;
  });
  for (const seat of seats) if (seat.kind === 'human' && !members.some(member => member.role !== 'viewer'
    && member.playerId === seat.playerId && member.seatIndex === seat.seatIndex && member.actorId === seat.actorId))
    throw new ClientError('invalid-room-response');
  for (const member of members) if (member.seatIndex !== null && !seats.some(seat => seat.seatIndex === member.seatIndex
    && seat.playerId === member.playerId && seat.actorId === member.actorId)) throw new ClientError('invalid-room-response');
  return {
    ...(value as unknown as Omit<RoomView, 'members' | 'seats'>),
    members,
    seats
  };
}

const ROOM_CODE = /^(?:[A-HJ-NP-Z2-9]{4}|[A-HJ-NP-Z2-9]{10})$/;

export function checkedRoomCode(input: string): string {
  const code = input.trim().replace(/[a-z]/g, character => character.toUpperCase());
  if (!ROOM_CODE.test(code)) throw new ClientError('invalid-room-code');
  return code;
}

export function checkedRoomSettings(gameId: SupportedGameId, settings: Json): Json {
  if (!isJson(settings)) throw new ClientError('invalid-room-response');
  if (gameId === 'battleship.naval.v1') {
    if (!record(settings) || !hasOnlyExactKeys(settings, ['preset', 'rulesVersion'])
      || !['classic', 'quick-fleet'].includes(String(settings.preset)) || settings.rulesVersion !== 'naval-1') {
      throw new ClientError('invalid-room-response');
    }
    return { preset: settings.preset as 'classic' | 'quick-fleet', rulesVersion: 'naval-1' };
  }
  if (gameId === 'capture-globe.conquest.v1' && record(settings)) return captureSettings(settings);
  return settings;
}

export function parseCreatedRoom(value: unknown, gameId: SupportedGameId, playerId: string | undefined) {
  if (!record(value) || typeof value.roomCode !== 'string' || !ROOM_CODE.test(value.roomCode)) {
    throw new ClientError('invalid-room-response');
  }
  const room = parseRoom(value.room, gameId);
  if (room.status !== 'lobby' || room.hostPlayerId !== playerId) throw new ClientError('invalid-room-response');
  return { room, roomCode: value.roomCode };
}

export function parseStartedMatchId(value: unknown): string {
  if (!record(value) || typeof value.matchId !== 'string' || !UUID.test(value.matchId)) throw new ClientError('invalid-match-response');
  return value.matchId;
}

export function validateLeaveRoom(value: unknown, roomId: string): void {
  if (!record(value) || value.left !== true || value.roomId !== roomId
    || !['lobby', 'started', 'closed'].includes(String(value.roomStatus))
    || !(value.hostPlayerId === null || (typeof value.hostPlayerId === 'string' && UUID.test(value.hostPlayerId)))) {
    throw new ClientError('invalid-room-response');
  }
}
