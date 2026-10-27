"""Production ordinary-update/rollback wiring with disposable files and service seams."""
import hashlib
import json
import shlex
import unittest
import netlink_unit_test as unit_helpers

function = unit_helpers.function


class NetlinkOrdinaryUpdateTests(unittest.TestCase):
    setUp = unit_helpers.ApplicationUnitMigrationTests.setUp
    shell = unit_helpers.ApplicationUnitMigrationTests.shell

    def update(self, fault=''):
        config = self.root/'config'; config.mkdir()
        (config/'.installer-owner').write_text('little-game-hub-lan-installer-v1\n')
        (config/'sentinel').write_text('original config')
        pg = self.root/'postgresql'; pg.mkdir(); (pg/'sentinel').write_text('original database')
        (self.root/'backups').mkdir(); (self.root/'releases').mkdir()
        state = self.root/'state.json'
        self.original_state = dict(releaseId='0.1.14-1111111111111111', migrationManifestSha256='ledger',
                                   appUnitSha256=hashlib.sha256(self.legacy.encode()).hexdigest())
        state.write_text(json.dumps(self.original_state))
        (self.root/'launcher').write_text('original launcher')
        code = '\n'.join(function(name) for name in ('perform_update', 'restore_file_atomically',
                                                     'restore_update_management', 'rollback_update'))
        code += '\nWORK=' + shlex.quote(str(self.root)) + '\nFAULT=' + shlex.quote(fault)
        code += r'''
CONFIG_DIR="$WORK/config"; PGDATA="$WORK/postgresql"; STATE_FILE="$WORK/state.json"
INSTALLED_LAUNCHER="$WORK/launcher"; BACKUP_ROOT="$WORK/backups"; RELEASES_DIR="$WORK/releases"
ROLLBACK_MANAGEMENT_BACKUP_READY=0; ROLLBACK_CLUSTER_SNAPSHOT_READY=0
ROLLBACK_NEW_RELEASE_CREATED=0; ROLLBACK_NEW_TEMP=''; ROLLBACK_NEW_RELEASE=''
note() { :; }; warn() { printf '%s\n' "$*" >&2; }
state_value() { jq -r --arg key "$1" '.[$key]' "$STATE_FILE"; }
release_migration_hash() { printf 'ledger\n'; }
install_release() { mkdir -p "$RELEASES_DIR/$1"; }
assert_historical_migrations_unchanged() { :; }
validate_preserved_config() { :; }; verify_database_ledger() { :; }
require_update_database_running() { :; }
stop_and_verify_owned_services() { printf 'stop-both\n' >>"$ACTION_LOG"; }
wait_for_database() { :; }; apply_migrations() { :; }
switch_release() { printf 'switch %s\n' "$1" >>"$ACTION_LOG"; }
readiness_check() { [[ $FAULT != readiness ]]; }
copy_management_launcher() { printf 'new launcher' >"$INSTALLED_LAUNCHER"; }
write_state() {
  jq -n --arg release "$2" --arg hash "$(file_sha "$APP_UNIT")" \
    '{releaseId:$release,appUnitSha256:$hash,migrationManifestSha256:"ledger"}' >"$STATE_FILE"
}
test_pause() { [[ $FAULT != "$1" ]]; }
cleanup_new_release_temp() { :; }
service_command() {
  if [[ $1 == start && $2 == little-game-hub.service ]]; then
    cmp -s "$APP_UNIT" <(render_application_unit) || return 93
    grep -Fx daemon-reload "$ACTION_LOG" >/dev/null || return 94
  fi
  printf '%s\n' "$*" >>"$ACTION_LOG"
}
start_owned_services() {
  cmp -s "$APP_UNIT" "$ROLLBACK_APP_UNIT_SNAPSHOT" || return 95
  [[ $(state_value appUnitSha256) == "$(file_sha "$APP_UNIT")" ]] || return 96
  printf 'restart-prior-after-unit-restore\n' >>"$ACTION_LOG"
}
if perform_update 0.1.14-2222222222222222; then
  [[ -z $FAULT ]]
else
  [[ -n $FAULT ]] || exit 98
  rollback_update
fi
'''
        return self.shell(code)

    def test_existing_legacy_unit_migrates_before_start_and_state_records_actual_hash(self):
        result = self.update()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.unit.read_text(), self.corrected)
        state = json.loads((self.root/'state.json').read_text())
        self.assertEqual(state['releaseId'], '0.1.14-2222222222222222')
        self.assertEqual(state['appUnitSha256'], hashlib.sha256(self.unit.read_bytes()).hexdigest())
        backup = next((self.root/'backups').glob('update-*'))
        self.assertEqual((backup/'application-unit').read_text(), self.legacy)
        actions = self.actions.read_text().splitlines()
        self.assertLess(actions.index('daemon-reload'), actions.index('start little-game-hub.service'))

    def check_restored(self, fault):
        result = self.update(fault)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.unit.read_text(), self.legacy)
        self.assertEqual(json.loads((self.root/'state.json').read_text()), self.original_state)
        self.assertEqual((self.root/'launcher').read_text(), 'original launcher')
        self.assertEqual((self.root/'config/sentinel').read_text(), 'original config')
        self.assertEqual((self.root/'postgresql/sentinel').read_text(), 'original database')
        self.assertEqual(self.actions.read_text().splitlines()[-1], 'restart-prior-after-unit-restore')
        self.assertEqual(self.actions.read_text().splitlines().count('daemon-reload'), 2)

    def use_previous_netlink_unit(self):
        self.legacy = unit_helpers.render('render_netlink_application_unit')
        self.unit.write_text(self.legacy)

    def test_previous_netlink_unit_updates_before_start(self):
        self.use_previous_netlink_unit()
        result = self.update()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.unit.read_text(), self.corrected)
        self.assertIn('RuntimeDirectoryMode=0700', self.unit.read_text())
        backup = next((self.root/'backups').glob('update-*'))
        self.assertEqual((backup/'application-unit').read_text(), self.legacy)

    def test_previous_netlink_unit_readiness_failure_restores_exact_bytes(self):
        self.use_previous_netlink_unit()
        self.check_restored('readiness')

    def test_previous_netlink_unit_post_state_failure_restores_exact_bytes(self):
        self.use_previous_netlink_unit()
        self.check_restored('after_state')

    def test_readiness_failure_restores_legacy_unit_before_prior_service_restart(self):
        self.check_restored('readiness')

    def test_post_state_failure_restores_matching_original_state_unit_and_launcher(self):
        self.check_restored('after_state')


if __name__ == '__main__':
    unittest.main()
