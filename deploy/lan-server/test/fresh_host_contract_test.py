"""Production-mode fresh-host account guards (no fake-host bypass or writes)."""
import importlib.util
import json
import os
from pathlib import Path
import shlex
import subprocess
import sys
import tempfile
import unittest
import uuid

REPO = Path(__file__).resolve().parents[3]
SOURCE = REPO / 'deploy/lan-server/Install'
GUI_PATH = REPO / 'deploy/lan-server/desktop/gui.py'
spec = importlib.util.spec_from_file_location('lgh_fresh_contract_gui', GUI_PATH)
assert spec is not None and spec.loader is not None
gui = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = gui
spec.loader.exec_module(gui)


def production_guard():
    source = SOURCE.read_text()
    start = source.index('assert_no_fresh_collisions() {')
    return source[start:source.index('\n}\n', start) + 3]


class FreshHostAccountContractTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='lgh-fresh-account-contract-')
        self.addCleanup(self.temp.cleanup)
        self.directory = Path(self.temp.name)
        self.name = 'lgh-absent-' + uuid.uuid4().hex[:12]
        self.paths = {key: self.directory / str(i) for i, key in enumerate((
            'APP_ROOT', 'CONFIG_DIR', 'DATA_ROOT', 'SOCKET_DIR', 'BACKUP_ROOT',
            'APP_UNIT', 'DB_UNIT', 'SYSUSERS_FILE', 'INSTALLED_LAUNCHER'))}

    def run_guard(self, lookup=None):
        script = 'set -Eeuo pipefail\nTEST_MODE=0\n'
        script += 'die() { printf "Little Game Hub installer refused: %s\\n" "$*" >&2; exit 1; }\n'
        for key, value in self.paths.items():
            script += key + '=' + shlex.quote(str(value)) + '\n'
        script += 'APP_USER=' + shlex.quote(self.name) + '\n'
        script += 'DB_USER=' + shlex.quote(self.name + '-db') + '\n'
        script += 'SERVICE_GROUP=' + shlex.quote(self.name) + '\n'
        if lookup is not None:
            database, name, code = lookup
            script += 'getent() { if [[ $1 == ' + shlex.quote(database) + ' && $2 == ' + shlex.quote(name) + ' ]]; then return ' + str(code) + '; fi; return 2; }\n'
        script += production_guard() + '\nassert_no_fresh_collisions\nprintf "fresh host accepted\\n"\n'
        before = sorted(str(p.relative_to(self.directory)) for p in self.directory.rglob('*'))
        result = subprocess.run(['/bin/bash', '-c', script], capture_output=True, text=True, timeout=10)
        self.assertEqual(sorted(str(p.relative_to(self.directory)) for p in self.directory.rglob('*')), before,
                         'the fresh-account guard must remain read-only')
        return result

    def test_real_absent_accounts_are_valid_on_fresh_host(self):
        for database, name in [('passwd', self.name), ('passwd', self.name + '-db'), ('group', self.name)]:
            lookup = subprocess.run(['getent', database, name], capture_output=True, text=True, timeout=10)
            self.assertEqual(lookup.returncode, 2, 'fixture names must actually be absent in real NSS')
        result = self.run_guard()
        self.assertEqual(result.returncode, 0,
                         f'absent service accounts are expected on a fresh host, not a silent error: {result!r}')
        self.assertEqual(result.stdout, 'fresh host accepted\n')
        self.assertEqual(result.stderr, '')

    def test_existing_user_or_group_is_still_refused(self):
        for database, name in [('passwd', self.name), ('passwd', self.name + '-db'), ('group', self.name)]:
            with self.subTest(database=database, name=name):
                result = self.run_guard((database, name, 0))
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(result.stdout, '')
                self.assertIn('already exists', result.stderr)

    def test_lookup_errors_are_refused_with_diagnostics(self):
        for database, name in [('passwd', self.name), ('passwd', self.name + '-db'), ('group', self.name)]:
            with self.subTest(database=database, name=name):
                result = self.run_guard((database, name, 3))
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(result.stdout, '')
                self.assertIn('account lookup failed', result.stderr)

    def test_existing_target_path_is_still_refused(self):
        self.paths['APP_ROOT'].mkdir()
        result = self.run_guard()
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, '')
        self.assertIn('fresh install target already exists', result.stderr)

    def test_backend_failure_does_not_leave_blank_or_stale_details(self):
        class Backend:
            def run(self, operation, payload):
                raise OSError('Could not launch pkexec: pair_SYNTHETIC_OLD_SECRET')
        controller = gui.Controller(Backend(), lambda fn: fn(), lambda: None, launch=lambda fn: fn())
        controller.details = 'Previous operation output must not remain'
        self.assertTrue(controller.request('preview'))
        self.assertIn('Could not launch pkexec', controller.details)
        self.assertNotIn('Previous operation', controller.details)
        self.assertNotIn('pair_SYNTHETIC_OLD_SECRET', controller.details)
        self.assertEqual(controller.status['state'], 'unknown')

    def test_empty_preview_failure_cannot_leave_troubleshooting_blank(self):
        class Backend:
            def run(self, operation, payload):
                return dict(ok=False, operation=operation, output='', error='deployment preview failed (exit 2)')
        controller = gui.Controller(Backend(), lambda fn: fn(), lambda: None, launch=lambda fn: fn())
        self.assertTrue(controller.request('preview'))
        self.assertEqual(controller.status['state'], 'unknown')
        self.assertIsNone(controller.preview)
        self.assertFalse(controller.installed)
        self.assertIn('deployment preview failed (exit 2)', controller.details)
        self.assertIn('no diagnostic output', controller.details.lower())


if __name__ == '__main__':
    unittest.main()
