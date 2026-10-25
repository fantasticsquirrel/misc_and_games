import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmod, link, lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import * as productionConfig from '../src/production-config.js';
import type { ProductionConfig } from '../src/production-config.js';

const interfaces = {
  repair0: [{ address: '192.168.50.10', netmask: '255.255.255.0', family: 'IPv4' as const,
    mac: '02:00:00:00:00:01', internal: false, cidr: '192.168.50.10/24' }],
};

function materialLoader(): typeof productionConfig.loadProductionConfig {
  const loader = (productionConfig as unknown as {
    loadProductionConfigMaterial?: typeof productionConfig.loadProductionConfig;
  }).loadProductionConfigMaterial;
  assert.equal(typeof loader, 'function', 'repair needs config/identity validation without starting or creating a stopped database');
  assert.ok(loader);
  return loader;
}

async function fixture(context: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'lgh-repair-config-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const configPath = join(directory, 'server.json');
  const key = join(directory, 'server.key');
  const certificate = join(directory, 'server.crt');
  const hashKey = join(directory, 'credential-hash.key');
  const generated = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-sha256',
    '-nodes', '-days', '1', '-subj', '/CN=192.168.50.10', '-addext', 'subjectAltName=IP:192.168.50.10',
    '-keyout', key, '-out', certificate], { encoding: 'utf8', timeout: 15_000 });
  assert.equal(generated.status, 0, generated.stderr);
  await chmod(key, 0o600);
  await writeFile(hashKey, randomBytes(32), { mode: 0o600 });
  const config: ProductionConfig = {
    schemaVersion: 1, mode: 'production-lan', serverName: 'Existing household',
    network: { interfaceName: 'repair0', bindAddress: '192.168.50.10', allowedSubnet: '192.168.50.0/24',
      port: 8443, allowedOrigin: 'https://192.168.50.10:8443' },
    tls: { certificateFile: certificate, privateKeyFile: key },
    secrets: { credentialHashKeyFile: hashKey },
    database: { socketDirectory: join(directory, 'socket'), port: 55432, database: 'little_game_hub',
      user: 'lgh_app', maxConnections: 8, connectTimeoutMs: 2_000, queryTimeoutMs: 5_000 },
  };
  await writeFile(configPath, JSON.stringify(config), { mode: 0o600 });
  return { directory, configPath, config, key, hashKey };
}

async function snapshot(directory: string) {
  return Promise.all((await readdir(directory)).sort().map(async name => {
    const path = join(directory, name);
    const metadata = await lstat(path);
    return { name, mode: metadata.mode, uid: metadata.uid, gid: metadata.gid, nlink: metadata.nlink,
      digest: metadata.isFile() ? createHash('sha256').update(await readFile(path)).digest('hex') : null };
  }));
}

test('repair validates existing config and TLS without a socket, writes, database startup or new keys', async context => {
  const existing = await fixture(context);
  const before = await snapshot(existing.directory);
  const loaded = await materialLoader()(existing.configPath, interfaces);
  try {
    assert.deepEqual(loaded.config, existing.config);
    assert.equal(loaded.credentialHashKey.length, 32);
    assert.deepEqual(await snapshot(existing.directory), before);
    await assert.rejects(lstat(existing.config.database.socketDirectory), { code: 'ENOENT' });
  } finally {
    loaded.credentialHashKey.fill(0);
  }
});

test('normal production config loading still requires the existing private socket directory', async context => {
  const existing = await fixture(context);
  await assert.rejects(productionConfig.loadProductionConfig(existing.configPath, interfaces), /socket directory is unavailable/);
  await mkdir(existing.config.database.socketDirectory, { mode: 0o700 });
  const loaded = await productionConfig.loadProductionConfig(existing.configPath, interfaces);
  loaded.credentialHashKey.fill(0);
});

test('repair config validation retains the exact production schema', async context => {
  const existing = await fixture(context);
  await writeFile(existing.configPath, JSON.stringify({ ...existing.config, unexpected: true }));
  await assert.rejects(materialLoader()(existing.configPath, interfaces), /Configuration keys must be exactly/);
});

test('repair config validation rejects hardlinked credential material', async context => {
  const existing = await fixture(context);
  await link(existing.hashKey, join(existing.directory, 'hardlinked-key'));
  await assert.rejects(materialLoader()(existing.configPath, interfaces), /regular non-linked file/);
});

test('repair config validation rejects group-readable private material', async context => {
  const existing = await fixture(context);
  await chmod(existing.key, 0o640);
  await assert.rejects(materialLoader()(existing.configPath, interfaces), /must not grant group or other permissions/);
});

test('repair config validation rejects missing or short credential material', async context => {
  const existing = await fixture(context);
  await writeFile(existing.hashKey, randomBytes(31));
  await assert.rejects(materialLoader()(existing.configPath, interfaces), /exactly 32 raw bytes/);
});

test('repair config validation retains current interface and network matching', async context => {
  const existing = await fixture(context);
  await assert.rejects(materialLoader()(existing.configPath, {}), /interface/i);
});

test('repair config validation rejects certificate/key mismatches', async context => {
  const existing = await fixture(context);
  const generated = spawnSync('openssl', ['genpkey', '-algorithm', 'RSA', '-pkeyopt', 'rsa_keygen_bits:2048',
    '-out', existing.key], { encoding: 'utf8', timeout: 15_000 });
  assert.equal(generated.status, 0, generated.stderr);
  await chmod(existing.key, 0o600);
  await assert.rejects(materialLoader()(existing.configPath, interfaces), /certificate and private key do not match/);
});
