import { createHash, timingSafeEqual } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:https';
import { networkInterfaces } from 'node:os';
import { pathToFileURL } from 'node:url';

const MAX_TOKEN_LIFETIME_MS = 15 * 60 * 1000;
const DEFAULT_ORIGIN = 'https://native-lan-probe.invalid';
const PRIVATE_RANGES = [
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
];

export function parseIPv4(value) {
  if (typeof value !== 'string' || !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value)) {
    throw new Error(`invalid IPv4 address: ${String(value)}`);
  }
  const octets = value.split('.').map(Number);
  if (octets.some((part) => part > 255) || octets.join('.') !== value) {
    throw new Error(`invalid IPv4 address: ${value}`);
  }
  return octets.reduce((result, part) => ((result << 8) | part) >>> 0, 0);
}

function maskFor(prefix) {
  return prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
}

export function parseCidr(value) {
  if (typeof value !== 'string' || !value.includes('/')) {
    throw new Error('source subnet must be canonical IPv4 CIDR');
  }
  const [address, rawPrefix, ...extra] = value.split('/');
  const prefix = Number(rawPrefix);
  if (extra.length || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    throw new Error('source subnet must be canonical IPv4 CIDR');
  }
  const ip = parseIPv4(address);
  const mask = maskFor(prefix);
  const network = (ip & mask) >>> 0;
  if (network !== ip) {
    throw new Error('source subnet must use its canonical network address');
  }
  return { value, prefix, mask, network, broadcast: (network | (~mask >>> 0)) >>> 0 };
}

export function cidrContains(cidr, address) {
  const parsed = typeof cidr === 'string' ? parseCidr(cidr) : cidr;
  const ip = typeof address === 'string' ? parseIPv4(address) : address;
  return ((ip & parsed.mask) >>> 0) === parsed.network;
}

export function isPrivateIPv4(address) {
  const ip = typeof address === 'string' ? parseIPv4(address) : address;
  return PRIVATE_RANGES.some(([base, prefix]) => cidrContains(parseCidr(`${base}/${prefix}`), ip));
}

function normalizeRemoteAddress(address) {
  if (typeof address !== 'string') return null;
  return address.startsWith('::ffff:') ? address.slice(7) : address;
}

function validateOrigin(origin) {
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    throw new Error('origin must be an absolute HTTPS origin');
  }
  if (parsed.protocol !== 'https:' || parsed.origin !== origin || parsed.username || parsed.password) {
    throw new Error('origin must be an absolute HTTPS origin without path, query, or credentials');
  }
  return origin;
}

export function validateConfig(input) {
  const mode = input.mode ?? 'lan';
  const bind = input.bind;
  const allowSubnet = input.allowSubnet;
  const port = Number(input.port ?? (mode === 'test-loopback' ? 0 : 8443));
  if (!['lan', 'test-loopback'].includes(mode)) throw new Error('mode must be lan or test-loopback');
  if (['0.0.0.0', '::', '::0', '*'].includes(bind)) throw new Error('wildcard bind addresses are forbidden');
  parseIPv4(bind);
  const cidr = parseCidr(allowSubnet);
  if (mode === 'test-loopback') {
    if (bind !== '127.0.0.1' || allowSubnet !== '127.0.0.1/32') {
      throw new Error('test-loopback mode requires bind 127.0.0.1 and allow subnet 127.0.0.1/32');
    }
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('invalid port');
  } else {
    if (!isPrivateIPv4(bind)) throw new Error('LAN bind must be an RFC1918 private IPv4 address');
    if (!isPrivateIPv4(cidr.network) || !isPrivateIPv4(cidr.broadcast)) {
      throw new Error('source subnet must be wholly inside an RFC1918 private range');
    }
    if (!cidrContains(cidr, bind)) throw new Error('source subnet must contain the bind address');
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      throw new Error('LAN port must be between 1024 and 65535');
    }
  }
  const positiveInteger = (name, fallback, ceiling) => {
    const value = Number(input[name] ?? fallback);
    if (!Number.isInteger(value) || value < 1 || value > ceiling) throw new Error(`invalid ${name}`);
    return value;
  };
  return Object.freeze({
    mode,
    bind,
    cidr,
    port,
    certPath: input.certPath,
    keyPath: input.keyPath,
    tokenPath: input.tokenPath,
    origin: validateOrigin(input.origin ?? DEFAULT_ORIGIN),
    requestTimeoutMs: positiveInteger('requestTimeoutMs', 5_000, 30_000),
    wsIdleTimeoutMs: positiveInteger('wsIdleTimeoutMs', 15_000, 60_000),
    httpRateLimit: positiveInteger('httpRateLimit', 30, 300),
    wsRateLimit: positiveInteger('wsRateLimit', 30, 300),
    maxConnections: positiveInteger('maxConnections', 32, 128),
    maxConnectionsPerSource: positiveInteger('maxConnectionsPerSource', 4, 16),
  });
}

