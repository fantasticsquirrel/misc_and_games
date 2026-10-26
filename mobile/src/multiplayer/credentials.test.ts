import * as SecureStore from 'expo-secure-store';
import { createCredentialVault, loadServerProfiles, saveServerProfile } from './credentials';

jest.mock('expo-secure-store', () => {
  const values = new Map<string, string>();
  return {
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'device-only',
    getItemAsync: jest.fn(async (key: string) => values.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => { values.set(key, value); }),
  };
});
const PIN = `sha256/${'A'.repeat(43)}=`;
const profile = { connection: { host: '192.168.1.10', port: 8443, certificatePin: PIN }, serverId: `lgh_${'B'.repeat(43)}`, serverName: 'Family server', displayName: 'Alex' };
const credential = { deviceCredential: 'secret-device', sessionToken: 'secret-session', sessionExpiresAt: '2026-10-17T01:00:00Z', playerId: 'player', displayName: 'Alex' };

test('server profiles survive a new vault instance without storing authentication or room secrets', async () => {
  await saveServerProfile({ ...profile, sessionToken: 'do-not-save', pairingCode: 'do-not-save', roomCode: 'do-not-save' } as typeof profile);
  const stored = (SecureStore.setItemAsync as jest.Mock).mock.calls.find(([key]) => key === 'lgh_lan_server_profiles_v1');
  expect(stored?.[1]).not.toContain('do-not-save');
  expect(stored?.[2]).toEqual({ keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
  createCredentialVault();
  expect(await loadServerProfiles()).toContainEqual(profile);
});

test('a trusted server moving address updates its profile while retaining the same pinned identity', async () => {
  await saveServerProfile(profile);
  const moved = { ...profile, connection: { ...profile.connection, host: '192.168.1.12' } };
  await saveServerProfile(moved);
  const matching = (await loadServerProfiles()).filter(item => item.serverId === profile.serverId);
  expect(matching).toEqual([moved]);
});

test('concurrent credential writes do not discard a different trusted server credential', async () => {
  const first = createCredentialVault(), second = createCredentialVault();
  await Promise.all([first.save('server-one', credential), second.save('server-two', { ...credential, playerId: 'second' })]);
  expect(await first.load('server-one')).toEqual(credential);
  expect(await second.load('server-two')).toEqual({ ...credential, playerId: 'second' });
  await Promise.all([first.remove('server-one'), second.save('server-three', credential)]);
  expect(await first.load('server-one')).toBeNull();
  expect(await first.load('server-two')).not.toBeNull();
  expect(await first.load('server-three')).toEqual(credential);
});

test('malformed or future-version saved server metadata is ignored', async () => {
  (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce('{"version":2,"profiles":[]}');
  expect(await loadServerProfiles()).toEqual([]);
  (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce('{"version":1,"profiles":[{"connection":{"host":"internet.example"}}]}');
  expect(await loadServerProfiles()).toEqual([]);
});

test('conditional credential cleanup is serialized and never removes a newer pairing', async () => {
  const first = createCredentialVault(), second = createCredentialVault();
  const older = {...credential, deviceCredential: 'old-device'}, newer = {...credential, deviceCredential: 'new-device'};
  await first.save('approval-cleanup', older);
  await Promise.all([second.save('approval-cleanup', newer), first.removeIfMatches!('approval-cleanup', older.deviceCredential)]);
  expect(await first.load('approval-cleanup')).toEqual(newer);
  await first.removeIfMatches!('approval-cleanup', newer.deviceCredential);
  expect(await first.load('approval-cleanup')).toBeNull();
});
