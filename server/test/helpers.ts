import { readFile } from 'node:fs/promises';
import { request as httpsRequest, type Agent as HttpsAgent } from 'node:https';
import { once } from 'node:events';
import { Pool } from 'pg';
import { WebSocket } from 'ws';
import type { MatchLifecycleAction } from '@little-game-hub/protocol';
import {
  applySchema,
  createSecretHasher,
  GameRegistry,
  IdentityService,
  LobbyService,
  MatchCoordinator,
  type PairedIdentity,
} from '../src/index.js';
import { testCounterModule, TEST_GAME_ID } from './test-game.js';

export interface Services {
  pool: Pool;
  identities: IdentityService;
  lobby: LobbyService;
  coordinator: MatchCoordinator;
  registry: GameRegistry;
}

export async function createServices(): Promise<Services> {
  const socket = process.env.TEST_PG_SOCKET;
  const hashKey = process.env.TEST_HASH_KEY_B64;
  if (!socket || !hashKey) throw new Error('PostgreSQL test runner environment is required');
  const pool = new Pool({ host: socket, database: 'postgres', user: process.env.TEST_PG_USER, max: 12 });
  await applySchema(pool);
  const hasher = createSecretHasher(Buffer.from(hashKey, 'base64'));
  const identities = new IdentityService(pool, hasher);
  const registry = new GameRegistry([testCounterModule]);
  return {
    pool,
    identities,
    registry,
    lobby: new LobbyService(pool, identities, registry, hasher),
    coordinator: new MatchCoordinator(pool, identities, registry, hasher),
  };
}

export async function resetDatabase(pool: Pool): Promise<void> {
  await pool.query(`TRUNCATE bot_advance_receipts, command_receipts, match_events, match_seats, rematch_links, matches, room_seats,
    room_departure_receipts,
    room_members, rooms, pairing_requests, sessions, devices, players, pairing_codes RESTART IDENTITY CASCADE`);
}

export async function pair(services: Services, name: string): Promise<PairedIdentity> {
  const issued = await services.identities.issuePairingCode(name);
  return services.identities.redeemPairingCode(issued.pairingCode, `${name} test device`);
}

export async function setupMatch(services: Services, includeSpectator = true): Promise<{
  host: PairedIdentity;
  guest: PairedIdentity;
  spectator: PairedIdentity;
  outsider: PairedIdentity;
  roomId: string;
  roomCode: string;
  matchId: string;
}> {
  const host = await pair(services, 'Host');
  const guest = await pair(services, 'Guest');
  const spectator = await pair(services, 'Spectator');
  const outsider = await pair(services, 'Outsider');
  const created = await services.lobby.createRoom(host.sessionToken, TEST_GAME_ID, { target: 4 });
  await services.lobby.joinRoom(guest.sessionToken, created.roomCode);
  if (includeSpectator) await services.lobby.joinRoom(spectator.sessionToken, created.roomCode);
  await services.lobby.claimSeat(host.sessionToken, created.room.id, 0);
  await services.lobby.claimSeat(guest.sessionToken, created.room.id, 1);
  await services.lobby.setReady(host.sessionToken, created.room.id, true);
  await services.lobby.setReady(guest.sessionToken, created.room.id, true);
  const started = await services.lobby.startMatch(host.sessionToken, created.room.id);
  return {
    host, guest, spectator, outsider, roomId: created.room.id, roomCode: created.roomCode, matchId: started.matchId,
  };
}

export function action(matchId: string, commandId: string, expectedRevision: number, amount = 1) {
  return {
    protocolVersion: 3 as const,
    type: 'game.action' as const,
    matchId,
    commandId,
    expectedRevision,
    action: { type: 'advance', amount },
  };
}

export function lifecycle(matchId: string, commandId: string, expectedRevision: number, action: MatchLifecycleAction) {
  return {
    protocolVersion: 3 as const,
    type: 'match.lifecycle' as const,
    matchId,
    commandId,
    expectedRevision,
    action,
  };
}

export async function tlsMaterial(): Promise<{ key: Buffer; cert: Buffer }> {
  const keyPath = process.env.TEST_TLS_KEY;
  const certPath = process.env.TEST_TLS_CERT;
  if (!keyPath || !certPath) throw new Error('TLS test material is required');
  return { key: await readFile(keyPath), cert: await readFile(certPath) };
}

export async function httpsJson(options: {
  origin: string;
  method: string;
  path: string;
  ca?: Buffer;
  token?: string;
  body?: unknown;
  requestOrigin?: string;
  requestOrigins?: string[];
  headers?: Readonly<Record<string, string>>;
  agent?: HttpsAgent;
}): Promise<{
  status: number;
  headers: import('node:http').IncomingHttpHeaders;
  body: unknown;
  reusedSocket: boolean;
}> {
  const url = new URL(options.path, options.origin);
  const payload = options.body === undefined ? undefined : Buffer.from(JSON.stringify(options.body));
  return new Promise((resolve, reject) => {
    const request = httpsRequest({
      hostname: url.hostname,
      port: url.port,
      path: `${url.pathname}${url.search}`,
      method: options.method,
      ca: options.ca,
      agent: options.agent,
      rejectUnauthorized: true,
      headers: {
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {}),
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        ...(options.requestOrigins ? { Origin: options.requestOrigins }
          : options.requestOrigin ? { Origin: options.requestOrigin } : {}),
        ...options.headers,
      },
    }, response => {
      const chunks: Buffer[] = [];
      response.on('data', chunk => chunks.push(Buffer.from(chunk)));
      response.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve({
          status: response.statusCode ?? 0,
          headers: response.headers,
          body: raw ? JSON.parse(raw) : null,
          reusedSocket: request.reusedSocket,
        });
      });
    });
    request.on('error', reject);
    if (payload) request.end(payload);
    else request.end();
  });
}

export async function openWebSocket(origin: string, cert: Buffer, token: string): Promise<WebSocket> {
  const url = origin.replace(/^https:/, 'wss:') + '/v1/live';
  const socket = new WebSocket(url, {
    ca: cert,
    rejectUnauthorized: true,
    origin: 'https://app.test',
    headers: { Authorization: `Bearer ${token}` },
  });
  await once(socket, 'open');
  return socket;
}

export async function nextMessage(socket: WebSocket): Promise<Record<string, unknown>> {
  const [data] = await once(socket, 'message') as [Buffer];
  return JSON.parse(data.toString('utf8')) as Record<string, unknown>;
}
