import { createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';

const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const ROOM_CODE_LENGTH = 4;
export const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface SecretHasher {
  hash(domain: 'device' | 'pairing' | 'room' | 'session' | 'command', secret: string): string;
}

export function createSecretHasher(key: Buffer): SecretHasher {
  if (!Buffer.isBuffer(key) || key.length < 32) throw new Error('Credential hash key must contain at least 32 bytes');
  const material = Buffer.from(key);
  return {
    hash(domain, secret) {
      return createHmac('sha256', material).update(domain).update('\0').update(secret).digest('hex');
    },
  };
}

export function randomId(): string {
  return randomUUID();
}

export function createCredential(prefix: 'dev' | 'pair' | 'sess'): string {
  return `${prefix}_${randomBytes(TOKEN_BYTES).toString('base64url')}`;
}

export function validCredential(value: string, prefix: 'dev' | 'pair' | 'sess'): boolean {
  return value.startsWith(`${prefix}_`) && TOKEN_PATTERN.test(value.slice(prefix.length + 1));
}

/** Admission hint, not an authentication credential. Production uses unbiased CSPRNG draws. */
export function createRoomCode(integer: (maxExclusive: number) => number = randomInt): string {
  let result = '';
  for (let index = 0; index < ROOM_CODE_LENGTH; index += 1) result += ROOM_ALPHABET[integer(ROOM_ALPHABET.length)];
  return result;
}

export function validRoomCode(value: string): boolean {
  // Existing rooms keep their original ten-character code until its normal expiry.
  return /^(?:[A-HJ-NP-Z2-9]{4}|[A-HJ-NP-Z2-9]{10})$/.test(value);
}

export function normalizeRoomCode(value: string): string {
  // Do not turn Unicode lookalikes into otherwise valid ASCII codes.
  return value.trim().replace(/[a-z]/g, character => character.toUpperCase());
}

export function normalizeDisplayName(value: string): string {
  const normalized = value.normalize('NFKC').trim().replace(/\s+/g, ' ');
  if (normalized.length < 1 || normalized.length > 40 || /[\u0000-\u001f\u007f]/.test(normalized)) {
    throw new Error('Invalid display name');
  }
  return normalized;
}

export function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${stableJson(object[key])}`).join(',')}}`;
}

/** Inclusive-zero, exclusive-upper-bound cryptographic randomness for trusted modules. */
export const secureRandom = {
  cryptographic: true as const,
  integer(maxExclusive: number): number {
    if (!Number.isSafeInteger(maxExclusive) || maxExclusive <= 0 || maxExclusive > 2 ** 48) {
      throw new Error('Invalid random bound');
    }
    return randomInt(maxExclusive);
  },
};
