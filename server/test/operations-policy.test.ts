import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  assertNoAmbientDatabaseConfiguration,
  createProductionPool,
  loadProductionConfig,
  ProductionNetworkPolicy,
  PRODUCTION_ACKNOWLEDGEMENT,
  isCanonicalRfc1918Ipv4,
  validateTlsMaterial,
} from '../src/index.js';
import { parseProductionStartArguments, startProductionServer } from '../src/production.js';
import {
  LOCAL_PAIRING_ACKNOWLEDGEMENT,
  issueLocalPairing,
  parseLocalPairingArguments,
} from '../src/admin-cli.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map(path => rm(path, { recursive: true, force: true })));
});

function fakeInterfaces(address = '192.168.50.10') {
  return {
    lan0: [{
      address,
      netmask: '255.255.255.0',
      family: 'IPv4' as const,
      mac: '00:00:00:00:00:00',
      internal: false,
      cidr: `${address}/24`,
      scopeid: undefined,
    }],
  };
}

test('production network policy requires an exact selected RFC1918 interface and canonical subnet', () => {
  const policy = ProductionNetworkPolicy.create({
    interfaceName: 'lan0', bindAddress: '192.168.50.10', allowedSubnet: '192.168.50.0/24',
  }, fakeInterfaces());
  assert.equal(policy.allowsSource('192.168.50.44'), true);
  for (const rejected of [
    '192.168.50.0', '192.168.50.255', '192.168.51.1', '127.0.0.1', '8.8.8.8', '::1', '::ffff:192.168.50.44',
    '192.168.050.44', '192.168.50.44.example', '',
  ]) assert.equal(policy.allowsSource(rejected), false, rejected);

  for (const [address, subnet] of [
    ['10.20.30.40', '10.20.30.0/24'],
    ['172.20.30.40', '172.20.30.0/24'],
    ['192.168.60.40', '192.168.60.0/24'],
  ] as const) {
    const privatePolicy = ProductionNetworkPolicy.create({ interfaceName: 'lan0', bindAddress: address, allowedSubnet: subnet }, fakeInterfaces(address));
    assert.equal(privatePolicy.allowsSource(address), true, address);
  }
  for (const address of [
    '9.255.255.255', '11.0.0.0', '172.15.255.255', '172.32.0.0', '192.167.255.255', '192.169.0.0',
  ]) assert.equal(isCanonicalRfc1918Ipv4(address), false, address);
  for (const address of ['10.0.0.1', '10.255.255.254', '172.16.0.1', '172.31.255.254', '192.168.0.1', '192.168.255.254']) {
    assert.equal(isCanonicalRfc1918Ipv4(address), true, address);
  }

  const invalid = [
    { interfaceName: 'lan0', bindAddress: '0.0.0.0', allowedSubnet: '192.168.50.0/24' },
    { interfaceName: 'lan0', bindAddress: '127.0.0.1', allowedSubnet: '127.0.0.0/8' },
    { interfaceName: 'lan0', bindAddress: '203.0.113.4', allowedSubnet: '203.0.113.0/24' },
    { interfaceName: 'lan0', bindAddress: '192.168.50.10', allowedSubnet: '192.168.50.1/24' },
    { interfaceName: 'missing', bindAddress: '192.168.50.10', allowedSubnet: '192.168.50.0/24' },
    { interfaceName: 'lan0', bindAddress: '192.168.50.11', allowedSubnet: '192.168.50.0/24' },
    { interfaceName: 'lan0', bindAddress: '192.168.50.10', allowedSubnet: '192.168.0.0/16' },
    { interfaceName: 'lan0', bindAddress: '192.168.50.0', allowedSubnet: '192.168.50.0/24' },
    { interfaceName: 'lan0', bindAddress: '192.168.50.255', allowedSubnet: '192.168.50.0/24' },
  ];
  for (const selection of invalid) {
    assert.throws(() => ProductionNetworkPolicy.create(selection, fakeInterfaces()));
  }
  assert.throws(() => ProductionNetworkPolicy.create({
    interfaceName: 'lan0', bindAddress: '192.168.50.10', allowedSubnet: '192.168.50.0/24',
  }, { lan0: [{ ...fakeInterfaces().lan0[0]!, netmask: '255.0.255.0' }] }), /netmask/);
  assert.throws(() => ProductionNetworkPolicy.create({
    interfaceName: 'lan0', bindAddress: '192.168.50.10', allowedSubnet: '192.168.50.0/24',
  }, { lan0: [{ ...fakeInterfaces().lan0[0]!, cidr: '192.168.50.10/25' }] }), /CIDR/);
});

