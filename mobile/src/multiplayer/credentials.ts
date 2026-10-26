import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type { CredentialVault, StoredCredentials, ServerConnection } from '@little-game-hub/multiplayer-client';

const webMemory = new Map<string, StoredCredentials>();
const SECURE_KEY = 'lgh_lan_credentials_v1';
const PROFILES_KEY = 'lgh_lan_server_profiles_v1';
let credentialWrites: Promise<void> = Promise.resolve();
let profileWrites: Promise<void> = Promise.resolve();
type Envelope = { identity: string; credentials: StoredCredentials };

function credentials(value: unknown): StoredCredentials | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  return typeof item.deviceCredential === 'string' && typeof item.sessionToken === 'string'
    && typeof item.sessionExpiresAt === 'string' && typeof item.playerId === 'string'
    && typeof item.displayName === 'string' ? item as unknown as StoredCredentials : null;
}

export function createCredentialVault(): CredentialVault {
  if (Platform.OS === 'web') {
    return {
      async load(key) { return webMemory.get(key) ?? null; },
      async save(key, value) { webMemory.set(key, { ...value }); },
      async remove(key) { webMemory.delete(key); },
      async removeIfMatches(key, deviceCredential) { if (webMemory.get(key)?.deviceCredential === deviceCredential) webMemory.delete(key); },
    };
  }
  async function envelopes(): Promise<Envelope[]> {
    const raw = await SecureStore.getItemAsync(SECURE_KEY); if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as unknown; if (!Array.isArray(parsed)) return [];
      return parsed.slice(0, 16).flatMap(value => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
        const item = value as Record<string, unknown>, found = credentials(item.credentials);
        return typeof item.identity === 'string' && item.identity.length <= 512 && found ? [{ identity: item.identity, credentials: found }] : [];
      });
    } catch { return []; }
  }
  async function write(values: Envelope[]): Promise<void> {
    await SecureStore.setItemAsync(SECURE_KEY, JSON.stringify(values.slice(-16)), {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
  }
  function update(change: (values: Envelope[]) => Envelope[]): Promise<void> {
    const next = credentialWrites.then(async () => write(change(await envelopes())));
    credentialWrites = next.catch(() => undefined);
    return next;
  }
  return {
    async load(key) {
      await credentialWrites;
      const found = (await envelopes()).find(value => value.identity === key);
      return found ? { ...found.credentials } : null;
    },
    async save(key, value) {
      await update(values => [...values.filter(item => item.identity !== key), { identity: key, credentials: { ...value } }]);
    },
    async remove(key) { await update(values => values.filter(item => item.identity !== key)); },
    // Compare and remove inside the serialized write, not with a racy load/remove pair.
    async removeIfMatches(key, deviceCredential) { await update(values => values.filter(item => item.identity !== key || item.credentials.deviceCredential !== deviceCredential)); },
  };
}


/** Connection hints only. Credentials stay in the separately scoped credential vault. */
export type SavedServerProfile = {
  connection: ServerConnection;
  serverId: string;
  serverName: string;
  displayName: string;
};
const webProfiles = new Map<string, SavedServerProfile>();
export function serverProfileKey(profile: SavedServerProfile): string {
  return `${profile.serverId}|${profile.connection.certificatePin}`;
}
function serverProfile(value: unknown): SavedServerProfile | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>, connection = item.connection;
  if (!connection || typeof connection !== 'object' || Array.isArray(connection)) return null;
  const address = connection as Record<string, unknown>;
  if (typeof address.host !== 'string' || !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(address.host)
    || address.host.split('.').some(part => Number(part) > 255)
    || !Number.isInteger(address.port) || Number(address.port) < 1 || Number(address.port) > 65535
    || typeof address.certificatePin !== 'string' || !/^sha256\/[A-Za-z0-9+/]{43}=$/.test(address.certificatePin)
    || typeof item.serverId !== 'string' || !/^lgh_[A-Za-z0-9_-]{43}$/.test(item.serverId)
    || typeof item.serverName !== 'string' || item.serverName.length > 100
    || typeof item.displayName !== 'string' || item.displayName.length > 100) return null;
  // Project explicitly: never persist tokens or extra properties passed by a caller.
  return { connection: { host: address.host, port: Number(address.port), certificatePin: address.certificatePin },
    serverId: item.serverId, serverName: item.serverName, displayName: item.displayName };
}
async function readProfiles(): Promise<SavedServerProfile[]> {
  if (Platform.OS === 'web') return [...webProfiles.values()].map(value => ({ ...value, connection: { ...value.connection } }));
  const raw = await SecureStore.getItemAsync(PROFILES_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
    const envelope = parsed as Record<string, unknown>;
    if (envelope.version !== 1 || !Array.isArray(envelope.profiles)) return [];
    return envelope.profiles.slice(-16).flatMap(value => { const found = serverProfile(value); return found ? [found] : []; });
  } catch { return []; }
}
export async function loadServerProfiles(): Promise<SavedServerProfile[]> {
  await profileWrites;
  return readProfiles();
}
export async function saveServerProfile(value: SavedServerProfile): Promise<void> {
  const profile = serverProfile(value);
  if (!profile) throw new Error('Invalid saved server profile');
  const next = profileWrites.then(async () => {
    const key = serverProfileKey(profile);
    const profiles = [...(await readProfiles()).filter(item => serverProfileKey(item) !== key), profile].slice(-16);
    if (Platform.OS === 'web') {
      webProfiles.clear();
      for (const item of profiles) webProfiles.set(serverProfileKey(item), item);
    } else {
      await SecureStore.setItemAsync(PROFILES_KEY, JSON.stringify({ version: 1, profiles }), {
        keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
      });
    }
  });
  profileWrites = next.catch(() => undefined);
  return next;
}
