const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const installer = fs.readFileSync(path.join(__dirname, '../deploy/lan-server/Install'), 'utf8');
// Exercise the actual metadata validator without root, services, network, credentials,
// or bypassing the production installer's distinct privileged host checks.
const validate = installer.slice(installer.indexOf('validate_bundle() {'), installer.indexOf('\ncleanup_staged_bundle()'));
const games = ['battleship.naval.v1', 'capture-globe.conquest.v1', 'checkers.american.v1', 'chess.casual.v1'];
const migrations = ['001_phase_b.sql', '002_match_lifecycle.sql', '003_operations_readiness.sql', '004_capture_globe.sql', '005_multiplayer_consent.sql', '006_viewer_membership.sql', '007_pairing_requests.sql'];
function fixture(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capture-bundle-metadata-'));
  const payload = path.join(root, 'payload');
  function write(relative, data) {
    const target = path.join(payload, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, data);
  }
  const release = { schemaVersion: 1, protocolVersion: 3, supportedGames: games, schemaMigrations: migrations,
    releaseId: '0.1.14-1111111111111111', applicationVersion: '0.1.14', sourceRevision: '0'.repeat(40), sourceTreeState: 'modified', sourceDateEpoch: 1,
    builtWithNode: '24.19.0', nodeRange: '>=22.22.0 <23', bundledNodeVersion: '22.23.4', bundledNodeArchive: 'node-v22.23.4-linux-x64.tar.gz',
    bundledNodeSha256: 'b8492284c76a54baf58d61668dd0e41ee0fc98adabf9503d30f05d08f55b4406', buildSafety: 'official Node SHASUMS256 verified; metadata fixture' };
  const json = (name, value) => write(name, JSON.stringify(value));
  json('release.json', release); json('runtime/runtime-games.json', games); json('runtime/schema-migrations.json', migrations); json('runtime/runtime-protocol.json', { protocolVersion: 3 });
  for (const file of ['server/dist/src/cli.js', 'server/dist/src/admin-cli.js', 'server/dist/src/pairing-requests-cli.js', 'server/dist/src/device-status-cli.js', 'server/dist/src/device-status.js', 'server/dist/src/operations-cli.js', 'server/dist/src/repair-check-cli.js', 'server/dist/src/schema.js', 'server/package.json', 'node/bin/node', 'node/LICENSE']) write(`runtime/${file}`, 'fixture\n');
  write('runtime/desktop/repair-recovery.py', fs.readFileSync(path.join(__dirname, '../deploy/lan-server/repair-recovery.py')));
  fs.chmodSync(path.join(payload, 'runtime/node/bin/node'), 0o700);
  const checksum = `${release.bundledNodeSha256}  ${release.bundledNodeArchive}\n`;
  write('runtime/node/SHASUMS256.txt', checksum); write('runtime/node/archive.sha256', checksum);
  const check = () => spawnSync('bash', ['-c', `set -euo pipefail\ndie() { echo "$*" >&2; exit 1; }\nvalidate_bundle_transport() { :; }\n${validate}\nvalidate_bundle`],
    { encoding: 'utf8', env: { ...process.env, PAYLOAD_DIR: payload, RELEASE_JSON: path.join(payload, 'release.json') } });
  try { run({ release, json, check, payload }); } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
test('current paired-app bundle metadata is accepted without privileged host operations', () => fixture(({ check }) => {
  const result = check(); assert.equal(result.status, 0, result.stderr);
}));
test('bundle metadata rejects a missing incoming repair checker without weakening inventory', () => fixture(({ check, payload }) => {
  fs.unlinkSync(path.join(payload, 'runtime/server/dist/src/repair-check-cli.js'));
  const result = check();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /bundle runtime is incomplete: server\/dist\/src\/repair-check-cli\.js/);
}));
test('bundle metadata requires the local approval CLI in the seven-migration candidate', () => fixture(({ check, payload }) => {
  fs.unlinkSync(path.join(payload, 'runtime/server/dist/src/pairing-requests-cli.js'));
  const result = check();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /bundle runtime is incomplete: server\/dist\/src\/pairing-requests-cli\.js/);
}));
test('bundle metadata rejects a missing recovery helper without weakening inventory', () => fixture(({ check, payload }) => {
  fs.unlinkSync(path.join(payload, 'runtime/desktop/repair-recovery.py'));
  const result = check();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /bundle runtime is incomplete: desktop\/repair-recovery\.py/);
}));
test('bundle metadata rejects old protocol and mismatched games or migration ledger', () => fixture(({ release, json, check }) => {
  for (const mutation of [
    { ...release, protocolVersion: 1 },
    { ...release, bundledNodeVersion: '22.22.0', bundledNodeArchive: 'node-v22.22.0-linux-x64.tar.gz' },
    { ...release, bundledNodeVersion: '22.23.3', bundledNodeArchive: 'node-v22.23.3-linux-x64.tar.gz', bundledNodeSha256: '1084aa36196bba4c3a5e69a1ee388a6e4ff729dad09445fbcd434b28fe3c24af' },
    { ...release, bundledNodeSha256: 'a'.repeat(64) },
    { ...release, protocolVersion: 2 },
    { ...release, supportedGames: games.slice(1) },
    { ...release, schemaMigrations: migrations.slice(0, -1) },
    { ...release, unexpectedField: true },
  ]) { json('release.json', mutation); assert.notEqual(check().status, 0); }
  json('release.json', release);
  json('runtime/runtime-protocol.json', { protocolVersion: 1 }); assert.notEqual(check().status, 0);
  json('runtime/runtime-protocol.json', { protocolVersion: 2 }); assert.notEqual(check().status, 0);
  json('runtime/runtime-protocol.json', { protocolVersion: 3 });
  json('runtime/schema-migrations.json', migrations.slice(0, -1)); assert.notEqual(check().status, 0);
}));
