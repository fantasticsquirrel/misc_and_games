"""Exact historical unit compatibility and narrow network-enumeration permission.
These tests render production shell functions without systemd or host mutations.
"""
import hashlib
from pathlib import Path
import shlex
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[3]
INSTALL = ROOT / 'deploy/lan-server/Install'
LEGACY_SHA256 = 'd84d29d64caef9ec67ab3f01384f7c8fbbab24bef3dbbfc28ee1b2caa4d43e31'
OLD_FAMILIES = 'RestrictAddressFamilies=AF_UNIX AF_INET\n'
NEW_FAMILIES = 'RestrictAddressFamilies=AF_UNIX AF_INET AF_NETLINK\n'
VALUES = {
    'OWNER_MARKER': 'little-game-hub-lan-installer-v1',
    'CURRENT_LINK': '/opt/little-game-hub/current',
    'CONFIG_FILE': '/etc/little-game-hub/server.json',
    'APP_USER': 'little-game-hub',
    'DB_USER': 'little-game-hub-db',
    'SERVICE_GROUP': 'little-game-hub',
    'NODE_BIN': '/opt/little-game-hub/current/node/bin/node',
    'PGDATA': '/var/lib/little-game-hub/postgresql',
    'PG_BIN': '/usr/lib/postgresql/16/bin',
    'DB_PORT': '55432',
    'SOCKET_DIR': '/run/little-game-hub',
}


def function(name):
    source = INSTALL.read_text()
    start = source.index(name + '() {')
    return source[start:source.index('\n}\n', start) + 3]


def render(name):
    definitions = ['render_legacy_application_unit', 'render_netlink_application_unit', 'render_application_unit', 'render_database_unit']
    script = 'set -Eeuo pipefail\n'
    script += ''.join(k + '=' + shlex.quote(v) + '\n' for k, v in VALUES.items())
    script += '\n'.join(function(n) for n in definitions)
    result = subprocess.run(['/bin/bash', '-c', script + '\n' + name],
                            text=True, capture_output=True, timeout=10)
    if result.returncode:
        raise AssertionError(result.stderr)
    if result.stderr:
        raise AssertionError('renderer must not emit warnings: ' + result.stderr)
    return result.stdout


class NetlinkUnitTests(unittest.TestCase):
    def test_historical_unit_bytes_remain_pinned(self):
        # Computed from the shipped test.4 renderer before this change, using
        # canonical production paths. Admission must still recognize those bytes.
        self.assertEqual(hashlib.sha256(render('render_legacy_application_unit').encode()).hexdigest(),
                         LEGACY_SHA256)

    def test_only_netlink_and_private_runtime_directory_are_added_to_application_unit(self):
        legacy = render('render_legacy_application_unit')
        current = render('render_application_unit')
        self.assertEqual(legacy.count(OLD_FAMILIES), 1)
        previous = legacy.replace(OLD_FAMILIES, NEW_FAMILIES)
        self.assertEqual(render('render_netlink_application_unit'), previous)
        expected = previous.replace('UMask=0077\n', 'UMask=0077\nRuntimeDirectory=little-game-hub-app\nRuntimeDirectoryMode=0700\n')
        expected = expected.replace('ProtectSystem=strict\n', 'ProtectSystem=strict\nReadWritePaths=/run/little-game-hub-app\n')
        self.assertEqual(current, expected)
        self.assertEqual([line for line in current.splitlines() if line.startswith('RestrictAddressFamilies=')],
                         [NEW_FAMILIES.rstrip()])
        # No wildcard address family, IPv6 or packet socket permission sneaks in;
        # all unrelated sandbox restrictions remain byte-for-byte identical.
        self.assertNotIn('AF_PACKET', current)
        self.assertNotIn('AF_INET6', current)

    def test_packaged_template_matches_production_renderer(self):
        template = (ROOT / 'deploy/lan-server/little-game-hub.service.in').read_text()
        substitutions = {
            '@@INSTALL_ROOT@@': VALUES['CURRENT_LINK'],
            '@@SERVICE_USER@@': VALUES['APP_USER'],
            '@@SERVICE_GROUP@@': VALUES['SERVICE_GROUP'],
        }
        for key, value in substitutions.items():
            template = template.replace(key, value)
        self.assertEqual(render('render_application_unit'),
                         '# ' + VALUES['OWNER_MARKER'] + '\n' + template)

    def test_database_remains_unix_socket_only(self):
        database = render('render_database_unit')
        self.assertEqual([line for line in database.splitlines() if line.startswith('RestrictAddressFamilies=')],
                         ['RestrictAddressFamilies=AF_UNIX'])
        self.assertIn('-c listen_addresses=', database)


