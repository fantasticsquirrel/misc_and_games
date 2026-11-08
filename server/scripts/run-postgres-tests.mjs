import { randomBytes } from 'node:crypto';
import { chmod, chown, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const serverDir = fileURLToPath(new URL('..', import.meta.url));
const rootDir = dirname(serverDir);
const pgBin = process.env.PG16_BIN ?? '/usr/lib/postgresql/16/bin';
const evidenceDir = process.env.LAN_TEST_EVIDENCE_DIR
  ?? join(tmpdir(), `lan-phase-b-evidence-${new Date().toISOString().replace(/[:.]/g, '-')}`);
const clusterRoot = await mkdtemp(join(tmpdir(), 'lgh-phase-b-pg-'));
const dataDir = join(clusterRoot, 'data');
const socketDir = join(clusterRoot, 'socket');
const pgLog = join(clusterRoot, 'postgresql.log');
const tlsDir = join(clusterRoot, 'tls');
const keyPath = join(tlsDir, 'loopback.key');
const certPath = join(tlsDir, 'loopback.crt');
const productionKeyPath = join(tlsDir, 'production-test.key');
const productionCertPath = join(tlsDir, 'production-test.crt');
const otherKeyPath = join(tlsDir, 'other-test.key');
const wrongSanKeyPath = join(tlsDir, 'wrong-san-test.key');
const wrongSanCertPath = join(tlsDir, 'wrong-san-test.crt');
const hashKeyPath = join(tlsDir, 'credential-hash.key');
let pgStarted = false;

function command(binary, args, options = {}) {
  const asPostgres = process.getuid?.() === 0 && options.postgres;
  const executable = asPostgres ? '/usr/sbin/runuser' : binary;
  const finalArgs = asPostgres ? ['-u', 'postgres', '--', binary, ...args] : args;
  const result = spawnSync(executable, finalArgs, {
    cwd: options.cwd ?? rootDir,
    env: { ...process.env, ...(options.env ?? {}) },
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
    timeout: options.timeout,
    killSignal: 'SIGTERM',
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  if (result.status !== 0 && !options.allowFailure) {
    throw new Error(`${binary} failed (${result.status}):\n${output}`);
  }
  return { status: result.status ?? 1, output };
}

async function prepareOwner() {
  if (process.getuid?.() !== 0) return process.env.USER ?? 'postgres';
  const uid = Number(command('/usr/bin/id', ['-u', 'postgres']).output.trim());
  const gid = Number(command('/usr/bin/id', ['-g', 'postgres']).output.trim());
  await chown(clusterRoot, uid, gid);
  await chown(socketDir, uid, gid);
  return 'postgres';
}

function safeClusterPath(path) {
  return path.startsWith(`${tmpdir()}/lgh-phase-b-pg-`) && dirname(path) === tmpdir();
}

try {
  await mkdir(evidenceDir, { recursive: true, mode: 0o700 });
  await mkdir(socketDir, { mode: 0o700 });
  await mkdir(tlsDir, { mode: 0o700 });
  const pgUser = await prepareOwner();
  const postgresVersion = command(join(pgBin, 'postgres'), ['--version']).output.trim();
  const opensslVersion = command('openssl', ['version']).output.trim();
  await writeFile(
    join(evidenceDir, 'runtime.log'),
    `node=${process.version}\n${postgresVersion}\n${opensslVersion}\n`,
    { mode: 0o600 },
  );
  command('npm', ['run', 'build', '--workspace', '@little-game-hub/multiplayer-client']);
  command('npm', ['run', 'build', '--workspace', '@little-game-hub/game-battleship']);
  command('npm', ['run', 'build', '--workspace', '@little-game-hub/game-capture-globe']);
  const build = command('npm', ['run', 'build', '--workspace', 'server']);
  await writeFile(join(evidenceDir, 'server-build.log'), build.output, { mode: 0o600 });

  command(join(pgBin, 'initdb'), [
    '-D', dataDir, '--no-locale', '--encoding=UTF8', '--auth-local=trust', '--auth-host=reject',
  ], { postgres: true });
  command(join(pgBin, 'pg_ctl'), [
    '-D', dataDir,
    '-l', pgLog,
    '-o', `-c listen_addresses='' -c unix_socket_directories='${socketDir}' -c fsync=on -c synchronous_commit=on`,
    '-w', 'start',
  ], { postgres: true });
  pgStarted = true;

  const openssl = command('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-nodes', '-days', '1',
    '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1',
    '-keyout', keyPath, '-out', certPath,
  ]);
  await chmod(keyPath, 0o600);
  await chmod(certPath, 0o600);
  command('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-nodes', '-days', '1',
    '-subj', '/CN=192.168.50.10', '-addext', 'subjectAltName=IP:192.168.50.10',
    '-keyout', productionKeyPath, '-out', productionCertPath,
  ]);
  command('openssl', [
    'genpkey', '-algorithm', 'RSA', '-pkeyopt', 'rsa_keygen_bits:2048', '-out', otherKeyPath,
  ]);
  command('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-nodes', '-days', '1',
    '-subj', '/CN=192.168.50.10', '-addext', 'subjectAltName=IP:192.168.50.11',
    '-keyout', wrongSanKeyPath, '-out', wrongSanCertPath,
  ]);
  await chmod(productionKeyPath, 0o600);
  await chmod(productionCertPath, 0o600);
  await chmod(otherKeyPath, 0o600);
  await chmod(wrongSanKeyPath, 0o600);
  await chmod(wrongSanCertPath, 0o600);
  const hashKey = randomBytes(32);
  await writeFile(hashKeyPath, hashKey, { mode: 0o600 });
  await writeFile(join(evidenceDir, 'tls-generation.log'), openssl.output.replace(/[.+*]+/g, ''), { mode: 0o600 });

  const selectedTests = process.env.LGH_SERVER_TEST_FILES === 'capture-browser'
    ? ['dist/test/resource-cleanup.test.js', 'dist/test/capture-globe-browser.integration.js']
    : process.env.LGH_SERVER_TEST_FILES === 'battleship-browser'
      ? ['dist/test/battleship-browser.integration.js']
      : process.env.LGH_SERVER_TEST_FILES === 'battleship-acceptance'
        ? ['dist/test/app-client.integration.test.js', 'dist/test/battleship.integration.test.js', 'dist/test/sqlite-adapter.test.js']
      : ['dist/test/*.test.js'];
  const tests = command(process.execPath, [
    '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--test', '--test-concurrency=1', ...selectedTests,
  ], {
    cwd: serverDir,
    env: {
      TEST_PG_SOCKET: socketDir,
      TEST_PG_USER: pgUser,
      TEST_HASH_KEY_B64: hashKey.toString('base64'),
      TEST_HASH_KEY_FILE: hashKeyPath,
      TEST_TLS_KEY: keyPath,
      TEST_TLS_CERT: certPath,
      TEST_PRODUCTION_TLS_KEY: productionKeyPath,
      TEST_PRODUCTION_TLS_CERT: productionCertPath,
      TEST_OTHER_TLS_KEY: otherKeyPath,
      TEST_WRONG_SAN_TLS_KEY: wrongSanKeyPath,
      TEST_WRONG_SAN_TLS_CERT: wrongSanCertPath,
      TEST_PG_BIN: pgBin,
    },
    allowFailure: true,
    timeout: process.env.LGH_SERVER_TEST_FILES === 'capture-browser' ? 1_290_000
      : process.env.LGH_SERVER_TEST_FILES === 'battleship-browser' ? 240_000
        : process.env.LGH_SERVER_TEST_FILES === 'battleship-acceptance' ? 240_000 : 300_000,
  });
  await writeFile(join(evidenceDir, 'server-tests.tap'), tests.output, { mode: 0o600 });
  process.stdout.write(tests.output);
  process.stdout.write(`Phase B evidence: ${evidenceDir}\n`);
  if (tests.status !== 0) process.exitCode = tests.status;
} finally {
  if (pgStarted) {
    command(join(pgBin, 'pg_ctl'), ['-D', dataDir, '-m', 'fast', '-w', 'stop'], { postgres: true, allowFailure: true });
  }
  try {
    await cp(pgLog, join(evidenceDir, 'postgresql.log'));
    const log = await readFile(join(evidenceDir, 'postgresql.log'), 'utf8');
    await writeFile(
      join(evidenceDir, 'postgresql.log'),
      log.replaceAll(clusterRoot, '<DISPOSABLE_CLUSTER>'),
      { mode: 0o600 },
    );
  } catch {
    // Initialization failures are already captured on stderr.
  }
  if (safeClusterPath(clusterRoot)) await rm(clusterRoot, { recursive: true, force: true });
}
