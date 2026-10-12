import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import https from 'node:https';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import tls from 'node:tls';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  assertBindAddressAssigned,
  loadAdmissionToken,
  startProbeServer,
  validateConfig,
} from '../probe-server.mjs';
import { createTokenFile } from '../create-token.mjs';

const ORIGIN = 'https://native-lan-probe.invalid';
let temporaryDirectory;
let certPath;
let keyPath;
let cert;
let tokenPath;
let token;
let running;

async function makeToken(path, { value = randomBytes(32).toString('base64url'), expiresInMs = 600_000, mode = 0o600 } = {}) {
  const record = { version: 1, token: value, expiresAt: new Date(Date.now() + expiresInMs).toISOString() };
  await writeFile(path, `${JSON.stringify(record)}\n`, { mode });
  await chmod(path, mode);
  return record;
}

function baseConfig(overrides = {}) {
  return {
    mode: 'test-loopback',
    bind: '127.0.0.1',
    allowSubnet: '127.0.0.1/32',
    port: 0,
    certPath,
    keyPath,
    tokenPath,
    origin: ORIGIN,
    ...overrides,
  };
}

function request({ port = running.address.port, path = '/health', method = 'GET', authorization = `Bearer ${token.token}`, origin = ORIGIN, body, trustedCert = cert, localAddress }) {
  return new Promise((resolveRequest, rejectRequest) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const headers = { Origin: origin, Authorization: authorization, Connection: 'close' };
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = payload.length;
    }
    const req = https.request({
      hostname: '127.0.0.1',
      port,
      path,
      method,
      ca: trustedCert,
      rejectUnauthorized: true,
      agent: false,
      headers,
      localAddress,
      timeout: 2_000,
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolveRequest({
        status: response.statusCode,
        headers: response.headers,
        body: JSON.parse(Buffer.concat(chunks).toString('utf8')),
      }));
    });
    req.once('error', rejectRequest);
    req.once('timeout', () => req.destroy(new Error('client timeout')));
    if (payload) req.end(payload);
    else req.end();
  });
}

function maskedFrame(payload, { masked = true } = {}) {
  const bytes = Buffer.from(payload);
  assert.ok(bytes.length < 126);
  if (!masked) return Buffer.concat([Buffer.from([0x81, bytes.length]), bytes]);
  const mask = randomBytes(4);
  const encoded = Buffer.from(bytes);
  for (let index = 0; index < encoded.length; index += 1) encoded[index] ^= mask[index % 4];
  return Buffer.concat([Buffer.from([0x81, 0x80 | bytes.length]), mask, encoded]);
}

function maskedExtendedFrame(payload) {
  const bytes = Buffer.from(payload);
  assert.ok(bytes.length >= 126 && bytes.length <= 65535);
  const mask = randomBytes(4);
  const encoded = Buffer.from(bytes);
  for (let index = 0; index < encoded.length; index += 1) encoded[index] ^= mask[index % 4];
  return Buffer.concat([
    Buffer.from([0x81, 0xfe, bytes.length >>> 8, bytes.length & 0xff]),
    mask,
    encoded,
  ]);
}

function readFrame(socket, initial = Buffer.alloc(0)) {
  return new Promise((resolveFrame, rejectFrame) => {
    let buffer = Buffer.from(initial);
    const timer = setTimeout(() => finish(new Error('frame timeout')), 2_000);
    const finish = (error, value) => {
      clearTimeout(timer);
      socket.off('data', onData);
      socket.off('error', onError);
      if (error) rejectFrame(error);
      else resolveFrame(value);
    };
    const parse = () => {
      if (buffer.length < 2) return;
      let length = buffer[1] & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (buffer.length < 4) return;
        length = buffer.readUInt16BE(2);
        offset = 4;
      }
      if (buffer.length < offset + length) return;
      finish(null, { opcode: buffer[0] & 0x0f, payload: buffer.subarray(offset, offset + length) });
    };
    const onData = (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      parse();
    };
    const onError = (error) => finish(error);
    socket.on('data', onData);
    socket.on('error', onError);
    parse();
  });
}

