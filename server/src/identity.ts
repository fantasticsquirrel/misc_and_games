import type { DatabasePool as Pool, DatabaseClient as PoolClient } from './database-types.js';
import { transaction } from './database.js';
import { DomainError } from './errors.js';
import { PairingRequestService } from './pairing-requests.js';
import {
  createCredential,
  normalizeDisplayName,
  randomId,
  validCredential,
  type SecretHasher,
} from './security.js';

export interface AuthenticatedSession {
  readonly sessionId: string;
  readonly deviceId: string;
  readonly playerId: string;
  readonly displayName: string;
}

export interface PairedIdentity extends AuthenticatedSession {
  readonly deviceCredential: string;
  readonly sessionToken: string;
  readonly sessionExpiresAt: string;
}

export interface IssuedPairing {
  readonly pairingCode: string;
  readonly expiresAt: string;
}

export interface IdentityOptions {
  readonly sessionTtlMs?: number;
  readonly pairingTtlMs?: number;
}

export class IdentityService {
  readonly pairingRequests: PairingRequestService;
  readonly #sessionTtlMs: number;
  readonly #pairingTtlMs: number;

  constructor(
    readonly pool: Pool,
    readonly hasher: SecretHasher,
    options: IdentityOptions = {},
  ) {
    this.#sessionTtlMs = options.sessionTtlMs ?? 12 * 60 * 60 * 1_000;
    this.#pairingTtlMs = options.pairingTtlMs ?? 5 * 60 * 1_000;
    if (this.#sessionTtlMs < 1_000 || this.#sessionTtlMs > 24 * 60 * 60 * 1_000) throw new Error('Invalid session TTL');
    if (this.#pairingTtlMs < 1_000 || this.#pairingTtlMs > 15 * 60 * 1_000) throw new Error('Invalid pairing TTL');
    this.pairingRequests = new PairingRequestService(pool, hasher, (client, name, label) => this.#insertIdentity(client, name, label));
  }

  /** Local operator action. It is deliberately not exposed by the network transport. */
  async issuePairingCode(displayName: string): Promise<IssuedPairing> {
    const normalized = normalizeDisplayName(displayName);
    const pairingCode = createCredential('pair');
    const expiresAt = new Date(Date.now() + this.#pairingTtlMs);
    await this.pool.query(
      `INSERT INTO pairing_codes (id, code_hash, display_name, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [randomId(), this.hasher.hash('pairing', pairingCode), normalized, expiresAt],
    );
    return { pairingCode, expiresAt: expiresAt.toISOString() };
  }

  async redeemPairingCode(pairingCode: string, deviceLabel: string): Promise<PairedIdentity> {
    if (!validCredential(pairingCode, 'pair')) throw new DomainError('invalid-pairing-code', 401);
    const label = deviceLabel.normalize('NFKC').trim();
    if (!label || label.length > 64 || /[\u0000-\u001f\u007f]/.test(label)) throw new DomainError('invalid-request', 400);
    return transaction(this.pool, async client => {
      const pairing = await client.query<{
        id: string; display_name: string; expired: boolean; consumed_at: Date | null;
      }>(
        `SELECT id, display_name, consumed_at, expires_at <= clock_timestamp() AS expired
           FROM pairing_codes WHERE code_hash = $1 FOR UPDATE`,
        [this.hasher.hash('pairing', pairingCode)],
      );
      const row = pairing.rows[0];
      if (!row) throw new DomainError('invalid-pairing-code', 401);
      if (row.consumed_at) throw new DomainError('pairing-code-consumed', 401);
      if (row.expired) throw new DomainError('pairing-code-expired', 401);

      await client.query('UPDATE pairing_codes SET consumed_at = clock_timestamp() WHERE id = $1', [row.id]);
      return this.#insertIdentity(client, row.display_name, label);
    });
  }

  async resumeDevice(deviceCredential: string): Promise<PairedIdentity> {
    if (!validCredential(deviceCredential, 'dev')) throw new DomainError('authentication-required', 401);
    return transaction(this.pool, async client => {
      const result = await client.query<{
        id: string; player_id: string; display_name: string; revoked_at: Date | null;
      }>(
        `SELECT d.id, d.player_id, d.revoked_at, p.display_name
           FROM devices d JOIN players p ON p.id = d.player_id
          WHERE d.credential_hash = $1 FOR UPDATE OF d`,
        [this.hasher.hash('device', deviceCredential)],
      );
      const device = result.rows[0];
      if (!device) throw new DomainError('authentication-required', 401);
      if (device.revoked_at) throw new DomainError('device-revoked', 401);
      const session = await this.#insertSession(client, device.id);
      await client.query('UPDATE devices SET last_seen_at = clock_timestamp() WHERE id = $1', [device.id]);
      return {
        sessionId: session.sessionId,
        deviceId: device.id,
        playerId: device.player_id,
        displayName: device.display_name,
        deviceCredential,
        sessionToken: session.sessionToken,
        sessionExpiresAt: session.expiresAt,
      };
    });
  }

  async revokeSession(sessionToken: string): Promise<void> {
    if (!validCredential(sessionToken, 'sess')) throw new DomainError('authentication-required', 401);
    await transaction(this.pool, async client => {
      const session = await this.lockSession(client, sessionToken);
      await client.query('UPDATE sessions SET revoked_at = clock_timestamp() WHERE id = $1', [session.sessionId]);
    });
  }

  async validateSession(sessionToken: string): Promise<AuthenticatedSession> {
    return transaction(this.pool, async client => {
      const session = await this.lockSession(client, sessionToken);
      await this.assertSessionCurrent(client, session.sessionId);
      return session;
    });
  }

  async lockSession(client: PoolClient, sessionToken: string): Promise<AuthenticatedSession> {
    if (!validCredential(sessionToken, 'sess')) throw new DomainError('authentication-required', 401);
    const result = await client.query<{
      session_id: string; device_id: string; player_id: string; display_name: string;
      session_revoked_at: Date | null; device_revoked_at: Date | null; expired: boolean;
    }>(
      `SELECT s.id AS session_id, d.id AS device_id, d.player_id, p.display_name,
              s.revoked_at AS session_revoked_at, d.revoked_at AS device_revoked_at,
              s.expires_at <= clock_timestamp() AS expired
         FROM sessions s
         JOIN devices d ON d.id = s.device_id
         JOIN players p ON p.id = d.player_id
        WHERE s.token_hash = $1
        FOR SHARE OF s, d`,
      [this.hasher.hash('session', sessionToken)],
    );
    const row = result.rows[0];
    if (!row) throw new DomainError('authentication-required', 401);
    if (row.session_revoked_at) throw new DomainError('session-revoked', 401);
    if (row.device_revoked_at) throw new DomainError('device-revoked', 401);
    if (row.expired) throw new DomainError('session-expired', 401);
    return {
      sessionId: row.session_id,
      deviceId: row.device_id,
      playerId: row.player_id,
      displayName: row.display_name,
    };
  }

  async assertSessionCurrent(client: PoolClient, sessionId: string): Promise<void> {
    const result = await client.query<{ session_revoked: boolean; device_revoked: boolean; expired: boolean }>(
      `SELECT s.revoked_at IS NOT NULL AS session_revoked,
              d.revoked_at IS NOT NULL AS device_revoked,
              s.expires_at <= clock_timestamp() AS expired
         FROM sessions s JOIN devices d ON d.id = s.device_id WHERE s.id = $1
         FOR SHARE OF s, d`,
      [sessionId],
    );
    const row = result.rows[0];
    if (!row || row.session_revoked) throw new DomainError('session-revoked', 401);
    if (row.device_revoked) throw new DomainError('device-revoked', 401);
    if (row.expired) throw new DomainError('session-expired', 401);
  }

  async #insertIdentity(client: PoolClient, displayName: string, deviceLabel: string): Promise<PairedIdentity> {
    const playerId = randomId(), deviceId = randomId(), deviceCredential = createCredential('dev');
    await client.query('INSERT INTO players (id, display_name) VALUES ($1, $2)', [playerId, displayName]);
    await client.query(
      'INSERT INTO devices (id, player_id, label, credential_hash) VALUES ($1, $2, $3, $4)',
      [deviceId, playerId, deviceLabel, this.hasher.hash('device', deviceCredential)],
    );
    const session = await this.#insertSession(client, deviceId);
    return { sessionId: session.sessionId, deviceId, playerId, displayName, deviceCredential,
      sessionToken: session.sessionToken, sessionExpiresAt: session.expiresAt };
  }

  async #insertSession(client: PoolClient, deviceId: string): Promise<{
    sessionId: string; sessionToken: string; expiresAt: string;
  }> {
    const sessionId = randomId();
    const sessionToken = createCredential('sess');
    const expiresAt = new Date(Date.now() + this.#sessionTtlMs);
    await client.query(
      `INSERT INTO sessions (id, device_id, token_hash, expires_at) VALUES ($1, $2, $3, $4)`,
      [sessionId, deviceId, this.hasher.hash('session', sessionToken), expiresAt],
    );
    return { sessionId, sessionToken, expiresAt: expiresAt.toISOString() };
  }
}