test('production start syntax requires an explicit exact acknowledgement and rejects ambient database settings', async () => {
  assert.deepEqual(parseProductionStartArguments([
    'start', '--config', '/etc/little-game-hub/server.json', '--acknowledgement', PRODUCTION_ACKNOWLEDGEMENT,
  ]), {
    configPath: '/etc/little-game-hub/server.json', acknowledgement: PRODUCTION_ACKNOWLEDGEMENT,
  });
  assert.throws(() => parseProductionStartArguments(['start', '--config', '/tmp/config']));
  assert.throws(() => parseProductionStartArguments([
    'start', '--config', '/tmp/config', '--acknowledgement', 'yes',
  ]));
  await assert.rejects(startProductionServer({
    configPath: '/does/not/matter',
    acknowledgement: 'not-the-acknowledgement' as typeof PRODUCTION_ACKNOWLEDGEMENT,
  }), /acknowledgement/);
  assert.throws(() => assertNoAmbientDatabaseConfiguration({ DATABASE_URL: 'forbidden' }));
  assert.throws(() => assertNoAmbientDatabaseConfiguration({ PGPASSWORD: 'forbidden' }));
  assert.doesNotThrow(() => assertNoAmbientDatabaseConfiguration({ PATH: '/usr/bin', PG16_BIN: '/explicit/tool/path' }));

  const operationsCli = fileURLToPath(new URL('../src/operations-cli.js', import.meta.url));
  const ambient = spawnSync(process.execPath, [operationsCli, 'backup'], {
    env: { ...process.env, DATABASE_URL: 'postgresql://forbidden.invalid/database' },
    encoding: 'utf8',
  });
  assert.equal(ambient.status, 1);
  assert.match(ambient.stderr, /Ambient database configuration is forbidden/);

  const pool = createProductionPool({
    socketDirectory: process.env.TEST_PG_SOCKET!,
    port: 5432,
    database: 'postgres',
    user: process.env.TEST_PG_USER!,
    maxConnections: 1,
    connectTimeoutMs: 1_000,
    queryTimeoutMs: 1_000,
  });
  assert.equal(typeof pool.options.password, 'function', 'production pool must suppress ~/.pgpass fallback');
  await pool.end();
});

test('local pairing is an exact acknowledged, non-root, local-only admin command', async () => {
  assert.deepEqual(parseLocalPairingArguments([
    'pair',
    '--display-name', 'Alex',
    '--config', '/etc/little-game-hub/server.json',
    '--acknowledgement', LOCAL_PAIRING_ACKNOWLEDGEMENT,
  ]), {
    configPath: '/etc/little-game-hub/server.json',
    displayName: 'Alex',
    acknowledgement: LOCAL_PAIRING_ACKNOWLEDGEMENT,
  });
  for (const invalid of [
    ['pair', '--config', '/tmp/config'],
    ['pair', '--config', '/tmp/config', '--display-name', 'Alex', '--acknowledgement', 'yes'],
    ['pair', '--config', '/tmp/config', '--display-name', 'Alex', '--unknown', 'value'],
  ]) assert.throws(() => parseLocalPairingArguments(invalid), /Usage|acknowledgement|Unknown/);
  await assert.rejects(issueLocalPairing({
    configPath: '/does/not/matter',
    displayName: 'Alex',
    acknowledgement: 'not-the-acknowledgement' as typeof LOCAL_PAIRING_ACKNOWLEDGEMENT,
  }), /acknowledgement/);
  if (process.geteuid?.() === 0) {
    await assert.rejects(issueLocalPairing({
      configPath: '/does/not/matter',
      displayName: 'Alex',
      acknowledgement: LOCAL_PAIRING_ACKNOWLEDGEMENT,
    }), /refuses to run as root/);
  }
});

async function productionFixture(): Promise<{ directory: string; configPath: string; config: Record<string, unknown> }> {
  const directory = await mkdtemp(join(tmpdir(), 'lgh-operations-policy-'));
  temporaryDirectories.push(directory);
  await chmod(directory, 0o700);
  const certificateFile = join(directory, 'server.crt');
  const privateKeyFile = join(directory, 'server.key');
  const credentialHashKeyFile = join(directory, 'credential-hash.key');
  await cp(process.env.TEST_PRODUCTION_TLS_CERT!, certificateFile);
  await cp(process.env.TEST_PRODUCTION_TLS_KEY!, privateKeyFile);
  await cp(process.env.TEST_HASH_KEY_FILE!, credentialHashKeyFile);
  await Promise.all([chmod(certificateFile, 0o600), chmod(privateKeyFile, 0o600), chmod(credentialHashKeyFile, 0o600)]);
  const config: Record<string, unknown> = {
    schemaVersion: 1,
    mode: 'production-lan',
    serverName: 'Family LAN server',
    network: {
      interfaceName: 'lan0',
      bindAddress: '192.168.50.10',
      allowedSubnet: '192.168.50.0/24',
      port: 8443,
      allowedOrigin: 'https://192.168.50.10:8443',
    },
    tls: { certificateFile, privateKeyFile },
    secrets: { credentialHashKeyFile },
    database: {
      socketDirectory: process.env.TEST_PG_SOCKET,
      port: 5432,
      database: 'postgres',
      user: process.env.TEST_PG_USER,
      maxConnections: 12,
      connectTimeoutMs: 2000,
      queryTimeoutMs: 2000,
    },
  };
  const configPath = join(directory, 'server.json');
  await writeFile(configPath, JSON.stringify(config), { mode: 0o600 });
  return { directory, configPath, config };
}