function websocketHandshake({ port = running.address.port, authorization = `Bearer ${token.token}`, origin = ORIGIN, path = '/ws' } = {}) {
  return new Promise((resolveHandshake, rejectHandshake) => {
    const socket = tls.connect({
      host: '127.0.0.1',
      port,
      ca: cert,
      rejectUnauthorized: true,
      timeout: 2_000,
    });
    let buffer = Buffer.alloc(0);
    const fail = (error) => {
      socket.destroy();
      rejectHandshake(error);
    };
    socket.once('error', fail);
    socket.once('timeout', () => fail(new Error('handshake timeout')));
    socket.once('secureConnect', () => {
      const key = randomBytes(16).toString('base64');
      socket.write([
        `GET ${path} HTTP/1.1`,
        `Host: 127.0.0.1:${port}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Key: ${key}`,
        'Sec-WebSocket-Version: 13',
        `Origin: ${origin}`,
        `Authorization: ${authorization}`,
        '',
        '',
      ].join('\r\n'));
    });
    const onData = (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      const end = buffer.indexOf('\r\n\r\n');
      if (end === -1) return;
      socket.off('data', onData);
      socket.off('error', fail);
      const header = buffer.subarray(0, end).toString('ascii');
      const status = Number(header.match(/^HTTP\/1\.1 (\d{3})/)?.[1]);
      resolveHandshake({ socket, status, head: buffer.subarray(end + 4), header });
    };
    socket.on('data', onData);
  });
}

async function websocketEcho(nonce) {
  const connection = await websocketHandshake();
  assert.equal(connection.status, 101);
  connection.socket.write(maskedFrame(JSON.stringify({ nonce })));
  const response = await readFrame(connection.socket, connection.head);
  connection.socket.destroy();
  assert.equal(response.opcode, 1);
  return JSON.parse(response.payload.toString('utf8'));
}

before(async () => {
  temporaryDirectory = await mkdtemp(join(tmpdir(), 'native-lan-test-'));
  certPath = join(temporaryDirectory, 'cert.pem');
  keyPath = join(temporaryDirectory, 'key.pem');
  tokenPath = join(temporaryDirectory, 'token.json');
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-nodes', '-days', '1',
    '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1',
    '-keyout', keyPath, '-out', certPath,
  ], { stdio: 'ignore' });
  cert = await readFile(certPath);
  token = await makeToken(tokenPath);
  running = await startProbeServer(baseConfig());
});

after(async () => {
  if (running) await running.close();
  if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true });
});

describe('safe configuration', () => {
  test('refuses wildcard, public, loopback-in-LAN-mode, and non-containing subnet binds', () => {
    assert.throws(() => validateConfig({ ...baseConfig(), mode: 'lan', bind: '0.0.0.0', allowSubnet: '10.0.0.0/8', port: 8443 }), /wildcard/);
    assert.throws(() => validateConfig({ ...baseConfig(), mode: 'lan', bind: '8.8.8.8', allowSubnet: '8.8.8.0/24', port: 8443 }), /RFC1918/);
    assert.throws(() => validateConfig({ ...baseConfig(), mode: 'lan', bind: '127.0.0.1', allowSubnet: '127.0.0.1/32', port: 8443 }), /RFC1918/);
    assert.throws(() => validateConfig({ ...baseConfig(), mode: 'lan', bind: '192.168.2.4', allowSubnet: '192.168.1.0/24', port: 8443 }), /contain/);
    assert.throws(() => validateConfig({ ...baseConfig(), mode: 'lan', bind: '192.168.2.4', allowSubnet: '0.0.0.0/0', port: 8443 }), /wholly/);
  });

  test('test mode is pinned to one loopback host and one loopback peer', () => {
    assert.throws(() => validateConfig({ ...baseConfig(), bind: '127.0.0.2' }), /requires bind/);
    assert.throws(() => validateConfig({ ...baseConfig(), allowSubnet: '127.0.0.0/8' }), /requires bind/);
    assert.equal(validateConfig(baseConfig()).cidr.value, '127.0.0.1/32');
  });

  test('LAN startup requires the exact configured address to exist', () => {
    assert.doesNotThrow(() => assertBindAddressAssigned('192.168.5.4', { eth0: [{ family: 'IPv4', address: '192.168.5.4' }] }));
    assert.throws(() => assertBindAddressAssigned('192.168.5.4', { eth0: [{ family: 'IPv4', address: '192.168.5.5' }] }), /not assigned/);
  });
});

