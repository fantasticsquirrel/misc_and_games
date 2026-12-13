import { ClientError } from '../errors.js';
import type { RoomMember } from './rooms.js';
import { ACTOR, exact, record, revision, UUID } from './wire.js';

export interface DiscoveryCursor {
  readonly createdAt: string;
  readonly id: string;
}

export interface ResumableRoom {
  readonly role: RoomMember['role'];
  readonly roomId: string;
  readonly gameId: string;
  readonly status: 'lobby' | 'started';
  readonly createdAt: string;
  readonly matchId?: string;
}

export interface ResumableMatch {
  readonly matchId: string;
  readonly roomId: string;
  readonly gameId: string;
  readonly revision: number;
  readonly lifecycle: 'active' | 'completed' | 'abandoned';
  readonly actorId: string;
  readonly createdAt: string;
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

export function cursorPath(path: string, cursor: DiscoveryCursor | null): string {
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

export type DiscoveryPath = '/v1/matches' | '/v1/rooms';

export function parseDiscovery(value: unknown, path: DiscoveryPath, cursor: DiscoveryCursor | null) {
  const next = parseCursor(record(value) ? value.nextCursor : undefined);
  if (cursor && next?.createdAt === cursor.createdAt && next.id === cursor.id) throw new ClientError('invalid-discovery-cursor');
  return { items: path === '/v1/matches' ? parseMatches(value) : parseRooms(value), cursor: next };
}