test('private production config validates TLS match, validity, IP SAN, secrets, and explicit Unix socket', async () => {
  const fixture = await productionFixture();
  const loaded = await loadProductionConfig(fixture.configPath, fakeInterfaces());
  assert.equal(loaded.config.network.bindAddress, '192.168.50.10');
  assert.equal(loaded.credentialHashKey.length, 32);
  loaded.credentialHashKey.fill(0);

  const certificate = await readFile(process.env.TEST_PRODUCTION_TLS_CERT!);
  const key = await readFile(process.env.TEST_PRODUCTION_TLS_KEY!);
  const otherKey = await readFile(process.env.TEST_OTHER_TLS_KEY!);
  const wrongSanCertificate = await readFile(process.env.TEST_WRONG_SAN_TLS_CERT!);
  const wrongSanKey = await readFile(process.env.TEST_WRONG_SAN_TLS_KEY!);
  assert.throws(() => validateTlsMaterial(certificate, key, '192.168.50.11'), /IP SAN/);
  assert.throws(() => validateTlsMaterial(wrongSanCertificate, wrongSanKey, '192.168.50.10'), /IP SAN/);
  assert.throws(() => validateTlsMaterial(certificate, otherKey, '192.168.50.10'), /do not match/);
  assert.throws(() => validateTlsMaterial(certificate, key, '192.168.50.10', new Date('2100-01-01')), /not currently valid/);
});

test('production config fails closed on unknown keys, permissive/symlinked/oversized secret files, and loopback', async () => {
  const fixture = await productionFixture();
  const config = fixture.config as {
    network: Record<string, unknown>;
    tls: { privateKeyFile: string };
    secrets: { credentialHashKeyFile: string };
    unexpected?: boolean;
  };
  config.unexpected = true;
  await writeFile(fixture.configPath, JSON.stringify(config), { mode: 0o600 });
  await assert.rejects(loadProductionConfig(fixture.configPath, fakeInterfaces()), /keys must be exactly/);
  delete config.unexpected;

  await chmod(config.tls.privateKeyFile, 0o644);
  await writeFile(fixture.configPath, JSON.stringify(config), { mode: 0o600 });
  await assert.rejects(loadProductionConfig(fixture.configPath, fakeInterfaces()), /group or other/);
  await chmod(config.tls.privateKeyFile, 0o600);

  const linkedKey = join(fixture.directory, 'linked.key');
  await symlink(config.tls.privateKeyFile, linkedKey);
  config.tls.privateKeyFile = linkedKey;
  await writeFile(fixture.configPath, JSON.stringify(config), { mode: 0o600 });
  await assert.rejects(loadProductionConfig(fixture.configPath, fakeInterfaces()), /symlinks/);

  config.tls.privateKeyFile = join(fixture.directory, 'server.key');
  await writeFile(config.secrets.credentialHashKeyFile, Buffer.alloc(33), { mode: 0o600 });
  await writeFile(fixture.configPath, JSON.stringify(config), { mode: 0o600 });
  await assert.rejects(loadProductionConfig(fixture.configPath, fakeInterfaces()), /size/);

  await writeFile(config.secrets.credentialHashKeyFile, Buffer.alloc(32), { mode: 0o600 });
  await chmod(fixture.directory, 0o720);
  await assert.rejects(loadProductionConfig(fixture.configPath, fakeInterfaces()), /unsafe writable or untrusted ancestor/);
  await chmod(fixture.directory, 0o700);

  config.network.bindAddress = '127.0.0.1';
  config.network.allowedSubnet = '127.0.0.0/8';
  config.network.allowedOrigin = 'https://127.0.0.1:8443';
  await writeFile(fixture.configPath, JSON.stringify(config), { mode: 0o600 });
  await assert.rejects(loadProductionConfig(fixture.configPath, {
    lan0: [{ ...fakeInterfaces().lan0[0]!, address: '127.0.0.1', internal: false }],
  }), /RFC1918/);
});
