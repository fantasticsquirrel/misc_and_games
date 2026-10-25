"""Regression for the disposable service adapter, not real systemd behavior."""
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[3]


class LifecycleAdapterTests(unittest.TestCase):
    def test_inactive_show_succeeds_even_inside_failed_operation_exit_trap(self):
        source = (ROOT / 'deploy/lan-server/Install').read_text()
        function = 'service_command() {' + source.split('service_command() {', 1)[1].split('\n}\n', 1)[0] + '\n}\n'
        with tempfile.TemporaryDirectory(prefix='lgh-service-adapter-') as temporary:
            script = function + '''
TEST_MODE=1
FAKE_SERVICE_DIR=$1
on_exit() {
  local active_state
  active_state=$(service_command show --property=ActiveState --value little-game-hub.service)
  local code=$?
  printf 'state=%s;query_rc=%s\n' "$active_state" "$code"
}
trap on_exit EXIT
exit 1
'''
            result = subprocess.run(['/bin/bash', '-c', script, 'service-adapter-test', temporary], capture_output=True, text=True)
            self.assertEqual(result.returncode, 1, 'keep the original operation failure')
            self.assertEqual(result.stdout.strip(), 'state=inactive;query_rc=0', 'a successful state query must not inherit the failed EXIT status')
            self.assertEqual(result.stderr, '')


if __name__ == '__main__':
    unittest.main()
