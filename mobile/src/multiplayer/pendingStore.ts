import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {
  createMemoryPendingCommandStore,
  type PendingCommandJournalScope,
  type PendingCommandStore,
} from '@little-game-hub/multiplayer-client';

const SECURE_KEY = 'lgh_pending_commands_v1';
const MAX_ENTRIES = 16;
const MAX_ENTRY_BYTES = 16_384;
const MAX_ENVELOPE_BYTES = 65_536;
const webStore = createMemoryPendingCommandStore();
let pendingWrites: Promise<void> = Promise.resolve();

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function sameScope(value: unknown, scope: PendingCommandJournalScope): boolean {
  return object(value) && value.serverId === scope.serverId
    && value.certificatePin === scope.certificatePin
    && value.endpointHost === scope.endpointHost && value.endpointPort === scope.endpointPort
    && value.playerId === scope.playerId;
}
function encoded(value: unknown): string {
  const result = JSON.stringify(value);
  if (typeof result !== 'string') throw new Error('Pending command is not serializable');
  return result;
}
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
  return JSON.parse(encoded(value)) as T;
}
async function readEntries(): Promise<unknown[]> {
  const raw = await SecureStore.getItemAsync(SECURE_KEY);
  if (!raw) return [];
  if (utf8ByteLength(raw) > MAX_ENVELOPE_BYTES) throw new Error('Pending command storage is oversized');
  const parsed = JSON.parse(raw) as unknown;
  if (!object(parsed) || parsed.version !== 1 || !Array.isArray(parsed.entries)
    || parsed.entries.length > MAX_ENTRIES) throw new Error('Pending command storage is invalid');
  return parsed.entries;
}
async function writeEntries(entries: readonly unknown[]): Promise<void> {
  if (entries.length > MAX_ENTRIES) throw new Error('Too many pending commands');
  for (const entry of entries) if (utf8ByteLength(encoded(entry)) > MAX_ENTRY_BYTES) throw new Error('Pending command is oversized');
  const raw = encoded({ version: 1, entries });
  if (utf8ByteLength(raw) > MAX_ENVELOPE_BYTES) throw new Error('Pending command storage is oversized');
  await SecureStore.setItemAsync(SECURE_KEY, raw, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}
function update(change: (entries: unknown[]) => unknown[]): Promise<void> {
  const next = pendingWrites.then(async () => writeEntries(change(await readEntries())));
  pendingWrites = next.catch(() => undefined);
  return next;
}

export function createPendingCommandStore(): PendingCommandStore {
  if (Platform.OS === 'web') return webStore;
  return {
    async load(scope) {
      await pendingWrites;
      return jsonClone((await readEntries()).filter(entry => sameScope(entry, scope)));
    },
    async save(scope, entry) {
      if (!sameScope(entry, scope) || !object(entry) || typeof entry.matchId !== 'string') {
        throw new Error('Pending command scope mismatch');
      }
      await update(entries => [...entries.filter(value => !sameScope(value, scope)
        || !object(value) || value.matchId !== entry.matchId), jsonClone(entry)]);
    },
    async remove(scope, matchId, commandId) {
      await update(entries => entries.filter(value => !sameScope(value, scope) || !object(value)
        || value.matchId !== matchId || value.commandId !== commandId));
    },
  };
}

export const PENDING_COMMAND_SECURE_KEY = SECURE_KEY;
