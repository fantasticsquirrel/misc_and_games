import { createHash, X509Certificate } from 'node:crypto';
import { createServer, type Server as HttpsServer } from 'node:https';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import type { SecureContextOptions } from 'node:tls';
import {
  PROTOCOL_VERSION,
  MAX_COMMAND_BYTES,
  parseClientCommand,
  parseComputerAdvanceCommand,
  parseRoomLeaveCommand,
} from '@little-game-hub/protocol';
import type { GameModuleManifest, JsonValue } from '@little-game-hub/game-core';
import { WebSocket, WebSocketServer } from 'ws';
import { MatchCoordinator } from './coordinator.js';
import { DomainError, isDomainError } from './errors.js';
import { parseSupportedCaptureMaps, type SupportedCaptureMaps } from './map-compatibility.js';
import { parseDiscoveryQuery } from './discovery.js';
import { IdentityService, type AuthenticatedSession } from './identity.js';
import { LobbyService } from './lobby.js';
import { ProductionNetworkPolicy } from './network-policy.js';
import { DEVICE_RECENT_REQUEST_MS, recordDeviceActivity, type DeviceConnectionObservation } from './device-status.js';

const MAX_HTTP_BODY_BYTES = 16 * 1024;
const MAX_JSON_DEPTH = 12;
const MAX_JSON_VALUES = 512;
const MAX_JSON_KEYS = 64;
const MAX_JSON_STRING_BYTES = 4 * 1024;
const MATCH_VIEW_PATH = /^\/v1\/matches\/([0-9a-f-]{36})$/;

export interface SecurityLogRecord {
  readonly event: 'auth-denied' | 'origin-denied' | 'rate-denied' | 'request-failed' | 'listening';
  readonly source: string;
  readonly code?: string;
}

export interface TransportLimits {
  readonly rateLimitPerMinute: number;
  readonly liveMessagesPerMinute: number;
  readonly maxSourceKeys: number;
  readonly maxTcpConnections: number;
  readonly maxConnections: number;
  readonly maxPendingUpgrades: number;
  readonly maxQueuedMessages: number;
  readonly maxSubscriptions: number;
  readonly maxBufferedBytes: number;
  readonly tlsHandshakeTimeoutMs: number;
  readonly requestTimeoutMs: number;
  readonly webSocketHeartbeatMs: number;
  readonly webSocketIdleTimeoutMs: number;
  readonly shutdownGraceMs: number;
}

const DEFAULT_LIMITS: TransportLimits = {
  rateLimitPerMinute: 120,
  liveMessagesPerMinute: 120,
  maxSourceKeys: 1024,
  maxTcpConnections: 48,
  maxConnections: 32,
  maxPendingUpgrades: 8,
  maxQueuedMessages: 16,
  maxSubscriptions: 16,
  maxBufferedBytes: 256 * 1024,
  tlsHandshakeTimeoutMs: 5_000,
  requestTimeoutMs: 10_000,
  webSocketHeartbeatMs: 5_000,
  webSocketIdleTimeoutMs: 15_000,
  shutdownGraceMs: 500,
};

interface CommonTransportOptions {
  readonly tls: Pick<SecureContextOptions, 'key' | 'cert' | 'ca'>;
  readonly allowedOrigin: string;
  readonly identities: IdentityService;
  readonly lobby: LobbyService;
  readonly coordinator: MatchCoordinator;
  readonly serverName?: string;
  readonly log?: (record: SecurityLogRecord) => void;
  readonly limits?: Partial<TransportLimits>;
  readonly readiness?: () => Promise<boolean>;
  /** Deprecated compatibility shorthand; prefer limits.rateLimitPerMinute. */
  readonly rateLimitPerMinute?: number;
}

export interface LoopbackTransportOptions extends CommonTransportOptions {}

export interface ProductionLanTransportOptions extends CommonTransportOptions {
  readonly networkPolicy: ProductionNetworkPolicy;
  readonly port: number;
}

interface TransportBoundary {
  readonly host: string;
  readonly port: number;
  readonly allowsSource: (address: string | undefined) => boolean;
}

export interface ServerIdentityView {
  readonly protocolVersion: typeof PROTOCOL_VERSION;
  readonly serverId: string;
  readonly serverName: string;
  readonly certificatePin: string;
  readonly pairingApproval: true;
  readonly games: readonly GameModuleManifest[];
}

interface LiveConnection {
  readonly socket: WebSocket;
  readonly sessionToken: string;
  readonly deviceId: string;
  readonly sessionId: string;
  readonly supportedMaps: SupportedCaptureMaps;
  readonly subscriptions: Map<string, number>;
  readonly messageLimiter: SlidingWindowLimiter;
  pendingMessages: number;
  pendingDeliveries: number;
  lastPongAt: number;
  authCheckInFlight: boolean;
  messageChain: Promise<void>;
  deliveryChain: Promise<void>;
}

class SlidingWindowLimiter {
  readonly #attempts = new Map<string, number[]>();
  constructor(readonly limit: number, readonly windowMs = 60_000, readonly maxKeys = 1024) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 10_000
      || !Number.isInteger(maxKeys) || maxKeys < 1 || maxKeys > 100_000) throw new Error('Invalid rate limit');
  }

  take(key: string): boolean {
    const now = Date.now();
    if (!this.#attempts.has(key) && this.#attempts.size >= this.maxKeys) {
      for (const [existingKey, timestamps] of this.#attempts) {
        if (timestamps.every(timestamp => now - timestamp >= this.windowMs)) this.#attempts.delete(existingKey);
      }
      if (this.#attempts.size >= this.maxKeys) return false;
    }
    const existing = this.#attempts.get(key) ?? [];
    const current = existing.filter(timestamp => now - timestamp < this.windowMs);
    if (current.length >= this.limit) {
      this.#attempts.set(key, current);
      return false;
    }
    current.push(now);
    this.#attempts.set(key, current);
    return true;
  }
}