export function assertBindAddressAssigned(bind, interfaces = networkInterfaces()) {
  const assigned = Object.values(interfaces).flat().some((entry) => entry?.family === 'IPv4' && entry.address === bind);
  if (!assigned) throw new Error(`configured bind address is not assigned to this host: ${bind}`);
}

export async function loadAdmissionToken(tokenPath, now = Date.now()) {
  if (!tokenPath) throw new Error('token file is required');
  const metadata = await stat(tokenPath);
  if (!metadata.isFile()) throw new Error('token path must be a regular file');
  if ((metadata.mode & 0o077) !== 0) throw new Error('token file permissions must be 0600 or stricter');
  if (typeof process.getuid === 'function' && metadata.uid !== process.getuid()) {
    throw new Error('token file must be owned by the server user');
  }
  let parsed;
  try {
    parsed = JSON.parse(await readFile(tokenPath, 'utf8'));
  } catch {
    throw new Error('token file must contain valid JSON');
  }
  if (!parsed || Array.isArray(parsed) || Object.keys(parsed).sort().join(',') !== 'expiresAt,token,version') {
    throw new Error('token file has an invalid shape');
  }
  if (parsed.version !== 1 || typeof parsed.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(parsed.token)) {
    throw new Error('token file has invalid token data');
  }
  const expiresAt = Date.parse(parsed.expiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= now || expiresAt - now > MAX_TOKEN_LIFETIME_MS) {
    throw new Error('token must be unexpired and expire within 15 minutes');
  }
  return Object.freeze({ value: parsed.token, expiresAt });
}

async function loadPrivateKey(keyPath) {
  const metadata = await stat(keyPath);
  if (!metadata.isFile()) throw new Error('private key path must be a regular file');
  if ((metadata.mode & 0o077) !== 0) throw new Error('private key permissions must be 0600 or stricter');
  if (typeof process.getuid === 'function' && metadata.uid !== process.getuid()) {
    throw new Error('private key must be owned by the server user');
  }
  return readFile(keyPath);
}

function oneHeader(req, name) {
  const values = req.headersDistinct?.[name];
  return Array.isArray(values) && values.length === 1 ? values[0] : null;
}

function sameSecret(actual, expected) {
  const actualBytes = Buffer.from(actual);
  const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}

function authenticated(req, token, now = Date.now()) {
  if (now >= token.expiresAt) return false;
  const authorization = oneHeader(req, 'authorization');
  const expected = `Bearer ${token.value}`;
  return typeof authorization === 'string' && sameSecret(authorization, expected);
}

function hasExpectedOrigin(req, origin) {
  return oneHeader(req, 'origin') === origin;
}

function securityHeaders() {
  return {
    'cache-control': 'no-store',
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
    'referrer-policy': 'no-referrer',
    'strict-transport-security': 'max-age=86400',
    'x-content-type-options': 'nosniff',
  };
}

function sendJson(response, status, body) {
  const bytes = Buffer.from(JSON.stringify(body));
  response.writeHead(status, {
    ...securityHeaders(),
    connection: 'close',
    'content-length': bytes.length,
    'content-type': 'application/json; charset=utf-8',
  });
  response.end(bytes);
}

class FixedWindowLimiter {
  constructor(limit, windowMs = 60_000, maxKeys = 1_024) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.maxKeys = maxKeys;
    this.entries = new Map();
  }

  take(key, now = Date.now()) {
    const entry = this.entries.get(key);
    if (!entry || entry.resetAt <= now) {
      if (!entry && this.entries.size >= this.maxKeys) {
        for (const [candidate, value] of this.entries) {
          if (value.resetAt <= now) this.entries.delete(candidate);
        }
        if (this.entries.size >= this.maxKeys) return false;
      }
      this.entries.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    entry.count += 1;
    return entry.count <= this.limit;
  }
}

