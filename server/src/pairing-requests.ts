import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { DatabasePool as Pool, DatabaseClient as PoolClient } from './database-types.js';
import { transaction } from './database.js';
import { DomainError } from './errors.js';
import type { PairedIdentity } from './identity.js';
import { randomId, type SecretHasher } from './security.js';

export const PAIRING_REQUEST_TTL_SECONDS = 300;
export const PAIRING_REQUEST_CANCEL_GRACE_SECONDS = 300;
export const PAIRING_REQUEST_MAX_TOTAL = 64;
export const PAIRING_REQUEST_MAX_SOURCE = 4;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PROOF = /^req_[A-Za-z0-9_-]{43}$/;
const SNAPSHOT_FIELDS = ['comparisonCode', 'deviceLabel', 'displayName', 'expiresAt', 'requestId'];

export type PairingRequestStatus = 'pending' | 'approved' | 'denied' | 'cancelled' | 'completed';
export interface PairingRequestSnapshot {
  readonly requestId: string;
  readonly displayName: string;
  readonly deviceLabel: string;
  readonly comparisonCode: string;
  readonly expiresAt: string;
}
export interface PairingRequestView extends PairingRequestSnapshot { readonly status: PairingRequestStatus }
interface RequestRow {
  id: string; proof_hash: string; source_hash: string; display_name: string; device_label: string;
  comparison_code: string; expires_at: Date; status: PairingRequestStatus; expired: boolean; cleanup_expired: boolean; device_id: string | null;
}

export function normalizePairingRequestName(value: string, maximum: number): string {
  if (typeof value !== 'string' || value.length > maximum * 4 || /\p{C}/u.test(value)) throw new DomainError('invalid-request', 400);
  const normalized = value.normalize('NFKC').trim().replace(/\s+/gu, ' ');
  if (!normalized || normalized.length > maximum || /\p{C}/u.test(normalized)) throw new DomainError('invalid-request', 400);
  return normalized;
}

export function parsePairingRequestSnapshot(value: unknown): PairingRequestSnapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).sort().join(',') !== SNAPSHOT_FIELDS.join(',')) throw new DomainError('invalid-request', 400);
  const row = value as Record<string, unknown>;
  if (typeof row.requestId !== 'string' || !UUID.test(row.requestId)
    || typeof row.comparisonCode !== 'string' || !/^[0-9]{6}$/.test(row.comparisonCode)
    || typeof row.expiresAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(row.expiresAt)
    || !Number.isFinite(Date.parse(row.expiresAt)) || new Date(row.expiresAt).toISOString() !== row.expiresAt
    || typeof row.displayName !== 'string' || normalizePairingRequestName(row.displayName, 40) !== row.displayName
    || typeof row.deviceLabel !== 'string' || normalizePairingRequestName(row.deviceLabel, 64) !== row.deviceLabel) {
    throw new DomainError('invalid-request', 400);
  }
  return row as unknown as PairingRequestSnapshot;
}

function snapshot(row: RequestRow): PairingRequestSnapshot {
  return { requestId: row.id, displayName: row.display_name, deviceLabel: row.device_label,
    comparisonCode: row.comparison_code, expiresAt: row.expires_at.toISOString() };
}
function view(row: RequestRow): PairingRequestView { return { ...snapshot(row), status: row.status }; }

/** A bounded, short-lived approval exchange, never a permanent LAN pairing credential. */
export class PairingRequestService {
  constructor(
    readonly pool: Pool,
    readonly hasher: SecretHasher,
    private readonly issueIdentity: (client: PoolClient, displayName: string, deviceLabel: string) => Promise<PairedIdentity>,
  ) {}

  async create(source: string, displayName: string, deviceLabel: string): Promise<PairingRequestView & { requestProof: string }> {
    const name = normalizePairingRequestName(displayName, 40), label = normalizePairingRequestName(deviceLabel, 64);
    if (!source || source.length > 128) throw new DomainError('invalid-request', 400);
    const requestProof = `req_${randomBytes(32).toString('base64url')}`;
    const sourceHash = this.hasher.hash('pairing', `request-source:${source}`);
    return transaction(this.pool, async client => {
      // This single, fixed advisory lock makes count limits and comparison-code
      // uniqueness atomic across processes. No user value chooses the lock key.
      await client.query('SELECT pg_advisory_xact_lock(1279742034, 1)');
      // Keep only completed mappings for a bounded cancellation grace, so a
      // completion that crosses the original deadline can still be revoked.
      await client.query(`DELETE FROM pairing_requests WHERE
        (device_id IS NULL AND expires_at <= clock_timestamp())
        OR expires_at + interval '300 seconds' <= clock_timestamp()`);
      const rows = await client.query<{ source_hash: string; comparison_code: string }>(
        'SELECT source_hash, comparison_code FROM pairing_requests',
      );
      // Terminal rows count until expiry too, so cancel/deny cannot bypass the
      // fixed storage bound or the source creation budget.
      if (rows.rows.length >= PAIRING_REQUEST_MAX_TOTAL
        || rows.rows.filter(row => row.source_hash === sourceHash).length >= PAIRING_REQUEST_MAX_SOURCE) {
        throw new DomainError('rate-limited', 429);
      }
      const existing = new Set(rows.rows.map(row => row.comparison_code));
      let comparisonCode: string | undefined;
      for (let attempt = 0; attempt < 32; attempt += 1) {
        const candidate = String(randomInt(1_000_000)).padStart(6, '0');
        if (!existing.has(candidate)) { comparisonCode = candidate; break; }
      }
      if (!comparisonCode) throw new DomainError('rate-limited', 429);
      const inserted = await client.query<RequestRow>(
        `INSERT INTO pairing_requests (id, proof_hash, source_hash, display_name, device_label, comparison_code, status, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending', date_trunc('milliseconds', clock_timestamp()) + interval '300 seconds')
         RETURNING *, false AS expired`,
        [randomId(), this.hasher.hash('pairing', `request-proof:${requestProof}`), sourceHash, name, label, comparisonCode],
      );
      return { ...view(inserted.rows[0]!), requestProof };
    });
  }