function checkedLimits(options: CommonTransportOptions): TransportLimits {
  const limits = {
    ...DEFAULT_LIMITS,
    ...options.limits,
    ...(options.rateLimitPerMinute === undefined ? {} : { rateLimitPerMinute: options.rateLimitPerMinute }),
  };
  const positiveIntegers: Array<keyof TransportLimits> = [
    'rateLimitPerMinute', 'liveMessagesPerMinute', 'maxSourceKeys', 'maxTcpConnections', 'maxConnections',
    'maxPendingUpgrades', 'maxQueuedMessages', 'maxSubscriptions', 'maxBufferedBytes',
    'tlsHandshakeTimeoutMs', 'requestTimeoutMs', 'webSocketHeartbeatMs',
    'webSocketIdleTimeoutMs', 'shutdownGraceMs',
  ];
  if (positiveIntegers.some(key => !Number.isInteger(limits[key]) || limits[key] < 1)
    || limits.maxTcpConnections < limits.maxConnections
    || limits.webSocketIdleTimeoutMs <= limits.webSocketHeartbeatMs) {
    throw new Error('Invalid transport limits');
  }
  return limits;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && Object.keys(value).every(key => keys.includes(key));
}

function parseSinceRevisionQuery(url: URL): number {
  const queryNames = [...url.searchParams.keys()];
  if (queryNames.some(name => name !== 'sinceRevision') || url.searchParams.getAll('sinceRevision').length > 1) {
    throw new DomainError('invalid-request', 400);
  }
  const rawRevision = url.searchParams.get('sinceRevision');
  if (rawRevision === null) return 0;
  if (!/^\d+$/.test(rawRevision)) throw new DomainError('invalid-request', 400);
  const sinceRevision = Number(rawRevision);
  if (!Number.isSafeInteger(sinceRevision)) throw new DomainError('invalid-request', 400);
  return sinceRevision;
}

function headerValues(request: IncomingMessage, name: string): string[] {
  const values: string[] = [];
  for (let index = 0; index < request.rawHeaders.length; index += 2) {
    if (request.rawHeaders[index]?.toLowerCase() === name.toLowerCase()) values.push(request.rawHeaders[index + 1] ?? '');
  }
  return values;
}

function hasForwardingHeaders(request: IncomingMessage): boolean {
  return request.rawHeaders.some((name, index) => index % 2 === 0 && (
    name.toLowerCase() === 'forwarded'
    || name.toLowerCase() === 'via'
    || name.toLowerCase() === 'x-real-ip'
    || name.toLowerCase() === 'cf-connecting-ip'
    || name.toLowerCase() === 'true-client-ip'
    || name.toLowerCase().startsWith('x-forwarded-')
  ));
}

function bearerToken(request: IncomingMessage): string {
  const values = headerValues(request, 'authorization');
  const value = values.length === 1 ? values[0] : null;
  if (!value?.startsWith('Bearer ') || value.length > 128) throw new DomainError('authentication-required', 401);
  const token = value.slice(7);
  if (!token || /\s/.test(token)) throw new DomainError('authentication-required', 401);
  return token;
}

function assertBoundedJson(value: unknown): void {
  const count = { value: 0 };
  const inspect = (candidate: unknown, depth: number): void => {
    count.value += 1;
    if (count.value > MAX_JSON_VALUES || depth > MAX_JSON_DEPTH) throw new DomainError('invalid-request', 400);
    if (candidate === null || typeof candidate === 'boolean') return;
    if (typeof candidate === 'number') {
      if (!Number.isFinite(candidate)) throw new DomainError('invalid-request', 400);
      return;
    }
    if (typeof candidate === 'string') {
      if (Buffer.byteLength(candidate, 'utf8') > MAX_JSON_STRING_BYTES) throw new DomainError('invalid-request', 400);
      return;
    }
    if (Array.isArray(candidate)) {
      for (const item of candidate) inspect(item, depth + 1);
      return;
    }
    if (!isObject(candidate)) throw new DomainError('invalid-request', 400);
    const keys = Object.keys(candidate);
    if (keys.length > MAX_JSON_KEYS) throw new DomainError('invalid-request', 400);
    for (const key of keys) {
      if (['__proto__', 'constructor', 'prototype'].includes(key) || Buffer.byteLength(key, 'utf8') > 64) {
        throw new DomainError('invalid-request', 400);
      }
      inspect(candidate[key], depth + 1);
    }
  };
  inspect(value, 0);
}

function securityHeaders(response: ServerResponse): void {
  response.setHeader('Strict-Transport-Security', 'max-age=31536000');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Referrer-Policy', 'no-referrer');
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  securityHeaders(response);
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(body));
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const contentTypes = headerValues(request, 'content-type');
  if (contentTypes.length !== 1 || contentTypes[0]!.split(';', 1)[0]!.trim().toLowerCase() !== 'application/json') {
    throw new DomainError('invalid-request', 400);
  }
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const raw of request) {
    const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    bytes += chunk.length;
    if (bytes > MAX_HTTP_BODY_BYTES) throw new DomainError('invalid-request', 413);
    chunks.push(chunk);
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    assertBoundedJson(value);
    return value;
  } catch (error) {
    if (isDomainError(error)) throw error;
    throw new DomainError('invalid-request', 400);
  }
}

function sourceOf(request: IncomingMessage): string {
  return request.socket.remoteAddress ?? 'unknown';
}

function publicError(error: unknown): { status: number; code: string } {
  if (isDomainError(error)) return { status: error.status, code: error.code };
  return { status: 500, code: 'internal-error' };
}

