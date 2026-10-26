const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const installer = fs.readFileSync(path.join(root, 'deploy/lan-server/Install'), 'utf8');
function section(start, end) {
  const begin = installer.indexOf(`${start}() {`);
  const finish = installer.indexOf(`\n${end}() {`, begin);
  assert.ok(begin >= 0 && finish > begin, `${start} source boundary`);
  return installer.slice(begin, finish);
}
const lifecycle = section('validate_start_context', 'status_command');
const stopping = section('service_is_inactive', 'start_owned_services');
function bash(script, env = {}) {
  return spawnSync('bash', ['-c', `set -Eeuo pipefail\ndie() { echo "$*" >&2; exit 1; }\nnote() { echo "$*"; }\n${script}`],
    { env: { ...process.env, ...env }, encoding: 'utf8', timeout: 10000 });
}
function fakeLifecycle(action, failure = '', activeState = 'inactive') {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'lgh-host-lifecycle-'));
  const log = path.join(temporary, 'actions');
  fs.writeFileSync(log, '');
  const preserved = ['saved-game', 'tls-identity', 'credential-hash', 'installer-state', 'server-config'];
  for (const item of preserved) fs.writeFileSync(path.join(temporary, item), `unchanged fake ${item}`);
  fs.writeFileSync(path.join(temporary, 'app-unit'), 'owned fixture');
  fs.writeFileSync(path.join(temporary, 'db-unit'), 'owned fixture');
  const script = `
    APP_UNIT="$FIXTURE/app-unit"; DB_UNIT="$FIXTURE/db-unit"; RELEASES_DIR="$FIXTURE/releases"
    record() { echo "$*" >> "$LOG"; }
    load_installed_context() { record load; [[ $FAIL != ownership ]] || die ownership; }
    state_value() { case "$1" in installed) echo true;; releaseId) echo 0.1.14-fixture;; esac; }
    service_command() {
      record "service $*"
      if [[ $1 == show ]]; then [[ $FAIL != state-error ]] || return 124; echo "$ACTIVE"; fi
      if [[ $1 == stop && $FAIL == stop ]]; then return 1; fi
      if [[ $1 == start && $FAIL == start ]]; then return 1; fi
    }
    wait_for_database() { record database-ready; [[ $FAIL != database ]]; }
    verify_database_ledger() { record ledger; [[ $FAIL != ledger ]]; }
    readiness_check() { record https-ready; [[ $FAIL != https ]]; }
    status_command() { record status; }
    ${stopping}
    ${lifecycle}
    # Stub only the OS observation boundary, after loading the actual orchestration.
    validate_start_context() { record preflight; [[ $FAIL != network ]] || die network; }
    INTERFACE_NAME=lan0; BIND_ADDRESS=192.168.50.10; ALLOWED_SUBNET=192.168.50.0/24; GATEWAY=192.168.50.1
    lifecycle_command "$ACTION"
  `;
  try {
    const result = bash(script, { FIXTURE: temporary, LOG: log, ACTION: action, FAIL: failure, ACTIVE: activeState });
    for (const item of preserved) assert.equal(fs.readFileSync(path.join(temporary, item), 'utf8'), `unchanged fake ${item}`);
    return { ...result, actions: fs.readFileSync(log, 'utf8').trim().split('\n') };
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
}
test('Ubuntu desktop fake-boundary Python suite passes without sudo or deployment', () => {
  const result = spawnSync('python3', ['-m', 'unittest', 'discover', '-s', 'deploy/lan-server/test', '-p', 'desktop_test.py', '-v'], { cwd: root, encoding: 'utf8', timeout: 20000 });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /Ran 19 tests/);
});
test('first click start verifies context, starts only owned units, checks ledger and TLS before success', () => {
  const result = fakeLifecycle('start');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.actions, ['load', 'preflight', 'service start little-game-hub-db.service', 'database-ready', 'ledger', 'service start little-game-hub.service', 'https-ready', 'status']);
  assert.match(result.stdout, /Verified physical LAN/);
  assert.match(result.stdout, /Host ready/);
});
test('restart validates before stopping and proves both inactive before starting', () => {
  const result = fakeLifecycle('restart');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.actions.slice(0, 6), ['load', 'preflight', 'service stop little-game-hub.service', 'service show --property=ActiveState --value little-game-hub.service', 'service stop little-game-hub-db.service', 'service show --property=ActiveState --value little-game-hub-db.service']);
  assert.equal(result.actions[6], 'service start little-game-hub-db.service');
});
test('stop works without current LAN readiness and leaves persisted paths intact', () => {
  const result = fakeLifecycle('stop', 'network');
  assert.equal(result.status, 0, result.stderr);
  assert.ok(!result.actions.includes('preflight'));
  assert.ok(!result.actions.some(item => item.includes('start')));
  assert.match(result.stdout, /preserved/);
});
test('ownership, network, start, database, ledger and TLS failures never report a ready host', () => {
  for (const failure of ['ownership', 'network', 'start', 'database', 'ledger', 'https']) {
    const result = fakeLifecycle('start', failure);
    assert.notEqual(result.status, 0, failure);
    assert.doesNotMatch(result.stdout, /Host ready/);
    if (['ownership', 'network'].includes(failure)) assert.ok(!result.actions.some(item => item.includes('service start')), failure);
    if (failure === 'ledger') assert.ok(!result.actions.includes('service start little-game-hub.service'));
  }
});
test('unknown, failed, transitioning or timed-out stop evidence never permits restart', () => {
  for (const [failure, state] of [['', 'active'], ['', 'deactivating'], ['', 'failed'], ['', ''], ['state-error', 'inactive'], ['stop', 'inactive']]) {
    const result = fakeLifecycle('restart', failure, state);
    assert.notEqual(result.status, 0, `${failure}/${state}`);
    assert.ok(!result.actions.some(item => item.startsWith('service start')));
    assert.doesNotMatch(result.stdout, /Host ready/);
  }
});
test('positive stop proof rejects timeout/bus errors before any destructive caller can continue', () => {
  for (const resultCode of [1, 3, 4, 124, 137]) {
    const result = bash(`
      ${stopping}
      APP_UNIT=/dev/null; DB_UNIT=/dev/null
      service_command() { [[ $1 != show ]] || { printf 'inactive\\n'; return ${resultCode}; }; }
      stop_and_verify_owned_services || exit 19
      echo DESTRUCTIVE_CONTINUATION
    `);
    assert.equal(result.status, 19, `${resultCode}: ${result.stderr}`);
    assert.doesNotMatch(result.stdout, /DESTRUCTIVE_CONTINUATION/);
  }
});
test('logs without a lock is read-only and refuses without creating a directory or file', () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'lgh-host-lock-'));
  try {
    const lock = path.join(temporary, 'absent', 'lock');
    const result = bash(`
      COMMAND=logs; LOCK_FILE="$LOCK"; OWNER_MARKER=fixture
      ensure_root_directory() { mkdir -p "$1"; }
      assert_no_symlink_ancestors() { :; }
      ${section('acquire_installer_lock', 'validate_fixed_path_ancestors')}
      acquire_installer_lock
    `, { LOCK: lock });
    assert.notEqual(result.status, 0);
    assert.deepEqual(fs.readdirSync(temporary), []);
    assert.match(result.stderr, /read-only/);
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
});
test('lifecycle uses exclusive lock, diagnostics/logs use shared lock, no lifecycle deploy bypass exists', () => {
  assert.match(installer, /install\|update\|repair\|start\|stop\|restart\|pair\|pairing-approve\|pairing-deny\|uninstall\) flock -n -x/);
  assert.match(installer, /status\|doctor\|devices\|pairing-requests\|logs\) flock -n -s/);
  const body = section('lifecycle_command', 'logs_command');
  assert.doesNotMatch(body, /generate_first_install|perform_fresh|apply_migrations|deploy_command|provision|rm -|write_state|enable |disable /);
  assert.match(installer, /start\|stop\|restart\) lifecycle_command "\$COMMAND" "\$@"/);
});
test('both launchers and installed desktop resources are checksummed as release identity inputs', () => {
  const builder = fs.readFileSync(path.join(root, 'deploy/lan-server/make-bundle.sh'), 'utf8');
  assert.match(builder, /find Install Host payload -type f/);
  assert.match(builder, /desktop\/host.py/);
  assert.match(builder, /desktop\/little-game-hub-host.desktop/);
  assert.match(installer, /Install\|Host\|payload/);
  assert.match(installer, /find Install Host payload -type f/);
  assert.match(installer, /006_viewer_membership.sql/);
  assert.match(installer, /\.protocolVersion==3/);
});