function readBoundedJson(req, maxBytes, timeoutMs) {
  return new Promise((resolve, reject) => {
    const contentType = oneHeader(req, 'content-type');
    const contentLength = oneHeader(req, 'content-length');
    if (contentType?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
      reject(Object.assign(new Error('content type'), { status: 415 }));
      return;
    }
    if (!/^\d+$/.test(contentLength ?? '') || Number(contentLength) > maxBytes) {
      reject(Object.assign(new Error('content length'), { status: 413 }));
      return;
    }
    let size = 0;
    const chunks = [];
    const timer = setTimeout(() => {
      reject(Object.assign(new Error('request timeout'), { status: 408 }));
      req.destroy();
    }, timeoutMs);
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        clearTimeout(timer);
        reject(Object.assign(new Error('payload too large'), { status: 413 }));
        req.destroy();
      } else {
        chunks.push(chunk);
      }
    });
    req.on('end', () => {
      clearTimeout(timer);
      if (size !== Number(contentLength)) {
        reject(Object.assign(new Error('content length mismatch'), { status: 400 }));
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function validNonceBody(body) {
  return body && !Array.isArray(body) && Object.keys(body).join(',') === 'nonce' &&
    typeof body.nonce === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(body.nonce);
}

function websocketAccept(key) {
  return createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
}

function frame(opcode, payload = Buffer.alloc(0)) {
  const bytes = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  if (bytes.length > 65535) throw new Error('frame too large');
  const header = bytes.length < 126
    ? Buffer.from([0x80 | opcode, bytes.length])
    : Buffer.from([0x80 | opcode, 126, bytes.length >>> 8, bytes.length & 0xff]);
  return Buffer.concat([header, bytes]);
}

function closeFrame(code, reason) {
  const reasonBytes = Buffer.from(reason).subarray(0, 80);
  const payload = Buffer.alloc(2 + reasonBytes.length);
  payload.writeUInt16BE(code, 0);
  reasonBytes.copy(payload, 2);
  return frame(0x8, payload);
}

function attachWebSocket(socket, head, { token, limiter, source, idleTimeoutMs, openSockets }) {
  let buffer = Buffer.from(head);
  let closed = false;
  openSockets.add(socket);
  const terminate = (code = 1000, reason = '') => {
    if (closed) return;
    closed = true;
    if (socket.writable) socket.end(closeFrame(code, reason));
    setTimeout(() => socket.destroy(), 250).unref();
  };
  socket.setTimeout(idleTimeoutMs, () => terminate(1001, 'idle timeout'));
  socket.on('close', () => {
    closed = true;
    openSockets.delete(socket);
  });
  socket.on('error', () => {
    openSockets.delete(socket);
  });
  const parse = () => {
    while (!closed && buffer.length >= 2) {
      const first = buffer[0];
      const second = buffer[1];
      if ((first & 0x70) !== 0 || (first & 0x80) === 0 || (second & 0x80) === 0) {
        terminate(1002, 'invalid frame');
        return;
      }
      const opcode = first & 0x0f;
      let length = second & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (buffer.length < 4) return;
        length = buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        terminate(1009, 'payload too large');
        return;
      }
      if (length > 512) {
        terminate(1009, 'payload too large');
        return;
      }
      if ((opcode & 0x08) !== 0 && length > 125) {
        terminate(1002, 'invalid control frame');
        return;
      }
      if (buffer.length < offset + 4 + length) return;
      const mask = buffer.subarray(offset, offset + 4);
      const payload = Buffer.from(buffer.subarray(offset + 4, offset + 4 + length));
      buffer = buffer.subarray(offset + 4 + length);
      for (let index = 0; index < payload.length; index += 1) payload[index] ^= mask[index % 4];
      if (opcode === 0x8) {
        terminate();
        return;
      }
      if (opcode === 0x9) {
        socket.write(frame(0xa, payload));
        continue;
      }
      if (opcode !== 0x1) {
        terminate(1003, 'text only');
        return;
      }
      if (Date.now() >= token.expiresAt || !limiter.take(source)) {
        terminate(1008, 'policy');
        return;
      }
      let body;
      try {
        body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload));
      } catch {
        terminate(1007, 'invalid JSON');
        return;
      }
      if (!validNonceBody(body)) {
        terminate(1008, 'invalid message');
        return;
      }
      socket.write(frame(0x1, JSON.stringify({ type: 'nonce.echo', nonce: body.nonce })));
    }
  };
  socket.on('data', (chunk) => {
    if (buffer.length + chunk.length > 1024) {
      terminate(1009, 'payload too large');
      return;
    }
    buffer = Buffer.concat([buffer, chunk]);
    parse();
  });
  if (buffer.length) parse();
}