async function waitAtMost(task: Promise<unknown>, timeoutMs: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      task,
      new Promise<void>(resolve => { timer = setTimeout(resolve, timeoutMs); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

class TlsTransportCore {
  readonly #server: HttpsServer;
  readonly #webSockets = new WebSocketServer({ noServer: true, maxPayload: MAX_COMMAND_BYTES });
  readonly #connections = new Set<LiveConnection>();
  readonly #deviceActivity = new Map<string, DeviceConnectionObservation>();
  readonly #httpActivity = new Map<string, DeviceConnectionObservation>();
  #activityFlush: Promise<void> | undefined;
  readonly #tcpSockets = new Set<Socket>();
  readonly #applicationTasks = new Set<Promise<unknown>>();
  readonly #timeoutSockets = new WeakSet<Socket>();
  readonly #limiter: SlidingWindowLimiter;
  readonly #pairingRequestLimiter = new SlidingWindowLimiter(6, 60_000, 1024);
  readonly #log: (record: SecurityLogRecord) => void;
  readonly #limits: TransportLimits;
  readonly #heartbeat: NodeJS.Timeout;
  readonly #serverIdentity: ServerIdentityView;
  #pendingUpgrades = 0;
  #closing = false;
  #closePromise: Promise<void> | undefined;
  #readinessInFlight: Promise<boolean> | undefined;

  constructor(readonly options: CommonTransportOptions, readonly boundary: TransportBoundary) {
    const origin = new URL(options.allowedOrigin);
    const loopbackPreview = origin.protocol === 'http:' && origin.hostname === '127.0.0.1' && !!origin.port;
    if ((origin.protocol !== 'https:' && !loopbackPreview) || origin.origin !== options.allowedOrigin) {
      throw new Error('Allowed Origin must be exact HTTPS or an exact 127.0.0.1 preview origin');
    }
    this.#limits = checkedLimits(options);
    const rawCertificate = Array.isArray(options.tls.cert) ? options.tls.cert[0] : options.tls.cert;
    if (typeof rawCertificate !== 'string' && !Buffer.isBuffer(rawCertificate)) {
      throw new Error('A leaf TLS certificate is required');
    }
    const certificate = new X509Certificate(rawCertificate);
    const digest = createHash('sha256').update(certificate.publicKey.export({ type: 'spki', format: 'der' })).digest();
    const certificatePin = `sha256/${digest.toString('base64')}`;
    const serverName = options.serverName?.normalize('NFKC').trim() ?? 'Little Game Hub';
    if (!serverName || serverName.length > 64 || /[\u0000-\u001f\u007f]/.test(serverName)) {
      throw new Error('Invalid server name');
    }
    this.#serverIdentity = {
      protocolVersion: PROTOCOL_VERSION,
      serverId: `lgh_${digest.toString('base64url')}`,
      serverName,
      certificatePin,
      pairingApproval: true,
      games: options.coordinator.registry.manifests(),
    };
    this.#limiter = new SlidingWindowLimiter(
      this.#limits.rateLimitPerMinute, 60_000, this.#limits.maxSourceKeys,
    );
    this.#log = options.log ?? (() => undefined);
    this.#server = createServer({
      ...options.tls,
      minVersion: 'TLSv1.2',
      maxVersion: 'TLSv1.3',
      handshakeTimeout: this.#limits.tlsHandshakeTimeoutMs,
      requestCert: false,
    }, (request, response) => this.#track(this.#handleHttp(request, response)));
    this.#server.headersTimeout = Math.min(5_000, this.#limits.requestTimeoutMs);
    this.#server.requestTimeout = this.#limits.requestTimeoutMs;
    this.#server.keepAliveTimeout = Math.min(5_000, this.#limits.requestTimeoutMs);
    this.#server.maxRequestsPerSocket = 100;
    // prependListener is deliberate: reject the TCP peer before Node's HTTPS
    // connection listener can begin TLS parsing or allocate HTTP/WSS work.
    this.#server.prependListener('connection', socket => {
      const networkSocket = socket as Socket;
      if (this.#closing || !this.boundary.allowsSource(networkSocket.remoteAddress)
        || this.#tcpSockets.size >= this.#limits.maxTcpConnections) {
        networkSocket.destroy();
        return;
      }
      this.#tcpSockets.add(networkSocket);
      this.#armSocketTimeout(networkSocket, this.#limits.tlsHandshakeTimeoutMs);
      networkSocket.once('close', () => this.#tcpSockets.delete(networkSocket));
    });
    this.#server.on('secureConnection', socket => {
      this.#armSocketTimeout(socket, this.#limits.requestTimeoutMs);
    });
    this.#server.on('upgrade', (request, socket, head) => this.#track(this.#handleUpgrade(request, socket, head)));
    this.#heartbeat = setInterval(() => this.#track(this.#heartbeatConnections()), this.#limits.webSocketHeartbeatMs);
    this.#heartbeat.unref();
  }

  async listen(): Promise<{ readonly host: string; readonly port: number; readonly origin: string }> {
    if (this.#closing) throw new Error('Transport is closed');
    if (this.#server.listening) throw new Error('Already listening');
    await new Promise<void>((resolve, reject) => {
      this.#server.once('error', reject);
      this.#server.listen({ host: this.boundary.host, port: this.boundary.port, exclusive: true }, () => {
        this.#server.off('error', reject);
        resolve();
      });
    });
    const address = this.#server.address() as AddressInfo;
    this.#log({ event: 'listening', source: this.boundary.host });
    return { host: this.boundary.host, port: address.port, origin: `https://${this.boundary.host}:${address.port}` };
  }

  close(): Promise<void> {
    this.#closePromise ??= this.#performClose();
    return this.#closePromise;
  }

  /** Internal local-admin evidence, never served on the LAN transport. */
  deviceConnections(): readonly DeviceConnectionObservation[] {
    if (this.#closing) return [];
    const now = Date.now();
    for (const [sessionId, activity] of this.#httpActivity) {
      if (now - activity.lastSeenAt > DEVICE_RECENT_REQUEST_MS) this.#httpActivity.delete(sessionId);
    }
    return [...[...this.#connections]
      .filter(connection => connection.socket.readyState === WebSocket.OPEN
        && now - connection.lastPongAt <= this.#limits.webSocketIdleTimeoutMs)
      .map(connection => ({ kind: 'socket' as const, deviceId: connection.deviceId, sessionId: connection.sessionId, lastSeenAt: connection.lastPongAt })),
      ...this.#httpActivity.values()];
  }

  #observeActivity(connection: LiveConnection): void {
    if ((this.#deviceActivity.get(connection.sessionId)?.lastSeenAt ?? -Infinity) <= connection.lastPongAt) {
      this.#deviceActivity.set(connection.sessionId, {
        kind: 'socket',
        deviceId: connection.deviceId, sessionId: connection.sessionId, lastSeenAt: connection.lastPongAt,
      });
    }
    while (this.#deviceActivity.size > 1024) this.#deviceActivity.delete(this.#deviceActivity.keys().next().value!);
  }

  #observeHttpActivity(session: AuthenticatedSession, lastSeenAt: number): void {
    const activity: DeviceConnectionObservation = {
      kind: 'request', deviceId: session.deviceId, sessionId: session.sessionId, lastSeenAt,
    };
    if ((this.#httpActivity.get(session.sessionId)?.lastSeenAt ?? -Infinity) <= lastSeenAt) {
      this.#httpActivity.delete(session.sessionId);
      this.#httpActivity.set(session.sessionId, activity);
    }
    if ((this.#deviceActivity.get(session.sessionId)?.lastSeenAt ?? -Infinity) <= lastSeenAt) {
      this.#deviceActivity.set(session.sessionId, activity);
    }
    // Bounded even if a client repeatedly obtains fresh authenticated sessions.
    for (const map of [this.#httpActivity, this.#deviceActivity]) {
      while (map.size > 1024) map.delete(map.keys().next().value!);
    }
  }

  #flushDeviceActivity(): Promise<void> {
    if (this.#activityFlush) return this.#activityFlush;
    const activity = [...this.#deviceActivity.values()];
    this.#deviceActivity.clear();
    // Presence persistence must not take down game traffic. Connection status
    // itself always comes from open sockets plus current DB authorization.
    this.#activityFlush = recordDeviceActivity(this.options.identities.pool, activity)
      .catch(() => undefined)
      .finally(() => { this.#activityFlush = undefined; });
    return this.#activityFlush;
  }

  async #performClose(): Promise<void> {
    this.#closing = true;
    clearInterval(this.#heartbeat);
    const serverClosed = this.#server.listening
      ? new Promise<void>(resolve => this.#server.close(() => resolve()))
      : Promise.resolve();
    const webSocketsClosed = new Promise<void>(resolve => this.#webSockets.close(() => resolve()));
    for (const connection of this.#connections) connection.socket.close(1001, 'server shutdown');
    const listenersClosed = Promise.all([serverClosed, webSocketsClosed]).then(() => undefined);
    await waitAtMost(listenersClosed, this.#limits.shutdownGraceMs);
    for (const connection of this.#connections) connection.socket.terminate();
    this.#connections.clear();
    this.#server.closeAllConnections();
    for (const socket of this.#tcpSockets) socket.destroy();
    this.#tcpSockets.clear();
    await listenersClosed;
    await this.#drainApplicationTasks();
    await this.#activityFlush;
    await this.#flushDeviceActivity();
  }

  #track(task: Promise<unknown>): void {
    this.#applicationTasks.add(task);
    void task.catch(() => undefined).finally(() => this.#applicationTasks.delete(task));
  }

  async #drainApplicationTasks(): Promise<void> {
    while (this.#applicationTasks.size > 0) {
      await Promise.allSettled([...this.#applicationTasks]);
    }
  }

  #checkReadiness(): Promise<boolean> {
    if (!this.options.readiness) return Promise.resolve(false);
    if (!this.#readinessInFlight) {
      const check = Promise.resolve()
        .then(() => this.options.readiness!())
        .catch(() => false)
        .finally(() => {
          if (this.#readinessInFlight === check) this.#readinessInFlight = undefined;
        });
      this.#readinessInFlight = check;
    }
    return this.#readinessInFlight;
  }

  async #handleHttp(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const source = sourceOf(request);
    let observedToken: string | undefined;
    let issuedIdentity: AuthenticatedSession | undefined;
    try {
      if (this.#closing || !this.boundary.allowsSource(source)) throw new DomainError('authentication-required', 403);
      if (hasForwardingHeaders(request)) throw new DomainError('invalid-request', 400);
      if (!this.#limiter.take(source)) {
        this.#log({ event: 'rate-denied', source, code: 'rate-limited' });
        throw new DomainError('rate-limited', 429);
      }
      const origins = headerValues(request, 'origin');
      if (origins.length > 1 || (origins.length === 1 && origins[0] !== this.options.allowedOrigin)) {
        this.#log({ event: 'origin-denied', source, code: 'origin-forbidden' });
        throw new DomainError('origin-forbidden', 403);
      }
      const url = new URL(request.url ?? '/', 'https://loopback.invalid');
      const supportedMaps = parseSupportedCaptureMaps(url);
      for (const name of url.searchParams.keys()) {
        if (/token|credential|code|secret/i.test(name)) throw new DomainError('invalid-request', 400);
      }
      const method = request.method ?? '';
      const matchView = MATCH_VIEW_PATH.exec(url.pathname);

      if (method === 'GET' && url.pathname === '/healthz' && !url.search) {
        sendJson(response, 200, { status: 'ok' });
        return;
      }
      if (method === 'GET' && url.pathname === '/readyz' && !url.search) {
        const ready = await this.#checkReadiness();
        sendJson(response, ready ? 200 : 503, { status: ready ? 'ready' : 'not-ready' });
        return;
      }

      if (origins.length === 1) {
        response.setHeader('Access-Control-Allow-Origin', origins[0]!);
        response.setHeader('Vary', 'Origin');
      }
      if (method === 'OPTIONS') {
        const requestedMethods = headerValues(request, 'access-control-request-method');
        const requestedHeaders = headerValues(request, 'access-control-request-headers');
        const allowedMethods = new Set(['GET', 'POST', 'PUT']);
        const headers = requestedHeaders.length === 1
          ? requestedHeaders[0]!.split(',').map(value => value.trim().toLowerCase()).filter(Boolean)
          : [];
        if (origins.length !== 1 || requestedMethods.length !== 1 || !allowedMethods.has(requestedMethods[0]!)
          || requestedHeaders.length > 1 || headers.some(name => !['authorization', 'content-type'].includes(name))) {
          throw new DomainError('origin-forbidden', 403);
        }
        if (url.search) {
          if (matchView) parseSinceRevisionQuery(url);
          else if (url.pathname === '/v1/matches' || url.pathname === '/v1/rooms') parseDiscoveryQuery(url);
          else throw new DomainError('invalid-request', 400);
          if (requestedMethods[0] !== 'GET') throw new DomainError('origin-forbidden', 403);
        }
        securityHeaders(response);
        response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT');
        response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        response.setHeader('Access-Control-Max-Age', '600');
        response.statusCode = 204;
        response.end();
        return;
      }

      if (method === 'GET' && url.pathname === '/v1/server' && !url.search) {
        sendJson(response, 200, this.#serverIdentity);
        return;
      }

      if (method === 'POST' && url.pathname === '/v1/pairing-requests' && !url.search) {
        if (!this.#pairingRequestLimiter.take(source)) throw new DomainError('rate-limited', 429);
        const body = await readJson(request);
        if (!isObject(body) || !exactKeys(body, ['displayName', 'deviceLabel'])
          || typeof body.displayName !== 'string' || typeof body.deviceLabel !== 'string') {
          throw new DomainError('invalid-request', 400);
        }
        sendJson(response, 201, await this.options.identities.pairingRequests.create(source, body.displayName, body.deviceLabel));
        return;
      }
      const pairingRequestOperation = /^\/v1\/pairing-requests\/(status|complete|cancel)$/.exec(url.pathname);
      if (method === 'POST' && pairingRequestOperation && !url.search) {
        const body = await readJson(request);
        if (!isObject(body) || !exactKeys(body, ['requestId', 'requestProof'])
          || typeof body.requestId !== 'string' || typeof body.requestProof !== 'string') {
          throw new DomainError('invalid-request', 400);
        }
        const pending = this.options.identities.pairingRequests;
        if (pairingRequestOperation[1] === 'complete') {
          const paired = await pending.complete(body.requestId, body.requestProof);
          issuedIdentity = paired;
          sendJson(response, 201, paired);
        } else if (pairingRequestOperation[1] === 'cancel') {
          sendJson(response, 200, await pending.cancel(body.requestId, body.requestProof));
        } else {
          sendJson(response, 200, await pending.status(body.requestId, body.requestProof));
        }
        return;
      }

      if (method === 'POST' && url.pathname === '/v1/pairings/redeem' && !url.search) {
        const body = await readJson(request);
        if (!isObject(body) || !exactKeys(body, ['pairingCode', 'deviceLabel'])
          || typeof body.pairingCode !== 'string' || typeof body.deviceLabel !== 'string') {
          throw new DomainError('invalid-request', 400);
        }
        const paired = await this.options.identities.redeemPairingCode(body.pairingCode, body.deviceLabel);
        issuedIdentity = paired;
        sendJson(response, 201, paired);
        return;
      }
      if (method === 'POST' && url.pathname === '/v1/sessions/resume' && !url.search) {
        const body = await readJson(request);
        if (!isObject(body) || !exactKeys(body, ['deviceCredential']) || typeof body.deviceCredential !== 'string') {
          throw new DomainError('invalid-request', 400);
        }
        const resumed = await this.options.identities.resumeDevice(body.deviceCredential);
        issuedIdentity = resumed;
        sendJson(response, 201, resumed);
        return;
      }

      const token = bearerToken(request);
      observedToken = token;
      if (method === 'POST' && url.pathname === '/v1/sessions/revoke' && !url.search) {
        await this.options.identities.revokeSession(token);
        sendJson(response, 200, { revoked: true });
        return;
      }
      if (method === 'POST' && url.pathname === '/v1/rooms' && !url.search) {
        const body = await readJson(request);
        if (!isObject(body) || !exactKeys(body, ['gameId', 'settings']) || typeof body.gameId !== 'string') {
          throw new DomainError('invalid-request', 400);
        }
        sendJson(response, 201, await this.options.lobby.createRoom(token, body.gameId, body.settings as JsonValue, supportedMaps));
        return;
      }
      if (method === 'POST' && url.pathname === '/v1/rooms/join' && !url.search) {
        const body = await readJson(request);
        if (!isObject(body) || !(exactKeys(body, ['roomCode']) || exactKeys(body, ['roomCode', 'mode']))
          || typeof body.roomCode !== 'string' || (body.mode !== undefined && body.mode !== 'player' && body.mode !== 'viewer')) {
          throw new DomainError('invalid-request', 400);
        }
        sendJson(response, 200, await this.options.lobby.joinRoom(token, body.roomCode, body.mode as 'player' | 'viewer' | undefined, supportedMaps));
        return;
      }
      const roomView = /^\/v1\/rooms\/([0-9a-f-]{36})$/.exec(url.pathname);
      if (method === 'GET' && roomView && !url.search) {
        sendJson(response, 200, await this.options.lobby.getRoom(token, roomView[1]!, supportedMaps));
        return;
      }
      const seatMatch = /^\/v1\/rooms\/([0-9a-f-]{36})\/seats\/(\d+)$/.exec(url.pathname);
      if (method === 'PUT' && seatMatch && !url.search) {
        sendJson(response, 200, await this.options.lobby.claimSeat(token, seatMatch[1]!, Number(seatMatch[2]), supportedMaps));
        return;
      }
      const computerSeat = /^\/v1\/rooms\/([0-9a-f-]{36})\/computers\/(\d+)$/.exec(url.pathname);
      if (method === 'PUT' && computerSeat && !url.search) {
        const body = await readJson(request);
        if (!isObject(body) || !exactKeys(body, ['level'])
          || !(body.level === null || (Number.isInteger(body.level) && Number(body.level) >= 1 && Number(body.level) <= 5))) {
          throw new DomainError('invalid-request', 400);
        }
        sendJson(response, 200, await this.options.lobby.setComputerSeat(
          token, computerSeat[1]!, Number(computerSeat[2]), body.level as 1 | 2 | 3 | 4 | 5 | null, supportedMaps,
        ));
        return;
      }
      const readinessMatch = /^\/v1\/rooms\/([0-9a-f-]{36})\/readiness$/.exec(url.pathname);
      if (method === 'PUT' && readinessMatch && !url.search) {
        const body = await readJson(request);
        if (!isObject(body) || !exactKeys(body, ['ready']) || typeof body.ready !== 'boolean') {
          throw new DomainError('invalid-request', 400);
        }
        sendJson(response, 200, await this.options.lobby.setReady(token, readinessMatch[1]!, body.ready, supportedMaps));
        return;
      }
      const startMatch = /^\/v1\/rooms\/([0-9a-f-]{36})\/start$/.exec(url.pathname);
      if (method === 'POST' && startMatch && !url.search) {
        sendJson(response, 201, await this.options.lobby.startMatch(token, startMatch[1]!, supportedMaps));
        return;
      }
      const leaveRoom = /^\/v1\/rooms\/([0-9a-f-]{36})\/leave$/.exec(url.pathname);
      if (method === 'POST' && leaveRoom && !url.search) {
        const body = await readJson(request);
        const parsed = parseRoomLeaveCommand(JSON.stringify(body));
        if (!parsed.accepted || parsed.command.roomId !== leaveRoom[1]) throw new DomainError('invalid-request', 400);
        sendJson(response, 200, await this.options.lobby.leaveRoom(token, leaveRoom[1]!, parsed.command.commandId));
        return;
      }
      if (method === 'GET' && url.pathname === '/v1/rooms') {
        sendJson(response, 200, await this.options.lobby.listRooms(token, parseDiscoveryQuery(url)));
        return;
      }
      if (method === 'GET' && url.pathname === '/v1/matches') {
        sendJson(response, 200, await this.options.coordinator.listResumableMatchPage(token, parseDiscoveryQuery(url)));
        return;
      }
      if (method === 'GET' && matchView) {
        const sinceRevision = parseSinceRevisionQuery(url);
        sendJson(response, 200, await this.options.coordinator.getMatchView(token, matchView[1]!, sinceRevision, supportedMaps));
        return;
      }
      const watchRematch = /^\/v1\/matches\/([0-9a-f-]{36})\/watch-rematch$/.exec(url.pathname);
      if (method === 'POST' && watchRematch && !url.search) {
        sendJson(response, 200, await this.options.lobby.watchRematch(token, watchRematch[1]!, supportedMaps));
        return;
      }
      const matchAction = /^\/v1\/matches\/([0-9a-f-]{36})\/actions$/.exec(url.pathname);
      if (method === 'POST' && matchAction && !url.search) {
        const body = await readJson(request);
        const parsed = parseClientCommand(JSON.stringify(body));
        if (!parsed.accepted || parsed.command.type !== 'game.action' || parsed.command.matchId !== matchAction[1]) {
          throw new DomainError('invalid-request', 400);
        }
        const result = await this.options.coordinator.executeAction(token, parsed.command, supportedMaps);
        sendJson(response, 200, result);
        if (result.status === 'accepted' && !result.duplicate) {
          await this.#broadcastCommittedRevision(parsed.command.matchId, result.revision);
        }
        return;
      }
      const computerAdvance = /^\/v1\/matches\/([0-9a-f-]{36})\/computers\/advance$/.exec(url.pathname);
      if (method === 'POST' && computerAdvance && !url.search) {
        const body = await readJson(request);
        const parsed = parseComputerAdvanceCommand(JSON.stringify(body));
        if (!parsed.accepted || parsed.command.matchId !== computerAdvance[1]) {
          throw new DomainError('invalid-request', 400);
        }
        const result = await this.options.coordinator.advanceComputers(token, parsed.command, supportedMaps);
        sendJson(response, 200, result);
        if (result.status === 'accepted' && !result.duplicate) {
          await this.#broadcastCommittedRevision(parsed.command.matchId, result.revision);
        }
        return;
      }
      const matchCommand = /^\/v1\/matches\/([0-9a-f-]{36})\/commands$/.exec(url.pathname);
      if (method === 'POST' && matchCommand && !url.search) {
        const body = await readJson(request);
        const parsed = parseClientCommand(JSON.stringify(body));
        if (!parsed.accepted || parsed.command.type !== 'match.lifecycle' || parsed.command.matchId !== matchCommand[1]) {
          throw new DomainError('invalid-request', 400);
        }
        const result = await this.options.coordinator.executeAction(token, parsed.command, supportedMaps);
        sendJson(response, 200, result);
        if (result.status === 'accepted' && !result.duplicate) {
          await this.#broadcastCommittedRevision(parsed.command.matchId, result.revision);
        }
        return;
      }
      sendJson(response, 404, { error: { code: 'not-found' } });
    } catch (error) {
      const safe = publicError(error);
      if (safe.status === 401 || safe.status === 403) this.#log({ event: 'auth-denied', source, code: safe.code });
      else if (safe.status >= 500) this.#log({ event: 'request-failed', source, code: safe.code });
      if (!response.headersSent) sendJson(response, safe.status, { error: { code: safe.code } });
      else response.destroy();
    } finally {
      // A bearer string alone proves nothing. Record only successful private
      // routes, after actual validation (including expiry/revocation), or a
      // just-created authenticated pairing/resume identity. Public probes and
      // failed/forged requests cannot manufacture device activity.
      if (response.writableEnded && response.statusCode >= 200 && response.statusCode < 300) {
        const completedAt = Date.now();
        try {
          const session = issuedIdentity ?? (observedToken
            ? await this.options.identities.validateSession(observedToken) : undefined);
          if (session) this.#observeHttpActivity(session, completedAt);
        } catch { /* Activity is unavailable; never change the completed game result. */ }
      }
    }
  }

  #armSocketTimeout(socket: Socket, timeoutMs: number): void {
    socket.setTimeout(timeoutMs);
    if (this.#timeoutSockets.has(socket)) return;
    this.#timeoutSockets.add(socket);
    socket.once('timeout', () => socket.destroy());
  }

  async #handleUpgrade(request: IncomingMessage, socket: import('node:stream').Duplex, head: Buffer): Promise<void> {
    const source = sourceOf(request);
    if (this.#pendingUpgrades >= this.#limits.maxPendingUpgrades) {
      this.#denyUpgrade(socket, 429);
      return;
    }
    this.#pendingUpgrades += 1;
    try {
      if (this.#closing || !this.boundary.allowsSource(source) || hasForwardingHeaders(request)
        || this.#connections.size >= this.#limits.maxConnections || !this.#limiter.take(source)) {
        throw new DomainError('rate-limited', 429);
      }
      const url = new URL(request.url ?? '/', 'https://loopback.invalid');
      const supportedMaps = parseSupportedCaptureMaps(url);
      if (url.pathname !== '/v1/live' || url.search) throw new DomainError('invalid-request', 400);
      const origins = headerValues(request, 'origin');
      if (origins.length !== 1 || origins[0] !== this.options.allowedOrigin) {
        throw new DomainError('origin-forbidden', 403);
      }
      const sessionToken = bearerToken(request);
      const authenticated = await this.options.identities.validateSession(sessionToken);
      if (this.#closing || this.#connections.size >= this.#limits.maxConnections) {
        throw new DomainError('rate-limited', 429);
      }
      this.#webSockets.handleUpgrade(request, socket, head, webSocket => {
        const connection: LiveConnection = {
          socket: webSocket,
          sessionToken,
          deviceId: authenticated.deviceId,
          sessionId: authenticated.sessionId,
          supportedMaps,
          subscriptions: new Map(),
          messageLimiter: new SlidingWindowLimiter(this.#limits.liveMessagesPerMinute),
          pendingMessages: 0,
          pendingDeliveries: 0,
          lastPongAt: Date.now(),
          authCheckInFlight: false,
          messageChain: Promise.resolve(),
          deliveryChain: Promise.resolve(),
        };
        this.#connections.add(connection);
        this.#observeActivity(connection);
        webSocket.on('pong', () => {
          connection.lastPongAt = Date.now();
          this.#observeActivity(connection);
        });
        webSocket.on('message', (data, isBinary) => this.#enqueueLiveMessage(connection, data, isBinary));
        webSocket.on('close', () => this.#connections.delete(connection));
        webSocket.on('error', () => this.#connections.delete(connection));
      });
    } catch (error) {
      const safe = publicError(error);
      if (safe.code === 'origin-forbidden') this.#log({ event: 'origin-denied', source, code: safe.code });
      else this.#log({ event: 'auth-denied', source, code: safe.code });
      this.#denyUpgrade(socket, safe.status);
    } finally {
      this.#pendingUpgrades -= 1;
    }
  }

  #denyUpgrade(socket: import('node:stream').Duplex, status: number): void {
    if (!socket.destroyed) {
      socket.write(`HTTP/1.1 ${status} Denied\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      socket.destroy();
    }
  }

  #enqueueLiveMessage(connection: LiveConnection, data: import('ws').RawData, isBinary: boolean): void {
    if (!connection.messageLimiter.take('messages')) {
      connection.socket.close(1008, 'message rate exceeded');
      return;
    }
    if (connection.pendingMessages >= this.#limits.maxQueuedMessages) {
      connection.socket.close(1013, 'message queue full');
      return;
    }
    connection.pendingMessages += 1;
    connection.messageChain = connection.messageChain
      .then(() => this.#handleLiveMessage(connection, data, isBinary))
      .catch(() => undefined)
      .finally(() => { connection.pendingMessages -= 1; });
    this.#track(connection.messageChain);
  }

  async #handleLiveMessage(connection: LiveConnection, data: import('ws').RawData, isBinary: boolean): Promise<void> {
    if (isBinary) {
      connection.socket.close(1003, 'text only');
      return;
    }
    const raw = data.toString();
    if (Buffer.byteLength(raw, 'utf8') > MAX_COMMAND_BYTES) {
      connection.socket.close(1009, 'message too large');
      return;
    }
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
        assertBoundedJson(parsed);
      } catch (error) {
        if (isDomainError(error)) throw error;
        throw new DomainError('invalid-request', 400);
      }
      if (isObject(parsed) && parsed.type === 'match.reconcile') {
        if (!exactKeys(parsed, ['protocolVersion', 'type', 'matchId', 'knownRevision'])
          || parsed.protocolVersion !== PROTOCOL_VERSION
          || typeof parsed.matchId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(parsed.matchId)
          || !Number.isSafeInteger(parsed.knownRevision) || Number(parsed.knownRevision) < 0) {
          throw new DomainError('invalid-request', 400);
        }
        if (!connection.subscriptions.has(parsed.matchId)
          && connection.subscriptions.size >= this.#limits.maxSubscriptions) {
          throw new DomainError('rate-limited', 429);
        }
        const view = await this.options.coordinator.getMatchView(
          connection.sessionToken, parsed.matchId, Number(parsed.knownRevision), connection.supportedMaps,
        );
        const previous = connection.subscriptions.get(parsed.matchId) ?? 0;
        connection.subscriptions.set(parsed.matchId, Math.max(previous, view.revision));
        this.#safeSend(connection, { type: 'match.snapshot', ...view });
        return;
      }
      const command = parseClientCommand(raw);
      if (!command.accepted) throw new DomainError('invalid-request', 400);
      const response = await this.options.coordinator.executeAction(connection.sessionToken, command.command, connection.supportedMaps);
      this.#safeSend(connection, {
        type: command.command.type === 'game.action' ? 'game.ack' : 'match.command.ack', ...response,
      });
      if (response.status === 'accepted' && !response.duplicate) {
        await this.#broadcastCommittedRevision(command.command.matchId, response.revision);
      }
    } catch (error) {
      const safe = publicError(error);
      this.#safeSend(connection, { type: 'error', error: { code: safe.code } });
    }
  }

  #safeSend(connection: LiveConnection, value: unknown): void {
    if (connection.socket.readyState !== WebSocket.OPEN) return;
    const encoded = JSON.stringify(value);
    const bytes = Buffer.byteLength(encoded, 'utf8');
    if (bytes > this.#limits.maxBufferedBytes
      || connection.socket.bufferedAmount + bytes > this.#limits.maxBufferedBytes) {
      connection.socket.terminate();
      return;
    }
    connection.socket.send(encoded);
  }

  async #broadcastCommittedRevision(matchId: string, revision: number): Promise<void> {
    const deliveries: Promise<void>[] = [];
    for (const connection of this.#connections) {
      if (!connection.subscriptions.has(matchId) || connection.socket.readyState !== WebSocket.OPEN) continue;
      if (connection.pendingDeliveries >= this.#limits.maxQueuedMessages) {
        connection.socket.close(1013, 'delivery queue full');
        continue;
      }
      connection.pendingDeliveries += 1;
      const delivery = connection.deliveryChain.then(async () => {
        const knownRevision = connection.subscriptions.get(matchId);
        if (knownRevision === undefined || knownRevision >= revision || connection.socket.readyState !== WebSocket.OPEN) return;
        try {
          const view = await this.options.coordinator.getMatchView(connection.sessionToken, matchId, knownRevision, connection.supportedMaps);
          const latest = connection.subscriptions.get(matchId) ?? 0;
          connection.subscriptions.set(matchId, Math.max(latest, view.revision));
          this.#safeSend(connection, { type: 'match.update', committedRevision: revision, ...view });
        } catch (error) {
          if (isDomainError(error) && [401, 403].includes(error.status)) connection.subscriptions.delete(matchId);
        }
      });
      connection.deliveryChain = delivery.catch(() => undefined).finally(() => { connection.pendingDeliveries -= 1; });
      deliveries.push(delivery);
    }
    await Promise.allSettled(deliveries);
  }

  async #heartbeatConnections(): Promise<void> {
    if (this.#closing) return;
    const now = Date.now();
    const authenticationChecks: Promise<unknown>[] = [];
    for (const connection of this.#connections) {
      if (now - connection.lastPongAt > this.#limits.webSocketIdleTimeoutMs) {
        connection.socket.terminate();
        continue;
      }
      if (connection.socket.readyState === WebSocket.OPEN) connection.socket.ping();
      if (!connection.authCheckInFlight) {
        connection.authCheckInFlight = true;
        authenticationChecks.push(this.options.identities.validateSession(connection.sessionToken)
          .catch(() => connection.socket.terminate())
          .finally(() => { connection.authCheckInFlight = false; }));
      }
    }
    await Promise.allSettled(authenticationChecks);
    await this.#flushDeviceActivity();
  }
}

export class LoopbackTlsTransport {
  readonly #core: TlsTransportCore;

  constructor(options: LoopbackTransportOptions) {
    this.#core = new TlsTransportCore(options, {
      host: '127.0.0.1',
      port: 0,
      allowsSource: address => address === '127.0.0.1',
    });
  }

  async listen(): Promise<{ readonly host: '127.0.0.1'; readonly port: number; readonly origin: string }> {
    const listener = await this.#core.listen();
    return { host: '127.0.0.1', port: listener.port, origin: listener.origin };
  }

  close(): Promise<void> {
    return this.#core.close();
  }

  deviceConnections(): readonly DeviceConnectionObservation[] {
    return this.#core.deviceConnections();
  }
}

export class ProductionLanTlsTransport {
  readonly #core: TlsTransportCore;

  constructor(options: ProductionLanTransportOptions) {
    if (!(options.networkPolicy instanceof ProductionNetworkPolicy)) throw new Error('Validated production network policy is required');
    if (!Number.isInteger(options.port) || options.port < 1024 || options.port > 65535) {
      throw new Error('Production port must be explicit and unprivileged');
    }
    this.#core = new TlsTransportCore(options, {
      host: options.networkPolicy.bindAddress,
      port: options.port,
      allowsSource: address => options.networkPolicy.allowsSource(address),
    });
  }

  listen(): Promise<{ readonly host: string; readonly port: number; readonly origin: string }> {
    return this.#core.listen();
  }

  close(): Promise<void> {
    return this.#core.close();
  }

  deviceConnections(): readonly DeviceConnectionObservation[] {
    return this.#core.deviceConnections();
  }
}
