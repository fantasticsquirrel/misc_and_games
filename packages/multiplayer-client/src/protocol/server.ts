import { ClientError } from '../errors.js';
import { record } from './wire.js';

export const APP_PROTOCOL_VERSION = 3 as const;

export const SUPPORTED_GAMES = {
  'battleship.naval.v1': {
    title: 'Battleship',
    moduleVersion: '1.0.0',
    rulesVersion: 'naval-1',
    stateSchemaVersion: '1',
    playerCount: {
      min: 2,
      max: 2
    },
    capabilities: ['battleship-grid-v1', 'battleship-quick-fleet-v1', 'private-fleets', 'computer-seats', 'module-resignation']
  },
  'chess.casual.v1': {
    title: 'Chess',
    moduleVersion: '1.0.0',
    rulesVersion: 'casual-1',
    stateSchemaVersion: '1',
    playerCount: {
      min: 2,
      max: 2
    },
    capabilities: ['square-board', 'chess-casual-v1']
  },
  'checkers.american.v1': {
    title: 'Checkers',
    moduleVersion: '1.0.0',
    rulesVersion: 'american-english-1',
    stateSchemaVersion: '1',
    playerCount: {
      min: 2,
      max: 2
    },
    capabilities: ['square-board', 'checkers-american-v1']
  },
  'capture-globe.conquest.v1': {
    title: 'Capture the Globe',
    moduleVersion: '1.0.0',
    rulesVersion: 'conquest-1',
    stateSchemaVersion: '1',
    playerCount: {
      min: 2,
      max: 8
    },
    capabilities: ['capture-map', 'capture-conquest-v1', 'private-hands', 'computer-seats', 'module-resignation', 'server-seeded-rng']
  }
} as const;

export type SupportedGameId = keyof typeof SUPPORTED_GAMES;

export interface ServerConnection {
  readonly host: string;
  readonly port: number;
  readonly certificatePin: string;
}

export interface ServerGameManifest {
  readonly gameId: string;
  readonly moduleVersion: string;
  readonly rulesVersion: string;
  readonly stateSchemaVersion: string;
  readonly playerCount: {
    readonly min: number;
    readonly max: number;
  };
  readonly spectatorPolicy: string;
  readonly clientCapabilities: readonly string[];
}

export interface ServerIdentity {
  readonly protocolVersion: typeof APP_PROTOCOL_VERSION;
  readonly serverId: string;
  readonly serverName: string;
  readonly certificatePin: string;
  readonly games: readonly ServerGameManifest[];
  readonly pairingApproval?: boolean;
}

function normalizedPin(value: string): string {
  const pin = value.trim(), body = pin.startsWith('sha256/') ? pin.slice(7) : pin;
  if (!/^[A-Za-z0-9+/]{43}=$/.test(body)) throw new ClientError('invalid-certificate-pin');
  return `sha256/${body}`;
}

export function checkedConnection(value: ServerConnection): ServerConnection {
  const host = value.host.trim().toLowerCase();
  const ipv4 = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) && host.split('.').every(part => String(Number(part)) === part && Number(part) <= 255);
  const octets = ipv4 ? host.split('.').map(Number) : [];
  const localIpv4 = ipv4 && (octets[0] === 127 || octets[0] === 10 || (octets[0] === 172 && octets[1]! >= 16 && octets[1]! <= 31) || (octets[0] === 192 && octets[1] === 168));
  // Keep selection bound to an explicit private address: no DNS rebinding,
  // proxy routing, public resolution, or unintended IPv6 fallback.
  if (!localIpv4 || host === '0.0.0.0' || !Number.isInteger(value.port) || value.port < 1 || value.port > 65535) throw new ClientError('invalid-server-address');
  return { host, port: value.port, certificatePin: normalizedPin(value.certificatePin) };
}

export function parseServerIdentity(body: unknown, expectedPin: string): ServerIdentity {
  if (record(body) && body.protocolVersion !== APP_PROTOCOL_VERSION) throw new ClientError('server-update-required');
  if (!record(body) || typeof body.serverId !== 'string' || !/^lgh_[A-Za-z0-9_-]{43}$/.test(body.serverId)
    || typeof body.serverName !== 'string' || !body.serverName.trim() || body.serverName.length > 64 || typeof body.certificatePin !== 'string'
    || normalizedPin(body.certificatePin) !== expectedPin || !Array.isArray(body.games) || body.games.length > 32) throw new ClientError('server-identity-mismatch');
  const games: ServerGameManifest[] = body.games.map(value => {
    if (!record(value) || typeof value.gameId !== 'string' || typeof value.moduleVersion !== 'string' || typeof value.rulesVersion !== 'string'
      || typeof value.stateSchemaVersion !== 'string' || !record(value.playerCount) || !Number.isInteger(value.playerCount.min)
      || !Number.isInteger(value.playerCount.max) || Number(value.playerCount.min) < 1 || Number(value.playerCount.max) > 16
      || Number(value.playerCount.min) > Number(value.playerCount.max) || !['allowed', 'forbidden'].includes(String(value.spectatorPolicy))
      || !Array.isArray(value.clientCapabilities) || value.clientCapabilities.some(item => typeof item !== 'string' || item.length > 64)) throw new ClientError('invalid-server-capabilities');
    return value as unknown as ServerGameManifest;
  });
  if (body.pairingApproval !== undefined && typeof body.pairingApproval !== 'boolean') throw new ClientError('invalid-server-capabilities');
  return { protocolVersion: APP_PROTOCOL_VERSION, serverId: body.serverId, serverName: body.serverName, certificatePin: expectedPin, games, ...(body.pairingApproval === true ? {pairingApproval: true} : {}) };
}

export function requireSupported(identity: ServerIdentity, gameId: SupportedGameId): void {
  const expected = SUPPORTED_GAMES[gameId], actual = identity.games.find(game => game.gameId === gameId);
  if (!actual) throw new ClientError('game-not-supported');
  if (actual.moduleVersion !== expected.moduleVersion || actual.rulesVersion !== expected.rulesVersion || actual.stateSchemaVersion !== expected.stateSchemaVersion
    || actual.playerCount.min !== expected.playerCount.min || actual.playerCount.max !== expected.playerCount.max || actual.spectatorPolicy !== 'allowed'
    || expected.capabilities.some(capability => !actual.clientCapabilities.includes(capability))) throw new ClientError('game-update-required');
}
