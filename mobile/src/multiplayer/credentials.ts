import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type { CredentialVault, StoredCredentials } from '@little-game-hub/multiplayer-client';

const webMemory = new Map<string, StoredCredentials>();
const SECURE_KEY = 'lgh_lan_credentials_v1';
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
  return {
    async load(key) {
      const found = (await envelopes()).find(value => value.identity === key);
      return found ? { ...found.credentials } : null;
    },
    async save(key, value) {
      const values = (await envelopes()).filter(item => item.identity !== key);
      values.push({ identity: key, credentials: { ...value } }); await write(values);
    },
    async remove(key) { await write((await envelopes()).filter(item => item.identity !== key)); },
  };
}