class ApplicationUnitMigrationTests(unittest.TestCase):
    """Real local file transitions; root ownership and systemd calls are seams."""
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='lgh-netlink-unit-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.unit = self.root / 'application.service'
        self.snapshot = self.root / 'original.service'
        self.actions = self.root / 'actions'
        self.legacy = render('render_legacy_application_unit')
        self.corrected = render('render_application_unit')
        self.unit.write_text(self.legacy)

    def shell(self, body):
        values = {**VALUES, 'APP_UNIT': str(self.unit), 'SNAPSHOT': str(self.snapshot),
                  'ACTION_LOG': str(self.actions)}
        script = 'set -Eeuo pipefail\n'
        script += ''.join(k + '=' + shlex.quote(v) + '\n' for k, v in values.items())
        script += r"""
ROLLBACK_APP_UNIT_SHA=''; ROLLBACK_NEW_APP_UNIT_SHA=''; ROLLBACK_APP_UNIT_SNAPSHOT=''
die() { printf '%s\n' "$*" >&2; exit 1; }
file_sha() { sha256sum -- "$1" | cut -d ' ' -f 1; }
# Disposable unprivileged filesystem fixture: production ownership guard is not
# claimed by this test; byte comparisons, snapshot refusal and rename are real.
repair_regular() { [[ -f $1 && ! -L $1 ]] || die 'not a regular fixture input'; }
chown() { return "${CHOWN_RESULT:-0}"; }
chmod() { [[ ${CHMOD_RESULT:-0} == 0 ]] || return "$CHMOD_RESULT"; command chmod "$@"; }
install() { command install -p -m 0644 -- "${@: -2}"; }
service_command() { printf '%s\n' "$*" >>"$ACTION_LOG"; return "${RELOAD_RESULT:-0}"; }
"""
        names = ['render_legacy_application_unit', 'render_netlink_application_unit', 'render_application_unit',
                 'snapshot_application_unit', 'migrate_application_unit', 'restore_application_unit']
        script += '\n'.join(function(name) for name in names)
        return subprocess.run(['/bin/bash', '-c', script + '\n' + body],
                              capture_output=True, text=True, timeout=10)

    def test_migration_changes_only_reviewed_line_and_reloads(self):
        result = self.shell('snapshot_application_unit "$SNAPSHOT"; migrate_application_unit')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.snapshot.read_text(), self.legacy)
        self.assertEqual(self.unit.read_text(), self.corrected)
        self.assertEqual(self.actions.read_text(), 'daemon-reload\n')
        self.assertEqual(self.unit.stat().st_mode & 0o777, 0o644)
        self.assertEqual(self.snapshot.stat().st_mode & 0o777, 0o400)

    def test_previous_netlink_template_migrates_and_restores_exact_bytes(self):
        previous = render('render_netlink_application_unit')
        self.unit.write_text(previous)
        result = self.shell('snapshot_application_unit "$SNAPSHOT"; migrate_application_unit')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.snapshot.read_text(), previous)
        self.assertEqual(self.unit.read_text(), self.corrected)
        self.unit.write_text(previous)
        result = self.shell('snapshot_application_unit "$SNAPSHOT.second"; migrate_application_unit; restore_application_unit')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.unit.read_text(), previous)

    def test_current_template_is_noop(self):
        self.unit.write_text(self.corrected)
        result = self.shell('snapshot_application_unit "$SNAPSHOT"; migrate_application_unit')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.unit.read_text(), self.corrected)
        self.assertFalse(self.actions.exists())

    def test_unknown_template_is_never_adopted(self):
        self.unit.write_text(self.legacy + '# unrecognized change\n')
        result = self.shell('snapshot_application_unit "$SNAPSHOT"; migrate_application_unit')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('not an exact supported template', result.stderr)
        self.assertEqual(self.unit.read_text(), self.snapshot.read_text())
        self.assertFalse(self.actions.exists())

    def test_post_snapshot_drift_is_not_overwritten(self):
        result = self.shell('snapshot_application_unit "$SNAPSHOT"; printf "# drift\n" >>"$APP_UNIT"; migrate_application_unit')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('changed after snapshot', result.stderr)
        self.assertTrue(self.unit.read_text().endswith('# drift\n'))
        self.assertFalse(self.actions.exists())

    def test_snapshot_collision_preserves_existing_file(self):
        self.snapshot.write_text('unrelated sentinel')
        result = self.shell('snapshot_application_unit "$SNAPSHOT"')
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.snapshot.read_text(), 'unrelated sentinel')
        self.assertEqual(self.unit.read_text(), self.legacy)

    def test_successful_restore_reinstates_original_bytes_and_mode(self):
        result = self.shell('snapshot_application_unit "$SNAPSHOT"; migrate_application_unit; restore_application_unit')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.unit.read_text(), self.legacy)
        self.assertEqual(self.unit.stat().st_mode & 0o777, 0o644)
        self.assertEqual(self.actions.read_text(), 'daemon-reload\ndaemon-reload\n')

    def test_restore_refuses_unrecognized_current_bytes(self):
        result = self.shell('snapshot_application_unit "$SNAPSHOT"; migrate_application_unit; printf "# drift\n" >>"$APP_UNIT"; restore_application_unit')
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.unit.read_text(), self.corrected + '# drift\n')
        self.assertEqual(self.actions.read_text(), 'daemon-reload\n')

    def test_restore_refuses_mutated_snapshot(self):
        result = self.shell('snapshot_application_unit "$SNAPSHOT"; migrate_application_unit; chmod 600 "$SNAPSHOT"; printf "# drift\n" >>"$SNAPSHOT"; restore_application_unit')
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.unit.read_text(), self.corrected)
        self.assertEqual(self.actions.read_text(), 'daemon-reload\n')

    def test_failed_reload_propagates_and_can_restore(self):
        result = self.shell('snapshot_application_unit "$SNAPSHOT"; RELOAD_RESULT=7; migrate_application_unit')
        self.assertEqual(result.returncode, 7)
        self.assertEqual(self.unit.read_text(), self.corrected)
        # A single process fixture retains the recorded new hash for rollback.
        self.unit.write_text(self.legacy)
        result = self.shell('snapshot_application_unit "$SNAPSHOT.new"; RELOAD_RESULT=7; migrate_application_unit || status=$?; [[ $status == 7 ]]; RELOAD_RESULT=0; restore_application_unit')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.unit.read_text(), self.legacy)

    def test_snapshot_chown_failure_is_not_masked_in_conditional_caller(self):
        result = self.shell('CHOWN_RESULT=8; snapshot_application_unit "$SNAPSHOT" || status=$?; [[ ${status:-0} == 8 ]]')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.unit.read_text(), self.legacy)
        self.assertFalse(self.actions.exists())

    def test_migration_chown_failure_does_not_publish_in_conditional_caller(self):
        result = self.shell('snapshot_application_unit "$SNAPSHOT"; CHOWN_RESULT=8; migrate_application_unit || status=$?; [[ ${status:-0} == 8 ]]')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.unit.read_text(), self.legacy)
        self.assertFalse(self.actions.exists())

    def test_snapshot_chmod_failure_is_not_masked_in_conditional_caller(self):
        result = self.shell('CHMOD_RESULT=8; snapshot_application_unit "$SNAPSHOT" || status=$?; [[ ${status:-0} == 8 ]]')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.unit.read_text(), self.legacy)
        self.assertFalse(self.actions.exists())

    def test_migration_chmod_failure_does_not_publish_in_conditional_caller(self):
        result = self.shell('snapshot_application_unit "$SNAPSHOT"; CHMOD_RESULT=8; migrate_application_unit || status=$?; [[ ${status:-0} == 8 ]]')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.unit.read_text(), self.legacy)
        self.assertFalse(self.actions.exists())

    def test_snapshot_hash_failure_is_not_masked_in_conditional_caller(self):
        result = self.shell('file_sha() { return 8; }; snapshot_application_unit "$SNAPSHOT" || status=$?; [[ ${status:-0} == 8 ]]')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.unit.read_text(), self.legacy)
        self.assertFalse(self.actions.exists())

    def test_migration_staging_hash_failure_does_not_publish(self):
        result = self.shell("""snapshot_application_unit "$SNAPSHOT"
file_sha() { [[ $1 != *.new-* ]] || return 8; sha256sum -- "$1" | cut -d ' ' -f 1; }
migrate_application_unit || status=$?; [[ ${status:-0} == 8 ]]""")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.unit.read_text(), self.legacy)
        self.assertFalse(self.actions.exists())

    def test_migration_render_failure_does_not_publish(self):
        result = self.shell('snapshot_application_unit "$SNAPSHOT"; render_application_unit() { return 8; }; migrate_application_unit || status=$?; [[ ${status:-0} == 8 ]]')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.unit.read_text(), self.legacy)
        self.assertFalse(self.actions.exists())

    def test_snapshot_copy_failure_propagates_without_changing_unit(self):
        result = self.shell('cp() { return 8; }; snapshot_application_unit "$SNAPSHOT" || status=$?; [[ ${status:-0} == 8 ]]')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.unit.read_text(), self.legacy)
        self.assertFalse(self.snapshot.exists())
        self.assertFalse(self.actions.exists())

    def test_failed_restore_reload_propagates(self):
        result = self.shell('snapshot_application_unit "$SNAPSHOT"; migrate_application_unit; RELOAD_RESULT=9; restore_application_unit')
        self.assertEqual(result.returncode, 9)
        self.assertEqual(self.unit.read_text(), self.legacy)


if __name__ == '__main__':
    unittest.main()