describe('protected token material', () => {
  test('creates an exclusive 0600 short-lived token outside the repo without returning its value', async () => {
    const output = join(temporaryDirectory, 'generated-token.json');
    const fakeRepo = resolve(temporaryDirectory, 'fake-repo');
    await mkdir(fakeRepo);
    const result = await createTokenFile({ output, ttlSeconds: 60, repoRoot: fakeRepo });
    assert.deepEqual(Object.keys(result).sort(), ['expiresAt', 'output']);
    const loaded = await loadAdmissionToken(output);
    assert.match(loaded.value, /^[A-Za-z0-9_-]{43}$/);
    await assert.rejects(createTokenFile({ output, ttlSeconds: 60, repoRoot: fakeRepo }), /EEXIST/);
  });

  test('refuses in-repo output, loose permissions, expiry, and excessive lifetime', async () => {
    const fakeRepo = join(temporaryDirectory, 'repo');
    await mkdir(join(fakeRepo, '..inside'), { recursive: true });
    await assert.rejects(createTokenFile({ output: join(fakeRepo, 'token.json'), ttlSeconds: 60, repoRoot: fakeRepo }), /outside/);
    await assert.rejects(createTokenFile({ output: join(fakeRepo, '..inside', 'token.json'), ttlSeconds: 60, repoRoot: fakeRepo }), /outside/);
    const symlinkParent = join(temporaryDirectory, 'repo-link');
    await symlink(fakeRepo, symlinkParent, 'dir');
    await assert.rejects(createTokenFile({ output: join(symlinkParent, 'linked-token.json'), ttlSeconds: 60, repoRoot: fakeRepo }), /outside/);
    const loose = join(temporaryDirectory, 'loose-token.json');
    await makeToken(loose, { mode: 0o644 });
    await assert.rejects(loadAdmissionToken(loose), /permissions/);
    const expired = join(temporaryDirectory, 'expired-token.json');
    await makeToken(expired, { expiresInMs: -1 });
    await assert.rejects(loadAdmissionToken(expired), /unexpired/);
    const long = join(temporaryDirectory, 'long-token.json');
    await makeToken(long, { expiresInMs: 16 * 60_000 });
    await assert.rejects(loadAdmissionToken(long), /15 minutes/);
  });

  test('certificate helper creates protected outside-repo material and never overwrites it', async () => {
    const output = join(temporaryDirectory, 'generated-cert');
    const script = fileURLToPath(new URL('../generate-cert.sh', import.meta.url));
    execFileSync(script, ['--out', output, '--ip', '192.168.50.10'], { stdio: 'ignore' });
    assert.equal((await stat(output)).mode & 0o777, 0o700);
    assert.equal((await stat(join(output, 'server-key.pem'))).mode & 0o777, 0o600);
    assert.equal((await stat(join(output, 'server-cert.pem'))).mode & 0o777, 0o644);
    assert.throws(() => execFileSync(script, ['--out', output, '--ip', '192.168.50.10'], { stdio: 'ignore' }));
    assert.throws(() => execFileSync(script, ['--out', join(temporaryDirectory, 'public-cert'), '--ip', '8.8.8.8'], { stdio: 'ignore' }));
    const repoLink = join(temporaryDirectory, 'repo-cert-link');
    await symlink(fileURLToPath(new URL('../../../../', import.meta.url)), repoLink, 'dir');
    assert.throws(() => execFileSync(script, ['--out', repoLink, '--ip', '192.168.50.10'], { stdio: 'ignore' }));
    const temporaryMode = (await stat(tmpdir())).mode & 0o7777;
    assert.throws(() => execFileSync(script, ['--out', tmpdir(), '--ip', '192.168.50.10'], { stdio: 'ignore' }));
    assert.equal((await stat(tmpdir())).mode & 0o7777, temporaryMode);
  });

  test('server startup refuses a group/world-readable private key', async () => {
    const looseKey = join(temporaryDirectory, 'loose-key.pem');
    await copyFile(keyPath, looseKey);
    await chmod(looseKey, 0o644);
    await assert.rejects(startProbeServer(baseConfig({ keyPath: looseKey })), /private key permissions/);
  });

  test('native trust and cancellation primitives fail closed on the JVM', async () => {
    const nativeDirectory = join(temporaryDirectory, 'native-jvm');
    const classesDirectory = join(nativeDirectory, 'classes');
    await mkdir(classesDirectory, { recursive: true });
    const wrongKey = join(nativeDirectory, 'wrong-key.pem');
    const wrongKeyCert = join(nativeDirectory, 'wrong-key-cert.pem');
    const wrongSanCert = join(nativeDirectory, 'wrong-san-cert.pem');
    const expiredStore = join(nativeDirectory, 'expired.p12');
    const expiredCert = join(nativeDirectory, 'expired-cert.pem');
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-nodes', '-days', '1',
      '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1',
      '-keyout', wrongKey, '-out', wrongKeyCert,
    ], { stdio: 'ignore' });
    execFileSync('openssl', [
      'req', '-x509', '-new', '-key', keyPath, '-sha256', '-days', '1',
      '-subj', '/CN=127.0.0.2', '-addext', 'subjectAltName=IP:127.0.0.2',
      '-out', wrongSanCert,
    ], { stdio: 'ignore' });
    execFileSync('keytool', [
      '-genkeypair', '-alias', 'expired', '-keystore', expiredStore, '-storetype', 'PKCS12',
      '-storepass', 'native-test-only', '-keypass', 'native-test-only', '-keyalg', 'RSA', '-keysize', '2048',
      '-dname', 'CN=127.0.0.1', '-startdate', '-2d', '-validity', '1', '-ext', 'SAN=IP:127.0.0.1', '-noprompt',
    ], { stdio: 'ignore' });
    execFileSync('keytool', [
      '-exportcert', '-rfc', '-alias', 'expired', '-keystore', expiredStore,
      '-storepass', 'native-test-only', '-file', expiredCert,
    ], { stdio: 'ignore' });

    const pinSource = fileURLToPath(new URL('../../android/app/src/main/java/com/littlegamehub/nativelanprobe/PinningTrustManager.java', import.meta.url));
    const gateSource = fileURLToPath(new URL('../../android/app/src/main/java/com/littlegamehub/nativelanprobe/ConnectionGate.java', import.meta.url));
    const harnessSource = fileURLToPath(new URL('./java/com/littlegamehub/nativelanprobe/NativeSecurityHarness.java', import.meta.url));
    execFileSync('javac', ['-d', classesDirectory, pinSource, gateSource, harnessSource], { stdio: 'ignore' });
    execFileSync('java', [
      '-cp', classesDirectory,
      'com.littlegamehub.nativelanprobe.NativeSecurityHarness',
      certPath, wrongKeyCert, wrongSanCert, expiredCert,
    ], { stdio: 'ignore' });
  });
});

