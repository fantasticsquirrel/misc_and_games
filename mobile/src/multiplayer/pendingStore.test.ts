import * as SecureStore from 'expo-secure-store';
import { rulesForPreset } from '@little-game-hub/game-battleship';
import { createPendingCommandStore, PENDING_COMMAND_SECURE_KEY } from './pendingStore';

jest.mock('expo-secure-store', () => {
  const values = new Map<string, string>();
  return {
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'device-only',
    getItemAsync: jest.fn(async (key: string) => values.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => { values.set(key, value); }),
  };
});

const PIN = `sha256/${'A'.repeat(43)}=`;
const scope = {
  serverId: `lgh_${'B'.repeat(43)}`, certificatePin: PIN,
  endpointHost: '192.168.1.10', endpointPort: 8443,
  playerId: '11111111-1111-4111-8111-111111111111',
};
const matchId = '22222222-2222-4222-8222-222222222222';
function placementEntry(commandId = 'classic_private_setup') {
  return {
    schemaVersion: 1, ...scope, gameId: 'battleship.naval.v1', matchId, commandId,
    commandType: 'game.action', expectedRevision: 0,
    action: { type: 'place_fleet', ships: rulesForPreset('classic').ships.map((ship, index) => ({
      id: ship.id, row: index, col: 0, orientation: 'horizontal',
    })) },
  };
}

test('maximum Classic fleet journal is device-only, bounded, private and restorable', async () => {
  const store = createPendingCommandStore(), entry = placementEntry();
  await store.save(scope, entry);
  expect(await store.load(scope)).toEqual([entry]);
  const write = (SecureStore.setItemAsync as jest.Mock).mock.calls.find(([key]) => key === PENDING_COMMAND_SECURE_KEY);
  expect(write?.[2]).toEqual({ keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
  expect(Buffer.byteLength(write?.[1] ?? '', 'utf8')).toBeLessThan(2_048);
  expect(write?.[1]).toContain('place_fleet');
  expect(write?.[1]).not.toContain('sessionToken');
  expect(write?.[1]).not.toContain('deviceCredential');
});

test('journal scopes identities exactly and serializes concurrent match updates', async () => {
  const first = createPendingCommandStore(), second = createPendingCommandStore();
  const otherMatch = '33333333-3333-4333-8333-333333333333';
  await Promise.all([
    first.save(scope, placementEntry('scope_first')),
    second.save(scope, { ...placementEntry('scope_second'), matchId: otherMatch }),
  ]);
  expect((await first.load(scope)).map(value => (value as { commandId: string }).commandId).sort()).toEqual(['scope_first','scope_second']);
  expect(await first.load({ ...scope, playerId: '44444444-4444-4444-8444-444444444444' })).toEqual([]);
  expect(await first.load({ ...scope, endpointHost: '192.168.1.11' })).toEqual([]);
  expect(await first.load({ ...scope, endpointPort: 9443 })).toEqual([]);
  await first.remove(scope, matchId, 'scope_first');
  expect((await second.load(scope)).map(value => (value as { commandId: string }).commandId)).toContain('scope_second');
});

test('journal uses UTF-8 byte bounds and returns owned JSON without structuredClone', async () => {
  const previous = globalThis.structuredClone;
  // The shipped JS runtime need only provide JSON, not structuredClone.
  Object.defineProperty(globalThis, 'structuredClone', { configurable: true, value: undefined });
  try {
    const store = createPendingCommandStore(), entry = placementEntry('portable_json');
    await store.save(scope, entry);
    const loaded = await store.load(scope) as Array<{ action: { type: string } }>;
    loaded[0]!.action.type = 'mutated';
    expect((await store.load(scope) as Array<{ action: { type: string } }>)[0]!.action.type).toBe('place_fleet');
    const oversized = { ...entry, action: { type: 'fire', note: '🌊'.repeat(5_000) } };
    await expect(store.save(scope, oversized)).rejects.toThrow('oversized');
  } finally {
    Object.defineProperty(globalThis, 'structuredClone', { configurable: true, value: previous });
  }
});

test('corrupt private journal fails closed and is not overwritten by a new intention', async () => {
  (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce('{"version":2,"entries":[]}');
  const store = createPendingCommandStore();
  await expect(store.load(scope)).rejects.toThrow('invalid');
  (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce('{"version":2,"entries":[]}');
  const writesBefore = (SecureStore.setItemAsync as jest.Mock).mock.calls.length;
  await expect(store.save(scope, placementEntry('must_not_write'))).rejects.toThrow('invalid');
  expect((SecureStore.setItemAsync as jest.Mock).mock.calls.length).toBe(writesBefore);
});
