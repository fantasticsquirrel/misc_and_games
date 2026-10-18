"""Unprivileged fake-boundary tests, not a deployed Ubuntu desktop proof."""
import importlib.util
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch, Mock

PANEL = Path(__file__).resolve().parents[1] / 'desktop' / 'host.py'
spec = importlib.util.spec_from_file_location('lgh_host', PANEL)
host = importlib.util.module_from_spec(spec)
spec.loader.exec_module(host)


class DesktopTests(unittest.TestCase):
    def test_support_matrix_is_explicit(self):
        self.assertIn('24.04', host.platform_message({'ID': 'ubuntu', 'VERSION_ID': '24.04'}, 'x86_64', True))
        for metadata, machine, systemd in [
            ({'ID': 'debian', 'VERSION_ID': '12'}, 'x86_64', True),
            ({'ID': 'ubuntu', 'VERSION_ID': '22.04'}, 'x86_64', True),
            ({'ID': 'ubuntu', 'VERSION_ID': '26.04'}, 'x86_64', True),
            ({'ID': 'ubuntu', 'VERSION_ID': '24.04'}, 'aarch64', True),
            ({'ID': 'ubuntu', 'VERSION_ID': '24.04'}, 'x86_64', False),
        ]:
            with self.assertRaises(host.HostError):
                host.platform_message(metadata, machine, systemd)

    def test_os_release_is_data_not_shell(self):
        with tempfile.TemporaryDirectory() as td:
            p = Path(td) / 'os-release'
            p.write_text('ID=ubuntu\nVERSION_ID="24.04"\nPRETTY_NAME="$(touch bad)"\n')
            self.assertEqual(host.read_os_release(p)['PRETTY_NAME'], '$(touch bad)')
            self.assertFalse((Path(td) / 'bad').exists())

    def test_bundle_paths_with_shell_metacharacters_are_single_arguments(self):
        with tempfile.TemporaryDirectory(prefix='lgh path " $ ; ') as td:
            bundle = Path(td)
            (bundle / 'Install').write_text('fixture')
            args = host.privileged_argv('install', bundle=bundle, provision=True)
            self.assertEqual(args, ['/usr/bin/sudo', '--', str(bundle / 'Install'), 'install', '--provision-prerequisites'])
            self.assertNotIn('--yes', args)
            self.assertFalse(any('ACKNOWLEDGE' in arg for arg in args))

    def test_linked_or_writable_installer_is_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            (root / 'other').write_text('fixture')
            (root / 'Install').symlink_to('other')
            with self.assertRaises(host.HostError):
                host.privileged_argv('install', bundle=root)
            (root / 'Install').unlink()
            (root / 'Install').write_text('fixture')
            (root / 'Install').chmod(0o666)
            with self.assertRaises(host.HostError):
                host.privileged_argv('install', bundle=root)

    def test_pairing_name_never_becomes_a_shell_fragment(self):
        name = 'Alex; $(touch /tmp/unwanted) "phone"'
        with patch.object(host, 'checked_manager', return_value=host.MANAGER):
            args = host.privileged_argv('pair', display_name=name)
            self.assertEqual(args[-1], name)
            for invalid in ('', 'x' * 65, 'Alex\nOther'):
                with self.assertRaises(host.HostError):
                    host.privileged_argv('pair', display_name=invalid)

    def test_no_arbitrary_privileged_command(self):
        for command in ('uninstall', 'purge', 'sh', 'panel', 'start --force'):
            with self.assertRaises(host.HostError):
                host.privileged_argv(command)

    def test_admin_boundary_has_no_shell_and_sanitizes_environment(self):
        with patch.object(host, 'checked_manager', return_value=host.MANAGER), \
             patch.dict(os.environ, {'LGH_INSTALLER_TEST_MODE': 'bad', 'NODE_OPTIONS': 'bad', 'PYTHONPATH': 'bad', 'PATH': '/tmp/bad'}), \
             patch.object(host.subprocess, 'run', return_value=Mock(returncode=0)) as run:
            self.assertTrue(host.run_admin('start'))
            kwargs = run.call_args.kwargs
            self.assertNotIn('shell', kwargs)
            for key in ('LGH_INSTALLER_TEST_MODE', 'NODE_OPTIONS', 'PYTHONPATH'):
                self.assertNotIn(key, kwargs['env'])
            self.assertEqual(kwargs['env']['PATH'], host.SAFE_PATH)

    def test_failure_and_interrupt_are_not_reported_as_success(self):
        with patch.object(host, 'checked_manager', return_value=host.MANAGER), \
             patch.object(host.subprocess, 'run', return_value=Mock(returncode=1)):
            self.assertFalse(host.run_admin('start'))
        with patch.object(host, 'checked_manager', return_value=host.MANAGER), \
             patch.object(host.subprocess, 'run', side_effect=KeyboardInterrupt):
            self.assertFalse(host.run_admin('start'))

    def test_setup_cancellation_does_not_call_sudo(self):
        with patch.object(host, 'confirm', return_value=False), patch.object(host, 'run_admin') as run:
            self.assertFalse(host.first_setup(Path('/tmp/fake-bundle')))
            run.assert_not_called()

    def test_failed_setup_does_not_create_shortcut_or_retry(self):
        with patch.object(host, 'confirm', side_effect=[True, False]), \
             patch.object(host, 'run_admin', return_value=False) as run, \
             patch.object(host, 'add_shortcut') as shortcut:
            self.assertFalse(host.first_setup(Path('/tmp/fake-bundle')))
            run.assert_called_once_with('install', bundle=Path('/tmp/fake-bundle'), provision=False)
            shortcut.assert_not_called()

    def test_successful_setup_offers_installed_shortcut(self):
        with patch.object(host, 'confirm', side_effect=[True, True, True]), \
             patch.object(host, 'run_admin', return_value=True) as run, \
             patch.object(host, 'add_shortcut') as shortcut:
            self.assertTrue(host.first_setup(Path('/tmp/fake-bundle')))
            run.assert_called_once_with('install', bundle=Path('/tmp/fake-bundle'), provision=True)
            shortcut.assert_called_once()

    def test_start_is_direct_and_stop_restart_require_confirmation(self):
        with patch.object(host, 'run_admin') as run, patch.object(host, 'confirm', return_value=False):
            host.perform('start')
            run.assert_called_once_with('start')
            run.reset_mock()
            host.perform('stop')
            host.perform('restart')
            run.assert_not_called()
        with patch.object(host, 'run_admin') as run, patch.object(host, 'confirm', return_value=True):
            host.perform('restart')
            run.assert_called_once_with('restart')

    def test_pair_and_close_cancel_without_side_effects(self):
        with patch('builtins.input', return_value=''), patch.object(host, 'run_admin') as run:
            host.perform('pair')
            run.assert_not_called()
        with patch('builtins.input', return_value='0'), patch.object(host, 'run_admin') as run:
            host.menu()
            run.assert_not_called()

    def test_shortcut_is_installed_path_and_idempotent(self):
        template = (PANEL.parent / host.SHORTCUT_NAME).read_text()
        with tempfile.TemporaryDirectory(prefix='lgh home $ " ') as td:
            home = Path(td)
            target = host.write_shortcut(template, home)
            self.assertEqual(target, home / '.local/share/applications' / host.SHORTCUT_NAME)
            self.assertEqual(target.read_text(), template)
            self.assertEqual(host.write_shortcut(template, home), target)
            self.assertIn('Exec=/usr/bin/python3 -I /opt/little-game-hub/current/desktop/host.py --action start', template)
            self.assertNotIn(td, template)
            self.assertNotIn('--bundle', template)
            self.assertFalse(target.stat().st_mode & 0o022)

    def test_shortcut_never_overwrites_user_file_symlink_or_writable_directory(self):
        for kind in ('file', 'symlink', 'directory'):
            with tempfile.TemporaryDirectory() as td:
                home = Path(td)
                directory = home / '.local/share/applications'
                directory.mkdir(parents=True)
                target = directory / host.SHORTCUT_NAME
                if kind == 'file':
                    target.write_text('unrelated existing user file')
                elif kind == 'symlink':
                    target.symlink_to(home / 'missing')
                else:
                    directory.chmod(0o777)
                with self.assertRaises(host.HostError):
                    host.write_shortcut('fixture', home)
                if kind == 'file':
                    self.assertEqual(target.read_text(), 'unrelated existing user file')
                elif kind == 'symlink':
                    self.assertTrue(target.is_symlink())

    def test_root_or_nonterminal_panel_is_refused_without_admin_operation(self):
        with patch.object(host.os, 'geteuid', return_value=0), \
             patch.object(host.sys.stdin, 'isatty', return_value=False), \
             patch.object(host, 'run_admin') as run:
            self.assertEqual(host.main([]), 1)
            run.assert_not_called()
        with patch.object(host.os, 'geteuid', return_value=1000), \
             patch.object(host.sys.stdin, 'isatty', return_value=False), \
             patch.object(host, 'run_admin') as run:
            self.assertEqual(host.main([]), 1)
            run.assert_not_called()

    def test_old_installation_has_explicit_update_guidance_and_no_automatic_reinstall(self):
        with tempfile.TemporaryDirectory() as td:
            manager = Path(td) / 'manager'
            manager.write_text('old fixture')
            with patch.object(host, 'MANAGER', manager), \
                 patch.object(host, 'INSTALLED_PANEL', Path(td) / 'missing-panel'), \
                 patch.object(host, 'checked_manager', return_value=manager), \
                 patch.object(host.os, 'geteuid', return_value=1000), \
                 patch.object(host.sys.stdin, 'isatty', return_value=True), \
                 patch.object(host.sys.stdout, 'isatty', return_value=True), \
                 patch.object(host, 'platform_message', return_value='fixture platform'), \
                 patch.object(host, 'read_os_release', return_value={}), \
                 patch.object(Path, 'is_file', lambda p: str(p) == '/usr/bin/sudo'), \
                 patch('builtins.input', return_value=''), \
                 patch.object(host, 'run_admin') as run, \
                 patch.object(host.sys, 'stderr') as stderr:
                self.assertEqual(host.main(['--bundle', td]), 1)
                run.assert_not_called()
                self.assertIn('sudo ./Install update', ''.join(str(call) for call in stderr.write.call_args_list))

    def test_repeated_start_selection_does_not_deploy_or_pair(self):
        with patch('builtins.input', side_effect=['1', '1', '0']), patch.object(host, 'run_admin') as run:
            host.menu()
            self.assertEqual([call.args for call in run.call_args_list], [('start',), ('start',)])

    def test_dismiss_error_screen_with_eof_or_interrupt_without_traceback(self):
        for interruption in (EOFError, KeyboardInterrupt):
            with patch.object(host.os, 'geteuid', return_value=0), \
                 patch.object(host.sys.stdin, 'isatty', return_value=True), \
                 patch('builtins.input', side_effect=interruption):
                self.assertEqual(host.main([]), 1)


if __name__ == '__main__':
    unittest.main()