function rejectUpgrade(socket, status, reason) {
  const body = Buffer.from(JSON.stringify({ error: reason }));
  const headers = Buffer.from(
    `HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\nCache-Control: no-store\r\n\r\n`,
  );
  socket.end(Buffer.concat([headers, body]));
}

function sourceFor(req, config) {
  const source = normalizeRemoteAddress(req.socket.remoteAddress);
  if (!source) return null;
  try {
    return cidrContains(config.cidr, source) ? source : null;
  } catch {
    return null;
  }
}

export async function startProbeServer(rawConfig, options = {}) {
  const config = validateConfig(rawConfig);
  if (config.mode === 'lan') assertBindAddressAssigned(config.bind, options.interfaces);
  if (!config.certPath || !config.keyPath) throw new Error('certificate and key files are required');
  const [cert, key, token] = await Promise.all([
    readFile(config.certPath),
    loadPrivateKey(config.keyPath),
    loadAdmissionToken(config.tokenPath, options.now?.() ?? Date.now()),
  ]);
  const httpLimiter = new FixedWindowLimiter(config.httpRateLimit, options.rateWindowMs);
  const wsLimiter = new FixedWindowLimiter(config.wsRateLimit, options.rateWindowMs);
  const openSockets = new Set();
  const connectionsBySource = new Map();
  const log = options.log ?? (() => {});
  const server = createServer({
    cert,
    key,
    minVersion: 'TLSv1.2',
    handshakeTimeout: config.requestTimeoutMs,
    maxHeaderSize: 8 * 1024,
    requestCert: false,
  }, async (req, response) => {
    const source = sourceFor(req, config);
    if (!source) {
      sendJson(response, 403, { error: 'forbidden' });
      return;
    }
    let url;
    try {
      url = new URL(req.url, 'https://probe.invalid');
    } catch {
      sendJson(response, 400, { error: 'bad_request' });
      return;
    }
    if (url.search || url.hash) {
      sendJson(response, 400, { error: 'query_forbidden' });
      return;
    }
    if (!httpLimiter.take(source)) {
      log({ event: 'rate_denied', transport: 'https', source });
      sendJson(response, 429, { error: 'rate_limited' });
      return;
    }
    if (!hasExpectedOrigin(req, config.origin)) {
      log({ event: 'origin_denied', transport: 'https', source });
      sendJson(response, 403, { error: 'forbidden' });
      return;
    }
    if (!authenticated(req, token, options.now?.() ?? Date.now())) {
      log({ event: 'auth_denied', transport: 'https', source });
      sendJson(response, 401, { error: 'unauthorized' });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/health') {
      sendJson(response, 200, { status: 'ok', transport: 'https', mode: config.mode });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/probe') {
      try {
        const body = await readBoundedJson(req, 512, config.requestTimeoutMs);
        if (!validNonceBody(body)) {
          sendJson(response, 400, { error: 'invalid_probe' });
          return;
        }
        sendJson(response, 200, { type: 'nonce.echo', nonce: body.nonce });
      } catch (error) {
        if (!response.headersSent && !response.destroyed) {
          sendJson(response, error.status ?? 400, { error: 'invalid_request' });
        }
      }
      return;
    }
    sendJson(response, 404, { error: 'not_found' });
  });
  server.headersTimeout = 5_000;
  server.requestTimeout = config.requestTimeoutMs;
  server.keepAliveTimeout = 1_000;
  server.maxHeadersCount = 24;
  server.maxRequestsPerSocket = 4;
  server.maxConnections = config.maxConnections;

  server.prependListener('connection', (socket) => {
    const source = normalizeRemoteAddress(socket.remoteAddress);
    let allowed = false;
    try {
      allowed = Boolean(source) && cidrContains(config.cidr, source);
    } catch {
      allowed = false;
    }
    const count = source ? (connectionsBySource.get(source) ?? 0) + 1 : 1;
    if (!allowed || count > config.maxConnectionsPerSource) {
      log({ event: 'source_denied', source: source ?? 'unknown' });
      socket.destroy();
      return;
    }
    connectionsBySource.set(source, count);
    socket.once('close', () => {
      const remaining = (connectionsBySource.get(source) ?? 1) - 1;
      if (remaining <= 0) connectionsBySource.delete(source);
      else connectionsBySource.set(source, remaining);
    });
  });

  server.on('upgrade', (req, socket, head) => {
    const source = sourceFor(req, config);
    let url;
    try {
      url = new URL(req.url, 'https://probe.invalid');
    } catch {
      rejectUpgrade(socket, '400 Bad Request', 'bad_request');
      return;
    }
    if (!source || url.pathname !== '/ws' || url.search || url.hash) {
      rejectUpgrade(socket, '403 Forbidden', 'forbidden');
      return;
    }
    if (!httpLimiter.take(source) || !hasExpectedOrigin(req, config.origin) ||
      !authenticated(req, token, options.now?.() ?? Date.now())) {
      rejectUpgrade(socket, '403 Forbidden', 'forbidden');
      return;
    }
    const keyHeader = oneHeader(req, 'sec-websocket-key');
    const version = oneHeader(req, 'sec-websocket-version');
    let decodedKey;
    try {
      decodedKey = Buffer.from(keyHeader ?? '', 'base64');
    } catch {
      decodedKey = null;
    }
    if (req.method !== 'GET' || oneHeader(req, 'upgrade')?.toLowerCase() !== 'websocket' ||
      !oneHeader(req, 'connection')?.toLowerCase().split(',').map((part) => part.trim()).includes('upgrade') ||
      version !== '13' || !keyHeader || !/^[A-Za-z0-9+/]{22}==$/.test(keyHeader) || decodedKey?.length !== 16) {
      rejectUpgrade(socket, '400 Bad Request', 'bad_request');
      return;
    }
    socket.write([
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${websocketAccept(keyHeader)}`,
      '',
      '',
    ].join('\r\n'));
    attachWebSocket(socket, head, {
      token,
      limiter: wsLimiter,
      source,
      idleTimeoutMs: config.wsIdleTimeoutMs,
      openSockets,
    });
  });
  server.on('clientError', (_error, socket) => socket.destroy());

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen({ host: config.bind, port: config.port, exclusive: true }, resolve);
  });
  const address = server.address();
  log({ event: 'listening', address: address.address, port: address.port, mode: config.mode });
  return {
    address,
    config,
    close: async () => {
      for (const socket of openSockets) socket.destroy();
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    },
  };
}

function parseArguments(argv) {
  const values = new Map();
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (!flag?.startsWith('--') || value === undefined) throw new Error('arguments must be --name value pairs');
    if (values.has(flag)) throw new Error(`duplicate argument: ${flag}`);
    values.set(flag, value);
  }
  const allowed = new Set(['--mode', '--bind', '--allow-subnet', '--port', '--cert', '--key', '--token-file', '--origin']);
  for (const flag of values.keys()) if (!allowed.has(flag)) throw new Error(`unknown argument: ${flag}`);
  return {
    mode: values.get('--mode') ?? 'lan',
    bind: values.get('--bind'),
    allowSubnet: values.get('--allow-subnet'),
    port: values.get('--port'),
    certPath: values.get('--cert'),
    keyPath: values.get('--key'),
    tokenPath: values.get('--token-file'),
    origin: values.get('--origin') ?? DEFAULT_ORIGIN,
  };
}

async function main() {
  try {
    const running = await startProbeServer(parseArguments(process.argv.slice(2)), {
      log: (entry) => process.stdout.write(`${JSON.stringify(entry)}\n`),
    });
    const stop = async () => {
      await running.close();
      process.exit(0);
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  } catch (error) {
    process.stderr.write(`probe startup refused: ${error.message}\n`);
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