describe('HTTPS and WSS probe', () => {
  test('serves authenticated HTTPS health and bounded nonce echo with hardening headers', async () => {
    const health = await request({});
    assert.equal(health.status, 200);
    assert.deepEqual(health.body, { status: 'ok', transport: 'https', mode: 'test-loopback' });
    assert.equal(health.headers['cache-control'], 'no-store');
    assert.equal(health.headers['x-content-type-options'], 'nosniff');
    const nonce = randomBytes(18).toString('base64url');
    const probe = await request({ path: '/probe', method: 'POST', body: { nonce } });
    assert.equal(probe.status, 200);
    assert.deepEqual(probe.body, { type: 'nonce.echo', nonce });
  });

  test('proves WSS nonce echo and a new TLS/WebSocket reconnect', async () => {
    const first = randomBytes(18).toString('base64url');
    const second = randomBytes(18).toString('base64url');
    assert.deepEqual(await websocketEcho(first), { type: 'nonce.echo', nonce: first });
    assert.deepEqual(await websocketEcho(second), { type: 'nonce.echo', nonce: second });
  });

  test('rejects an untrusted certificate instead of disabling TLS verification', async () => {
    await assert.rejects(request({ trustedCert: null }), /self-signed|certificate/i);
  });

  test('rejects missing auth, wrong origin, and credentials in query strings', async () => {
    assert.equal((await request({ authorization: '' })).status, 401);
    assert.equal((await request({ origin: 'https://evil.invalid' })).status, 403);
    assert.equal((await request({ path: `/health?token=${token.token}`, authorization: '' })).status, 400);
  });

  test('rejects invalid and oversized HTTPS payloads', async () => {
    const invalid = await request({ path: '/probe', method: 'POST', body: { nonce: 'short' } });
    assert.equal(invalid.status, 400);
    const oversized = await request({ path: '/probe', method: 'POST', body: `{"nonce":"${'a'.repeat(600)}"}` });
    assert.equal(oversized.status, 413);
  });

  test('rejects unintended loopback peers before TLS', async () => {
    await assert.rejects(request({ localAddress: '127.0.0.2' }), /reset|socket|before secure|hang up/i);
  });

  test('rejects WSS auth/origin/query failures and malformed client frames', async () => {
    for (const options of [
      { authorization: 'Bearer invalid' },
      { origin: 'https://evil.invalid' },
      { path: `/ws?token=${token.token}` },
    ]) {
      const denied = await websocketHandshake(options);
      assert.notEqual(denied.status, 101);
      denied.socket.destroy();
    }
    const unmasked = await websocketHandshake();
    unmasked.socket.write(maskedFrame(JSON.stringify({ nonce: randomBytes(18).toString('base64url') }), { masked: false }));
    const close = await readFrame(unmasked.socket, unmasked.head);
    assert.equal(close.opcode, 8);
    assert.equal(close.payload.readUInt16BE(0), 1002);
    unmasked.socket.destroy();

    const oversized = await websocketHandshake();
    oversized.socket.write(maskedExtendedFrame('a'.repeat(513)));
    const oversizedClose = await readFrame(oversized.socket, oversized.head);
    assert.equal(oversizedClose.opcode, 8);
    assert.equal(oversizedClose.payload.readUInt16BE(0), 1009);
    oversized.socket.destroy();
  });

  test('enforces per-source HTTPS rate bounds', async () => {
    const rateTokenPath = join(temporaryDirectory, 'rate-token.json');
    const rateToken = await makeToken(rateTokenPath);
    const rateServer = await startProbeServer(baseConfig({ tokenPath: rateTokenPath, httpRateLimit: 2 }), { rateWindowMs: 60_000 });
    try {
      const first = await request({ port: rateServer.address.port, authorization: `Bearer ${rateToken.token}` });
      const second = await request({ port: rateServer.address.port, authorization: `Bearer ${rateToken.token}` });
      const third = await request({ port: rateServer.address.port, authorization: `Bearer ${rateToken.token}` });
      assert.deepEqual([first.status, second.status, third.status], [200, 200, 429]);
    } finally {
      await rateServer.close();
    }
  });

  test('enforces WSS message rates and closes idle sockets', async () => {
    const policyTokenPath = join(temporaryDirectory, 'policy-token.json');
    const policyToken = await makeToken(policyTokenPath);
    const rateServer = await startProbeServer(baseConfig({
      tokenPath: policyTokenPath,
      httpRateLimit: 10,
      wsRateLimit: 1,
    }));
    try {
      const connection = await websocketHandshake({
        port: rateServer.address.port,
        authorization: `Bearer ${policyToken.token}`,
      });
      connection.socket.write(maskedFrame(JSON.stringify({ nonce: randomBytes(18).toString('base64url') })));
      assert.equal((await readFrame(connection.socket, connection.head)).opcode, 1);
      connection.socket.write(maskedFrame(JSON.stringify({ nonce: randomBytes(18).toString('base64url') })));
      const rateClose = await readFrame(connection.socket);
      assert.equal(rateClose.opcode, 8);
      assert.equal(rateClose.payload.readUInt16BE(0), 1008);
      connection.socket.destroy();
    } finally {
      await rateServer.close();
    }

    const idleServer = await startProbeServer(baseConfig({ tokenPath: policyTokenPath, wsIdleTimeoutMs: 50 }));
    try {
      const idle = await websocketHandshake({
        port: idleServer.address.port,
        authorization: `Bearer ${policyToken.token}`,
      });
      const idleClose = await readFrame(idle.socket, idle.head);
      assert.equal(idleClose.opcode, 8);
      assert.equal(idleClose.payload.readUInt16BE(0), 1001);
      idle.socket.destroy();
    } finally {
      await idleServer.close();
    }
  });

  test('closes a client that never starts its TLS handshake', async () => {
    const handshakeTokenPath = join(temporaryDirectory, 'handshake-token.json');
    await makeToken(handshakeTokenPath);
    const handshakeServer = await startProbeServer(baseConfig({
      tokenPath: handshakeTokenPath,
      requestTimeoutMs: 50,
    }));
    try {
      await new Promise((resolveClose, rejectClose) => {
        const socket = net.createConnection({ host: '127.0.0.1', port: handshakeServer.address.port });
        const timer = setTimeout(() => {
          socket.destroy();
          rejectClose(new Error('TLS handshake timeout was not enforced'));
        }, 2_000);
        socket.once('close', () => {
          clearTimeout(timer);
          resolveClose();
        });
        socket.once('error', (error) => {
          clearTimeout(timer);
          rejectClose(error);
        });
      });
    } finally {
      await handshakeServer.close();
    }
  });
});
