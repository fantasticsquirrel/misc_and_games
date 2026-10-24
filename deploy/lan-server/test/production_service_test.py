"""Production service wrapper contracts; no commands reach real systemd."""
from pathlib import Path
import shlex
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[3]


def function(name):
    source = (ROOT / 'deploy/lan-server/Install').read_text()
    start = source.index(name + '() {')
    return source[start:source.index('\n}\n', start) + 3]


class ProductionServiceTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix='lgh-production-services-')
        self.addCleanup(self.temporary.cleanup)
        self.directory = Path(self.temporary.name)
        self.systemctl = self.directory / 'systemctl'
        self.systemctl.write_text('''#!/bin/sh
printf '%s\\n' "$*" >>"$SERVICE_ACTION_LOG"
if [ "$1" = show ]; then printf 'inactive\\n'; fi
exit "${SERVICE_RESULT:-0}"
''')
        self.systemctl.chmod(0o755)
        self.actions = self.directory / 'actions.log'
        self.environment = {
            'PATH': str(self.directory) + ':/usr/bin:/bin', 'HOME': '/nonexistent',
            'SERVICE_ACTION_LOG': str(self.actions), 'SERVICE_RESULT': '0',
        }

    def run_script(self, script, status=0):
        environment = {**self.environment, 'SERVICE_RESULT': str(status)}
        return subprocess.run(['/bin/bash', '-c', function('service_command') + '\nTEST_MODE=0\n' + script],
                              env=environment, capture_output=True, text=True, timeout=10)

    def test_real_child_status_is_preserved_inside_failed_exit_trap(self):
        for action in ['stop', 'show']:
            for status in [0, 5, 124, 137]:
                with self.subTest(action=action, status=status):
                    result = self.run_script('''
on_exit() {
  service_command ''' + action + ''' little-game-hub.service
  local child_status=$?
  printf 'child_status=%s\\n' "$child_status"
}
trap on_exit EXIT
exit 37
''', status)
                    self.assertEqual(result.returncode, 37, 'preserve the original failed operation')
                    self.assertIn(f'child_status={status}\n', result.stdout,
                                  'return the service/timeout status, not the inherited EXIT status')
                    self.assertEqual(result.stderr, '')

    def test_real_child_status_is_preserved_outside_exit_trap(self):
        for status in [0, 5, 124, 137]:
            with self.subTest(status=status):
                result = self.run_script('''
service_command stop little-game-hub.service
status=$?
printf 'child_status=%s\\n' "$status"
''', status)
                self.assertEqual(result.returncode, 0)
                self.assertEqual(result.stdout, f'child_status={status}\n')
                self.assertEqual(result.stderr, '')

    def test_failed_transaction_cleanup_reaches_both_services(self):
        app_unit = self.directory / 'app.service'
        db_unit = self.directory / 'db.service'
        app_unit.touch()
        db_unit.touch()
        result = self.run_script(function('service_is_inactive') + '\n' + function('stop_and_verify_owned_services') + '''
APP_UNIT=''' + shlex.quote(str(app_unit)) + '''
DB_UNIT=''' + shlex.quote(str(db_unit)) + '''
on_exit() {
  stop_and_verify_owned_services
  local status=$?
  printf 'cleanup_status=%s\\n' "$status"
}
trap on_exit EXIT
exit 37
''')
        self.assertEqual(result.returncode, 37)
        self.assertEqual(result.stdout, 'cleanup_status=0\n')
        self.assertEqual(result.stderr, '')
        self.assertEqual(self.actions.read_text().splitlines(), [
            'stop little-game-hub.service',
            'show --property=ActiveState --value little-game-hub.service',
            'stop little-game-hub-db.service',
            'show --property=ActiveState --value little-game-hub-db.service',
        ])


if __name__ == '__main__':
    unittest.main()
