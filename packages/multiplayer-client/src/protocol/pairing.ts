import { ClientError } from '../errors.js';
import { exact, record, UUID } from './wire.js';

export interface StoredCredentials {
  readonly deviceCredential: string;
  readonly sessionToken: string;
  readonly sessionExpiresAt: string;
  readonly playerId: string;
  readonly displayName: string;
}

export interface CredentialVault {
  load(key: string): Promise<StoredCredentials | null>;
  save(key: string, credentials: StoredCredentials): Promise<void>;
  remove(key: string): Promise<void>;
  removeIfMatches?(key: string, deviceCredential: string): Promise<void>;
}

export interface PairingRequestView {
  readonly requestId: string;
  readonly comparisonCode: string;
  readonly displayName: string;
  readonly deviceLabel: string;
  readonly expiresAt: string;
  readonly status: 'pending' | 'approved' | 'denied' | 'cancelled' | 'completed';
}

export interface PendingPairingRequest extends PairingRequestView {
  readonly requestProof: string;
}

export function pairingNames(displayName: string, deviceLabel: string) {
  if (/\p{C}/u.test(displayName + deviceLabel)) throw new ClientError('invalid-pairing-name');
  const name = displayName.normalize('NFKC').trim().replace(/\s+/gu, ' ');
  const label = deviceLabel.normalize('NFKC').trim().replace(/\s+/gu, ' ');
  if (!name || name.length > 40 || !label || label.length > 64 || /\p{C}/u.test(name + label)) {
    throw new ClientError('invalid-pairing-name');
  }
  return { name, label };
}

export function parsePairingRequest(body: unknown, secret: true): PendingPairingRequest;
export function parsePairingRequest(body: unknown, secret: false): PairingRequestView;
export function parsePairingRequest(body: unknown, secret: boolean): PairingRequestView | PendingPairingRequest {
  const keys = ['requestId', 'comparisonCode', 'displayName', 'deviceLabel', 'expiresAt', 'status', ...(secret ? ['requestProof'] : [])];
  if (!record(body) || Object.keys(body).length !== keys.length || !exact(body, keys)
    || typeof body.requestId !== 'string' || !UUID.test(body.requestId)
    || typeof body.comparisonCode !== 'string' || !/^\d{6}$/.test(body.comparisonCode)
    || typeof body.displayName !== 'string' || !body.displayName.trim() || body.displayName.length > 40 || /\p{C}/u.test(body.displayName) || body.displayName !== body.displayName.normalize('NFKC').trim().replace(/\s+/gu, ' ')
    || typeof body.deviceLabel !== 'string' || !body.deviceLabel.trim() || body.deviceLabel.length > 64 || /\p{C}/u.test(body.deviceLabel) || body.deviceLabel !== body.deviceLabel.normalize('NFKC').trim().replace(/\s+/gu, ' ')
    || typeof body.expiresAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(body.expiresAt)
    || !Number.isFinite(Date.parse(body.expiresAt)) || new Date(body.expiresAt).toISOString() !== body.expiresAt
    || !['pending', 'approved', 'denied', 'cancelled', 'completed'].includes(String(body.status))
    || secret && (body.status !== 'pending' || typeof body.requestProof !== 'string' || !/^req_[A-Za-z0-9_-]{43}$/.test(body.requestProof))) throw new ClientError('invalid-pairing-request-response');
  // Reconstruct public data; never copy a proof into the observable snapshot.
  const view: PairingRequestView = {requestId: body.requestId, comparisonCode: body.comparisonCode, displayName: body.displayName, deviceLabel: body.deviceLabel, expiresAt: body.expiresAt, status: body.status as PairingRequestView['status']};
  return secret ? {...view, requestProof: body.requestProof as string} : view;
}

export function publicPairingRequest(request: PairingRequestView): PairingRequestView {
  return {requestId: request.requestId, comparisonCode: request.comparisonCode, displayName: request.displayName, deviceLabel: request.deviceLabel, expiresAt: request.expiresAt, status: request.status};
}

export function parseCredentials(value: unknown): StoredCredentials {
  if (!record(value) || typeof value.deviceCredential !== 'string' || !/^dev_[A-Za-z0-9_-]{43}$/.test(value.deviceCredential)
    || typeof value.sessionToken !== 'string' || !/^sess_[A-Za-z0-9_-]{43}$/.test(value.sessionToken) || typeof value.sessionExpiresAt !== 'string'
    || !Number.isFinite(Date.parse(value.sessionExpiresAt)) || typeof value.playerId !== 'string' || !UUID.test(value.playerId)
    || typeof value.displayName !== 'string' || !value.displayName.trim() || value.displayName.length > 40) throw new ClientError('invalid-identity-response');
  return value as unknown as StoredCredentials;
}