test('real start preflight rejects changed machine, runtime, network, config and migration identity', () => {
  const preflight = section('validate_start_context', 'lifecycle_command');
  for (const failure of ['', 'distro', 'machine', 'node', 'postgres', 'interface', 'address', 'port', 'config', 'migration']) {
    const result = bash(`
      NODE_BIN=/installed/node; PG_BIN=/postgres; RELEASES_DIR=/fixture/releases
      LAN_PORT=8443
      state_value() {
        case "$1" in
          hostIdSha256) echo host;; nodeBinary) echo /installed/node;; postgresBin) echo /postgres;;
          interfaceName) echo lan0;; bindAddress) echo 192.168.50.10;; port) echo 8443;;
          releaseId) echo fixture;; migrationManifestSha256) echo migration;;
        esac
      }
      validate_distro() { [[ $FAIL != distro ]] || die distro; }
      detect_host_identity() { HOST_ID_SHA256=host; if [[ $FAIL == machine ]]; then HOST_ID_SHA256=other; fi; }
      detect_installed_prerequisites() {
        if [[ $FAIL == node ]]; then NODE_BIN=/other/node; fi
        if [[ $FAIL == postgres ]]; then PG_BIN=/other/postgres; fi
        return 0
      }
      select_network() {
        INTERFACE_NAME=lan0; BIND_ADDRESS=192.168.50.10
        if [[ $FAIL == interface ]]; then INTERFACE_NAME=wg0; fi
        if [[ $FAIL == address ]]; then BIND_ADDRESS=192.168.50.11; fi
        if [[ $FAIL == port ]]; then LAN_PORT=9443; fi
        return 0
      }
      validate_preserved_config() { [[ $FAIL != config ]] || die config; }
      release_migration_hash() { if [[ $FAIL == migration ]]; then echo other; else echo migration; fi; }
      ${preflight}
      validate_start_context
      echo PREFLIGHT_PASSED
    `, { FAIL: failure });
    if (failure) {
      assert.notEqual(result.status, 0, failure);
      assert.doesNotMatch(result.stdout, /PREFLIGHT_PASSED/);
    } else assert.equal(result.status, 0, result.stderr);
  }
});

