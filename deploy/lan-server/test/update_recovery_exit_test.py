"""Actual update/EXIT-trap control flow with disposable filesystem fixtures.

These tests do not invoke systemd, PostgreSQL, root account changes or a host
installer. They run the production functions with TEST_MODE=0, narrow process
seams, and real file copies/renames. In particular, perform_update is a direct
top-level command: wrapping it in ``if`` or ``||`` would disable its errexit.
The migration files are real and unchanged; SQL execution is a ledger seam,
not a claim of PostgreSQL integration or target-host proof.
"""
import hashlib
import json
from pathlib import Path
import shlex
import shutil
import subprocess
import tempfile
import unittest

from netlink_unit_test import ROOT, function


OLD_RELEASE = '0.1.14-18ab251559155c37'
NEW_RELEASE = '0.1.14-28d2681d50a79e6c'
MARKER = 'little-game-hub-lan-installer-v1'
APP = 'little-game-hub.service'
DB = 'little-game-hub-db.service'
MIGRATIONS = sorted(path.name for path in (ROOT/'server/migrations').glob('*.sql'))


class UpdateExitRecoveryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='lgh-update-exit-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.app_root = self.root/'app'
        self.releases = self.app_root/'releases'
        self.old = self.releases/OLD_RELEASE
        self.incoming = self.root/'payload/runtime'
        self.config = self.root/'config'
        self.data = self.root/'data'
        self.pg = self.data/'postgresql'
        self.backups = self.root/'backups'
        self.services = self.root/'services'
        for path in [self.old, self.incoming, self.config, self.pg,
                     self.backups, self.services, self.root/'payload/docs', self.root/'baseline']:
            path.mkdir(parents=True, exist_ok=True)
        self.assertEqual(len(MIGRATIONS), 7)
        for release, names in [(self.old, MIGRATIONS[:6]), (self.incoming, MIGRATIONS)]:
            (release/'server/migrations').mkdir(parents=True)
            for name in names:
                shutil.copyfile(ROOT/'server/migrations'/name, release/'server/migrations'/name)
            (release/'schema-migrations.json').write_text(json.dumps(names))
            (release/'.installer-owner').write_text(MARKER+'\n')
        (self.old/'release.json').write_text(json.dumps({'releaseId': OLD_RELEASE}))
        (self.old/'.release-manifest.sha256').write_text('fixture old release manifest\n')
        (self.incoming/'node/bin').mkdir(parents=True)
        (self.incoming/'node/bin/node').write_text('fixture; never executed\n')
        (self.root/'payload/release.json').write_text(json.dumps({'releaseId': NEW_RELEASE}))
        (self.root/'new-launcher').write_text('fixture new launcher\n')
        (self.root/'launcher').write_text('fixture original launcher\n')
        (self.root/'sysusers').write_text('fixture sysusers\n')
        (self.root/'database.service').write_text('fixture owned database unit\n')
        (self.config/'.installer-owner').write_text(MARKER+'\n')
        (self.config/'identity-sentinel').write_bytes(b'fixture preserved identity\x00\x01\x02')
        (self.config/'server.json').write_text('{"fixture":"original config"}\n')
        (self.pg/'ledger').write_text('\n'.join(MIGRATIONS[:6])+'\n')
        (self.pg/'game-state').write_text('fixture original game state\n')
        for unit in [APP, DB]:
            (self.services/unit).write_text('active\n')

    def run_update(self, fault='', database_state='active'):
        (self.services/DB).write_text(database_state+'\n')
        if database_state == 'inactive':
            (self.services/APP).write_text('inactive\n')
        values = dict(
            WORK=str(self.root), ROOT_PREFIX=str(self.root), FAULT=fault,
            OWNER_MARKER=MARKER, APP_ROOT=str(self.app_root), RELEASES_DIR=str(self.releases),
            CURRENT_LINK=str(self.app_root/'current'), CONFIG_DIR=str(self.config),
            CONFIG_FILE=str(self.config/'server.json'), DATA_ROOT=str(self.data), PGDATA=str(self.pg),
            STATE_FILE=str(self.data/'installer-state.json'), BACKUP_ROOT=str(self.backups),
            APP_UNIT=str(self.root/'application.service'), DB_UNIT=str(self.root/'database.service'),
            INSTALLED_LAUNCHER=str(self.root/'launcher'), ARTIFACT_INSTALL=str(self.root/'new-launcher'),
            PAYLOAD_DIR=str(self.root/'payload'), RELEASE_JSON=str(self.root/'payload/release.json'),
            SYSUSERS_FILE=str(self.root/'sysusers'), ACTION_LOG=str(self.root/'actions'),
            APP_USER='fixture-app', DB_USER='fixture-db', SERVICE_GROUP='fixture-group',
            PG_BIN='/fixture/postgresql', SOCKET_DIR=str(self.root/'socket'), DB_PORT='55432',
            DB_NAME='fixture_db', NODE_BIN=str(self.app_root/'current/node/bin/node'),
            INTERFACE_NAME='fixture0', BIND_ADDRESS='192.168.50.10', LAN_PORT='8443',
            SERVER_NAME='Fixture host', HOST_ID_SHA256='0'*64, TLS_CERT=str(self.config/'identity-sentinel'),
            OLD_RELEASE=OLD_RELEASE, NEW_RELEASE=NEW_RELEASE)
        script = 'set -Eeuo pipefail\nshopt -s inherit_errexit\n'
        script += ''.join(key+'='+shlex.quote(value)+'\n' for key, value in values.items())
        names = [
            'render_legacy_application_unit', 'render_netlink_application_unit', 'render_application_unit',
            'snapshot_application_unit', 'migrate_application_unit', 'restore_application_unit',
            'install_release', 'switch_release', 'release_migration_hash', 'assert_historical_migrations_unchanged',
            'require_update_database_running', 'wait_for_database', 'apply_migrations', 'database_ledger',
            'verify_database_ledger', 'readiness_check_once', 'readiness_check', 'render_state', 'write_state',
            'copy_management_launcher', 'service_command', 'service_is_inactive', 'stop_and_verify_owned_services',
            'start_owned_services', 'restore_file_atomically', 'restore_update_management',
            'cleanup_new_release_temp', 'safe_remove_tree', 'rollback_update', 'installer_exit', 'perform_update']
        script += '\n'.join(function(name) for name in names)
        script += r'''
TEST_MODE=0; APP_UID=1001; DB_UID=1002; APP_GID=1001
ROLLBACK_APP_UNIT_SHA=''; ROLLBACK_NEW_APP_UNIT_SHA=''; ROLLBACK_APP_UNIT_SNAPSHOT=''
ROLLBACK_BACKUP=''; ROLLBACK_OLD_RELEASE=''; ROLLBACK_NEW_RELEASE=''; ROLLBACK_NEW_TEMP=''
ROLLBACK_MANAGEMENT_BACKUP_READY=0; ROLLBACK_CLUSTER_SNAPSHOT_READY=0
ROLLBACK_NEW_RELEASE_CREATED=0; ROLLBACK_IN_PROGRESS=0
TRANSACTION_KIND=update; TRANSACTION_COMPLETE=0; EXIT_SIGNAL=''; BOOTSTRAP_TEMP=''
die() { printf 'REFUSED: %s\n' "$*" >&2; exit 1; }
warn() { printf 'WARNING: %s\n' "$*" >&2; }
note() { printf '%s\n' "$*"; }
file_sha() { sha256sum -- "$1" | awk '{print $1}'; }
state_value() { jq -r --arg key "$1" '.[$key]' "$STATE_FILE"; }
# Ownership and process privileges are not being tested in this fixture.
chown() { return 0; }
install() { command install -p -m 0644 -- "${@: -2}"; }
repair_regular() { [[ -f $1 && ! -L $1 ]] || die 'not a regular fixture file'; }
validate_preserved_config() { return 0; }
restore_prerequisite_guards() { return 0; }
cleanup_staged_bundle() { return 0; }
cleanup_pending_state() { return 0; }
sleep() { return 0; }
mkdir() {
  local argument
  for argument in "$@"; do
    if [[ $argument == "$RELEASES_DIR/.new-$NEW_RELEASE-"* ]]; then
      printf 'candidate-install\n' >>"$ACTION_LOG"
    fi
  done
  command mkdir "$@"
}
rm() {
  if (( ROLLBACK_IN_PROGRESS == 1 )) && [[ $FAULT == candidate-cleanup ]]; then return 54; fi
  command rm "$@"
}
timeout() {
  while [[ $1 == --* ]]; do shift; done
  shift
  "$@"
}
systemctl() {
  local action=$1 unit=${*: -1}
  printf '%s\n' "$*" >>"$ACTION_LOG"
  case "$action" in
    show)
      [[ $FAULT != status-query ]] || return 41
      cat "$WORK/services/$unit"
      return 0 ;;
    stop)
      if (( ROLLBACK_IN_PROGRESS == 1 )) && [[ $FAULT == recovery-stop ]]; then return 51; fi
      printf 'inactive\n' >"$WORK/services/$unit"
      return 0 ;;
    start)
      if (( ROLLBACK_IN_PROGRESS == 1 )) && [[ $FAULT == recovery-db-start && $unit == little-game-hub-db.service ]]; then return 52; fi
      printf 'active\n' >"$WORK/services/$unit"
      return 0 ;;
    daemon-reload) return 0 ;;
    *) return 99 ;;
  esac
}
run_as_db() {
  printf 'db-probe recovery=%s\n' "$ROLLBACK_IN_PROGRESS" >>"$ACTION_LOG"
  [[ $(<"$WORK/services/little-game-hub-db.service") == active ]] || return 2
  [[ $FAULT != db-not-ready ]] || return 2
  if (( ROLLBACK_IN_PROGRESS == 1 )) && [[ $FAULT == recovery-db-ready ]]; then return 2; fi
  return 0
}
run_as_app() {
  local argument sql_file=''
  while (($#)); do
    argument=$1; shift
    if [[ $argument == -f ]]; then sql_file=$1; shift; fi
  done
  [[ $(<"$WORK/services/little-game-hub-db.service") == active ]] || return 2
  if [[ -z $sql_file ]]; then
    if (( ROLLBACK_CLUSTER_SNAPSHOT_READY == 0 )) && [[ $FAULT == ledger-query || $FAULT == candidate-cleanup ]]; then return 23; fi
    cat "$PGDATA/ledger"
    return 0
  fi
  local name=${sql_file##*/}
  if [[ $name == 007_pairing_requests.sql ]]; then
    printf 'fixture migrated game state\n' >"$PGDATA/game-state"
    [[ $FAULT != migration ]] || return 37
  fi
  grep -Fx "$name" "$PGDATA/ledger" >/dev/null || printf '%s\n' "$name" >>"$PGDATA/ledger"
  return 0
}
curl() {
  [[ $(<"$WORK/services/little-game-hub-db.service") == active ]] || return 55
  [[ $(<"$WORK/services/little-game-hub.service") == active ]] || return 55
  if (( ROLLBACK_IN_PROGRESS == 0 )) && [[ $FAULT == update-readiness ]]; then return 55; fi
  if (( ROLLBACK_IN_PROGRESS == 1 )) && [[ $FAULT == recovery-app-ready ]]; then return 55; fi
  printf '{"status":"ready"}\n'
  return 0
}
test_pause() {
  if [[ $1 == after_state && ( $FAULT == after-state || $FAULT == recovery-* ) ]]; then return 73; fi
  return 0
}
render_netlink_application_unit >"$APP_UNIT"
switch_release "$OLD_RELEASE"
write_state true "$OLD_RELEASE" "$RELEASES_DIR/$OLD_RELEASE"
cp -a "$CONFIG_DIR" "$PGDATA" "$STATE_FILE" "$INSTALLED_LAUNCHER" "$APP_UNIT" "$WORK/baseline/"
trap installer_exit EXIT
# Deliberately NOT conditional: match deploy_command's production invocation.
perform_update "$NEW_RELEASE"
TRANSACTION_COMPLETE=1
'''
        return subprocess.run(['/bin/bash', '-c', script], capture_output=True, text=True, timeout=30)

    def actions(self):
        path = self.root/'actions'
        return path.read_text().splitlines() if path.exists() else []

    def service_state(self, unit):
        return (self.services/unit).read_text().strip()

    def snapshots(self):
        return list(self.backups.glob('update-*'))

    def assert_original_management(self):
        for path in [self.config, self.pg, self.data/'installer-state.json',
                     self.root/'launcher', self.root/'application.service']:
            baseline = self.root/'baseline'/path.name
            if path.is_dir():
                actual = {str(p.relative_to(path)): p.read_bytes() for p in path.rglob('*') if p.is_file()}
                expected = {str(p.relative_to(baseline)): p.read_bytes() for p in baseline.rglob('*') if p.is_file()}
                self.assertEqual(actual, expected, path)
            else:
                self.assertEqual(path.read_bytes(), baseline.read_bytes(), path)
        self.assertEqual((self.app_root/'current').readlink(), Path('releases')/OLD_RELEASE)

    def assert_pre_snapshot_failure(self, result, candidate_started=False):
        self.assertNotEqual(result.returncode, 0, result.stdout)
        self.assert_original_management()
        self.assertEqual(self.snapshots(), [])
        self.assertFalse((self.releases/NEW_RELEASE).exists())
        self.assertFalse(any(action.startswith(('start ', 'stop ', 'daemon-reload')) for action in self.actions()))
        self.assertEqual('candidate-install' in self.actions(), candidate_started)
        self.assertNotIn('update rollback was incomplete', result.stderr)

    def test_stopped_database_refuses_before_candidate_or_backup_and_stays_stopped(self):
        result = self.run_update(database_state='inactive')
        self.assert_pre_snapshot_failure(result)
        self.assertIn('Start', result.stderr)
        self.assertEqual(self.service_state(APP), 'inactive')
        self.assertEqual(self.service_state(DB), 'inactive')
        self.assertFalse(any(action.startswith('db-probe') for action in self.actions()))

    def test_transitional_database_refuses_without_service_changes(self):
        result = self.run_update(database_state='activating')
        self.assert_pre_snapshot_failure(result)
        self.assertEqual(self.service_state(DB), 'activating')

    def test_failed_state_query_refuses_before_changes(self):
        self.assert_pre_snapshot_failure(self.run_update('status-query'))

    def test_active_but_unready_database_refuses_before_changes(self):
        result = self.run_update('db-not-ready')
        self.assert_pre_snapshot_failure(result)
        self.assertEqual(sum(action.startswith('db-probe') for action in self.actions()), 50)

    def test_query_race_after_preflight_cleans_candidate_without_false_rollback_warning(self):
        result = self.run_update('ledger-query')
        self.assert_pre_snapshot_failure(result, candidate_started=True)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(self.service_state(APP), 'active')
        self.assertEqual(self.service_state(DB), 'active')

    def test_failed_early_candidate_cleanup_keeps_genuine_warning_and_failure_status(self):
        result = self.run_update('candidate-cleanup')
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assert_original_management()
        self.assertEqual(self.snapshots(), [])
        self.assertTrue((self.releases/NEW_RELEASE).is_dir())
        self.assertIn('candidate-install', self.actions())
        self.assertFalse(any(action.startswith(('start ', 'stop ', 'daemon-reload')) for action in self.actions()))
        self.assertIn('update rollback was incomplete', result.stderr)
        self.assertNotIn('prior release, cluster, config, launcher, and installer state were restored', result.stderr)

    def assert_successful_rollback(self, fault, expected_exit):
        result = self.run_update(fault)
        self.assertEqual(result.returncode, expected_exit, result.stderr)
        self.assert_original_management()
        self.assertEqual(self.service_state(APP), 'active')
        self.assertEqual(self.service_state(DB), 'active')
        self.assertEqual(len(self.snapshots()), 1)
        snapshot = self.snapshots()[0]
        self.assertTrue((snapshot/'postgresql/ledger').is_file())
        self.assertEqual(len(list(snapshot.glob('failed-postgresql-*'))), 1)
        self.assertFalse((self.releases/NEW_RELEASE).exists())
        self.assertIn('prior release, cluster, config, launcher, and installer state were restored', result.stderr)
        self.assertNotIn('update rollback was incomplete', result.stderr)
        actions = self.actions()
        self.assertIn('db-probe recovery=1', actions)
        self.assertEqual(actions[-1], 'start little-game-hub.service')

    def test_failed_seventh_migration_restores_original_cluster_and_both_services(self):
        self.assert_successful_rollback('migration', 37)

    def test_failed_new_app_readiness_restores_original_unit_and_both_services(self):
        self.assert_successful_rollback('update-readiness', 1)

    def test_failure_after_management_publication_preserves_original_failure_status(self):
        self.assert_successful_rollback('after-state', 73)

    def assert_genuine_recovery_failure(self, fault, warning):
        result = self.run_update(fault)
        self.assertEqual(result.returncode, 73, result.stderr)
        self.assertEqual(len(self.snapshots()), 1)
        self.assertTrue((self.snapshots()[0]/'postgresql/ledger').is_file())
        self.assertTrue((self.releases/NEW_RELEASE).is_dir())
        self.assertIn(warning, result.stderr)
        self.assertIn('update rollback was incomplete', result.stderr)
        self.assertNotIn('prior release, cluster, config, launcher, and installer state were restored', result.stderr)
        return result

    def test_failed_stop_proof_never_replaces_cluster_or_management(self):
        self.assert_genuine_recovery_failure('recovery-stop', 'could not prove both owned services stopped')
        self.assertEqual((self.app_root/'current').readlink(), Path('releases')/NEW_RELEASE)
        self.assertEqual(json.loads((self.data/'installer-state.json').read_text())['releaseId'], NEW_RELEASE)
        self.assertEqual((self.pg/'ledger').read_text().splitlines(), MIGRATIONS)
        self.assertEqual(list(self.snapshots()[0].glob('failed-postgresql-*')), [])

    def test_failed_database_restart_retains_snapshot_and_stopped_application(self):
        self.assert_genuine_recovery_failure('recovery-db-start', 'database service failed to start during recovery')
        self.assert_original_management()
        self.assertEqual(self.service_state(APP), 'inactive')
        self.assertEqual(self.service_state(DB), 'inactive')

    def test_failed_database_readiness_retains_snapshot_and_stopped_application(self):
        self.assert_genuine_recovery_failure('recovery-db-ready', 'database readiness failed during recovery')
        self.assert_original_management()
        self.assertEqual(self.service_state(APP), 'inactive')
        self.assertEqual(self.service_state(DB), 'active')

    def test_failed_application_readiness_keeps_genuine_recovery_warning(self):
        self.assert_genuine_recovery_failure('recovery-app-ready', 'application readiness failed during recovery')
        self.assert_original_management()

    def test_normal_test6_six_to_seven_migration_update_and_retained_snapshot(self):
        result = self.run_update()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stderr, '')
        self.assertEqual(self.service_state(APP), 'active')
        self.assertEqual(self.service_state(DB), 'active')
        self.assertEqual((self.app_root/'current').readlink(), Path('releases')/NEW_RELEASE)
        state = json.loads((self.data/'installer-state.json').read_text())
        self.assertEqual(state['releaseId'], NEW_RELEASE)
        self.assertEqual(state['appUnitSha256'], hashlib.sha256((self.root/'application.service').read_bytes()).hexdigest())
        self.assertEqual((self.pg/'ledger').read_text().splitlines(), MIGRATIONS)
        self.assertEqual(len(self.snapshots()), 1)
        self.assertEqual((self.snapshots()[0]/'postgresql/ledger').read_text().splitlines(), MIGRATIONS[:6])
        self.assertEqual((self.config/'identity-sentinel').read_bytes(), (self.root/'baseline/config/identity-sentinel').read_bytes())
        for name in MIGRATIONS:
            self.assertEqual((self.releases/NEW_RELEASE/'server/migrations'/name).read_bytes(),
                             (ROOT/'server/migrations'/name).read_bytes())


if __name__ == '__main__':
    unittest.main()