  async #lockOwned(client: PoolClient, requestId: string, requestProof: string, cancellation = false): Promise<RequestRow> {
    if (typeof requestId !== 'string' || !UUID.test(requestId) || typeof requestProof !== 'string' || !PROOF.test(requestProof)) {
      throw new DomainError('invalid-pairing-request', 401);
    }
    const supplied = Buffer.from(this.hasher.hash('pairing', `request-proof:${requestProof}`), 'hex');
    const result = await client.query<RequestRow>(
      `SELECT *, expires_at <= clock_timestamp() AS expired,
         expires_at + interval '300 seconds' <= clock_timestamp() AS cleanup_expired
       FROM pairing_requests WHERE id = $1 FOR UPDATE`, [requestId],
    );
    const row = result.rows[0];
    const expected = row ? Buffer.from(row.proof_hash, 'hex') : Buffer.alloc(32);
    const matches = expected.length === supplied.length && timingSafeEqual(expected, supplied);
    const inCancellationGrace = cancellation && row?.device_id && !row.cleanup_expired;
    if (!row || !matches || (row.expired && !inCancellationGrace)) throw new DomainError('invalid-pairing-request', 401);
    return row;
  }

  async status(requestId: string, requestProof: string): Promise<PairingRequestView> {
    return transaction(this.pool, async client => view(await this.#lockOwned(client, requestId, requestProof)));
  }

  /** Local authorized operator only: the LAN transport never exposes listing or decisions. */
  async list(): Promise<{ schemaVersion: 1; observedAt: string; requests: PairingRequestSnapshot[] }> {
    const result = await this.pool.query<RequestRow>(
      `SELECT *, false AS expired FROM pairing_requests WHERE status = 'pending' AND expires_at > clock_timestamp()
       ORDER BY created_at, id LIMIT 64`,
    );
    const observedAt = new Date();
    return { schemaVersion: 1, observedAt: observedAt.toISOString(),
      requests: result.rows.filter(row => row.expires_at.getTime() > observedAt.getTime()).map(snapshot) };
  }

  async decide(expectedValue: unknown, decision: 'approve' | 'deny'): Promise<{ requestId: string; status: 'approved' | 'denied' }> {
    const expected = parsePairingRequestSnapshot(expectedValue);
    if (decision !== 'approve' && decision !== 'deny') throw new DomainError('invalid-request', 400);
    return transaction(this.pool, async client => {
      const result = await client.query<RequestRow>(
        'SELECT *, expires_at <= clock_timestamp() AS expired FROM pairing_requests WHERE id = $1 FOR UPDATE', [expected.requestId],
      );
      const row = result.rows[0];
      if (!row || row.expired || row.status !== 'pending'
        || JSON.stringify(snapshot(row)) !== JSON.stringify({ requestId: expected.requestId, displayName: expected.displayName,
          deviceLabel: expected.deviceLabel, comparisonCode: expected.comparisonCode, expiresAt: expected.expiresAt })) {
        throw new DomainError('invalid-pairing-request', 401);
      }
      const status = decision === 'approve' ? 'approved' : 'denied';
      await client.query('UPDATE pairing_requests SET status = $2 WHERE id = $1', [row.id, status]);
      return { requestId: row.id, status };
    });
  }

  async complete(requestId: string, requestProof: string): Promise<PairedIdentity> {
    return transaction(this.pool, async client => {
      const row = await this.#lockOwned(client, requestId, requestProof);
      if (row.status === 'completed') throw new DomainError('pairing-request-completed', 409);
      if (row.status !== 'approved') throw new DomainError('pairing-request-not-approved', 409);
      const identity = await this.issueIdentity(client, row.display_name, row.device_label);
      await client.query("UPDATE pairing_requests SET status = 'completed', device_id = $2 WHERE id = $1", [row.id, identity.deviceId]);
      return identity;
    });
  }

  async cancel(requestId: string, requestProof: string): Promise<{ cancelled: true }> {
    return transaction(this.pool, async client => {
      const row = await this.#lockOwned(client, requestId, requestProof, true);
      // Cancellation wins even if completion committed just before the UI closed.
      // It can revoke only this request's newly created device, never other devices.
      if (row.device_id) {
        await client.query('UPDATE devices SET revoked_at = COALESCE(revoked_at, clock_timestamp()) WHERE id = $1', [row.device_id]);
        await client.query('UPDATE sessions SET revoked_at = COALESCE(revoked_at, clock_timestamp()) WHERE device_id = $1', [row.device_id]);
      }
      await client.query("UPDATE pairing_requests SET status = 'cancelled' WHERE id = $1", [row.id]);
      return { cancelled: true };
    });
  }
}