test('read-only PostgreSQL probes are bounded and ledger error output never becomes success', () => {
  const probe = section('database_ledger', 'readiness_check_once');
  for (const [code, output] of [[0, '001.sql'], [124, '001.sql'], [1, '001.sql'], [0, ''], [1, '']]) {
    const result = bash(`
      TEST_MODE=0; PG_BIN=/fake/postgres; SOCKET_DIR=/fake/socket; DB_PORT=55432; APP_USER=fixture; DB_NAME=fixture
      warn() { echo "$*" >&2; }
      jq() { echo 001.sql; }
      run_as_app() {
        [[ "$1 $2 $3 $4 $5" == "timeout --signal=TERM --kill-after=2s 10s /fake/postgres/psql" ]] || exit 98
        printf '%s\\n' "$OUTPUT"
        return "$CODE"
      }
      ${probe}
      verify_database_ledger /fixture || exit 17
      echo LEDGER_VERIFIED
    `, { CODE: String(code), OUTPUT: output });
    if (code === 0 && output === '001.sql') assert.equal(result.status, 0, result.stderr);
    else {
      assert.equal(result.status, 17, `${code}/${output}: ${result.stderr}`);
      assert.doesNotMatch(result.stdout, /LEDGER_VERIFIED/);
    }
  }
});
test('database readiness checks use bounded client probes and stop after fifty attempts', () => {
  const result = bash(`
    TEST_MODE=0; PG_BIN=/fake/postgres; SOCKET_DIR=/fake/socket; DB_PORT=55432; DB_USER=fixture
    attempts=0
    sleep() { :; }
    run_as_db() {
      [[ "$1 $2 $3 $4 $5" == "timeout --signal=TERM --kill-after=2s 2s /fake/postgres/psql" ]] || exit 98
      attempts=$((attempts+1)); return 124
    }
    ${section('wait_for_database', 'provision_application_database')}
    if wait_for_database; then exit 18; fi
    echo "ATTEMPTS=$attempts"
  `);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /ATTEMPTS=50/);
});
test('incoming Node runtime and official checksum are pinned without changing compatibility range', () => {
  const fetcher = fs.readFileSync(path.join(root, 'deploy/lan-server/fetch-node-runtime.mjs'), 'utf8');
  assert.match(fetcher, /const NODE_VERSION = '22\.23\.4'/);
  assert.match(fetcher, /b8492284c76a54baf58d61668dd0e41ee0fc98adabf9503d30f05d08f55b4406/);
  assert.match(fetcher, /expectedHex !== NODE_ARCHIVE_SHA256/);
  assert.match(installer, /\.bundledNodeVersion=="22\.23\.4"/);
  assert.match(installer, /\.nodeRange==">=22\.22\.0 <23"/);
  assert.doesNotMatch(installer, /signed release metadata/);
});

test('doctor bounds its listen-address query and requires successful output capture', () => {
  const doctor = section('doctor_command', 'pair_command');
  assert.match(doctor, /listen=\$\(run_as_app timeout --signal=TERM --kill-after=2s 10s/);
  assert.match(doctor, /SHOW listen_addresses'\) \\\n      \|\| die 'could not verify PostgreSQL listen_addresses/);
});
