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
    && value.certificatePin === scope.certificatePin && value.playerId === scope.playerId;
}
function encoded(value: unknown): string {
  const result = JSON.stringify(value);
  if (typeof result !== 'string') throw new Error('Pending command is not serializable');
  return result;
}
async function readEntries(): Promise<unknown[]> {
  const raw = await SecureStore.getItemAsync(SECURE_KEY);
  if (!raw) return [];
  if (raw.length > MAX_ENVELOPE_BYTES) throw new Error('Pending command storage is oversized');
  const parsed = JSON.parse(raw) as unknown;
  if (!object(parsed) || parsed.version !== 1 || !Array.isArray(parsed.entries)
    || parsed.entries.length > MAX_ENTRIES) throw new Error('Pending command storage is invalid');
  return parsed.entries;
}
async function writeEntries(entries: readonly unknown[]): Promise<void> {
  if (entries.length > MAX_ENTRIES) throw new Error('Too many pending commands');
  for (const entry of entries) if (encoded(entry).length > MAX_ENTRY_BYTES) throw new Error('Pending command is oversized');
  const raw = encoded({ version: 1, entries });
  if (raw.length > MAX_ENVELOPE_BYTES) throw new Error('Pending command storage is oversized');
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
      return structuredClone((await readEntries()).filter(entry => sameScope(entry, scope)));
    },
    async save(scope, entry) {
      if (!sameScope(entry, scope) || !object(entry) || typeof entry.matchId !== 'string') {
        throw new Error('Pending command scope mismatch');
      }
      await update(entries => [...entries.filter(value => !sameScope(value, scope)
        || !object(value) || value.matchId !== entry.matchId), structuredClone(entry)]);
    },
    async remove(scope, matchId, commandId) {
      await update(entries => entries.filter(value => !sameScope(value, scope) || !object(value)
        || value.matchId !== matchId || value.commandId !== commandId));
    },
  };
}

export const PENDING_COMMAND_SECURE_KEY = SECURE_KEY;
