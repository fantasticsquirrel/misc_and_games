import { ClientError } from './errors.js';
import type { PendingCommandJournalScope } from './pendingStore.js';
import type { PendingCommand } from './protocol/commands.js';
import type { SupportedGameId } from './protocol/server.js';
import { ACTOR, exact, isJson, record, revision, UUID } from './protocol/wire.js';

const ACTION_TYPE = /^[a-z][a-z0-9._-]{0,63}$/;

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

export function pendingJournalEntry(scope: PendingCommandJournalScope, gameId: SupportedGameId, pending: PendingCommand): PendingCommandJournalEntry {
  return {
    schemaVersion: 1, ...scope, gameId, matchId: pending.matchId, commandId: pending.commandId,
    commandType: pending.commandType, expectedRevision: pending.expectedRevision, action: jsonClone(pending.action),
  };
}

// Decode the whole journal before the client mutates its pending-command map.
export function parsePendingJournal(values: unknown, scope: PendingCommandJournalScope, gameId: SupportedGameId) {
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
  return restored;
}
