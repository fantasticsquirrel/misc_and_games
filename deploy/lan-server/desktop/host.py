#!/usr/bin/python3
"""Unprivileged Ubuntu desktop host panel. Privileged work stays in Install.

No shell interpolation, credential storage, sudoers changes, or privileged GUI.
The installed app entry starts the host, shows verified details, then offers controls.
"""
from __future__ import annotations

import argparse
import os
from pathlib import Path
import platform
import re
import stat
import subprocess
import sys
import tempfile

MANAGER = Path('/usr/local/sbin/little-game-hub')
INSTALLED_PANEL = Path('/opt/little-game-hub/current/desktop/host.py')
SHORTCUT_NAME = 'little-game-hub-host.desktop'
ACTIONS = ('start', 'stop', 'restart', 'status', 'pair', 'doctor', 'logs', 'panel')
SAFE_PATH = '/usr/sbin:/usr/bin:/sbin:/bin'


class HostError(Exception):
    pass


def read_os_release(path: Path = Path('/etc/os-release')) -> dict[str, str]:
    # Parse data only. Never source or evaluate OS metadata as shell code.
    result = {}
    for line in path.read_text(encoding='utf-8').splitlines():
        match = re.fullmatch(r'([A-Z_]+)=(.*)', line)
        if match:
            value = match[2]
            if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
                value = value[1:-1]
            result[match[1]] = value
    return result


def platform_message(metadata: dict[str, str], machine: str, systemd: bool) -> str:
    if metadata.get('ID') != 'ubuntu':
        raise HostError('This desktop launcher supports Ubuntu, not this distribution. See the LAN installer README.')
    version = metadata.get('VERSION_ID', 'unknown')
    # Keep desktop onboarding as narrow as the reviewed provisioning target.
    if version != '24.04':
        raise HostError(f'Ubuntu {version} is not a supported desktop-launcher target yet. This prerelease targets Ubuntu 24.04 LTS. Do not change OS versions or reinstall data automatically; see the LAN installer README for manually prepared hosts.')
    if machine != 'x86_64':
        raise HostError(f'Architecture {machine} is unsupported. This bundle contains the amd64/x86_64 Node runtime.')
    if not systemd:
        raise HostError('A real Ubuntu systemd host is required. A container or non-systemd environment cannot host this bundle.')
    return 'Ubuntu 24.04 LTS · amd64 · systemd'


def checked_regular(path: Path, *, root_owned: bool = False) -> None:
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise HostError(f'Expected one regular, non-linked file: {path}')
    if info.st_mode & 0o022:
        raise HostError(f'Refusing a group/world-writable file: {path}')
    if root_owned and info.st_uid != 0:
        raise HostError(f'Expected a root-owned installed file: {path}')


def checked_manager(path: Path = MANAGER) -> Path:
    # Reject a writable/linked management path before asking for sudo.
    checked_regular(path, root_owned=True)
    for parent in path.parents:
        info = parent.lstat()
        if not stat.S_ISDIR(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o022:
            raise HostError(f'Unsafe installed management path: {parent}')
    return path


def privileged_argv(command: str, *, bundle: Path | None = None,
                    display_name: str | None = None, provision: bool = False) -> list[str]:
    if command in ('install', 'update'):
        if bundle is None:
            raise HostError('First setup needs the complete, checksum-verified extracted bundle.')
        target = bundle / 'Install'
        checked_regular(target)
        args = [str(target), command]
        if provision:
            args.append('--provision-prerequisites')
        # Never add --yes or the noninteractive provisioning acknowledgement.
    else:
        if command not in ACTIONS or command == 'panel':
            raise HostError('Unknown host operation.')
        args = [str(checked_manager()), command]
        if command == 'pair':
            if not display_name or len(display_name) > 64 or any(ord(c) < 32 or ord(c) == 127 for c in display_name):
                raise HostError('Use a nonempty phone/player name of at most 64 characters without control characters.')
            args.append(display_name)
    return ['/usr/bin/sudo', '--', *args]


def run_admin(command: str, **kwargs) -> bool:
    args = privileged_argv(command, **kwargs)
    print('\nUbuntu may ask for your administrator password. It stays in the terminal; this panel does not read or save it.', flush=True)
    # Do not pass developer test knobs, Node hooks, or user PATH to a privileged
    # operation. sudo also applies the system administrator's normal policy.
    allowed = ('HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'TERM', 'DISPLAY', 'XAUTHORITY')
    env = {key: os.environ[key] for key in allowed if key in os.environ}
    env['PATH'] = SAFE_PATH
    try:
        result = subprocess.run(args, env=env, check=False)
    except KeyboardInterrupt:
        print('\nInterrupted. The installer may still be cleaning up. Run Diagnostics before retrying; do not delete or reinstall saved state.')
        return False
    if result.returncode:
        print(f'\nThe operation did not complete successfully (exit {result.returncode}). Read the message above; Diagnostics and recent logs are available below.')
        return False
    return True


def confirm(prompt: str, *, default: bool = False) -> bool:
    suffix = ' [Y/n] ' if default else ' [y/N] '
    answer = input(prompt + suffix).strip().lower()
    return (default and answer == '') or answer in ('y', 'yes')


def write_shortcut(template: str, home: Path | None = None) -> Path:
    home = Path.home() if home is None else home
    if not home.is_absolute():
        raise HostError('Your home directory must be an absolute path.')
    # Deliberately use the standard per-user location; no privileged writes,
    # no downloaded executable path, and no shell quoting inside Exec.
    directory = home / '.local' / 'share' / 'applications'
    current = home
    for component in ('', '.local', 'share', 'applications'):
        if component:
            current = current / component
        if not current.exists() and not current.is_symlink():
            current.mkdir(mode=0o700)
        info = current.lstat()
        if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o022:
            raise HostError(f'Launcher directory must be owned by you, real, and not group/world writable: {current}')
    target = directory / SHORTCUT_NAME
    if target.exists() or target.is_symlink():
        checked_regular(target)
        if target.stat().st_uid != os.getuid() or target.read_text(encoding='utf-8') != template:
            raise HostError(f'An existing, different launcher was left untouched: {target}')
        return target
    fd, temporary = tempfile.mkstemp(prefix='.little-game-hub-host-', dir=directory)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as out:
            out.write(template)
            out.flush()
            os.fsync(out.fileno())
        os.chmod(temporary, 0o644)
        # Link gives no-overwrite publication. A concurrent install cannot replace
        # an existing user file; remove the temporary link immediately afterwards.
        os.link(temporary, target, follow_symlinks=False)
    finally:
        os.unlink(temporary)
    return target


def add_shortcut() -> None:
    checked_manager()
    # Installer owns current as a relative symlink; validate the selected file is
    # root-owned and came from the installed runtime, never the downloaded panel.
    checked_regular(INSTALLED_PANEL, root_owned=True)
    template_path = INSTALLED_PANEL.parent / SHORTCUT_NAME
    checked_regular(template_path, root_owned=True)
    template = template_path.read_text(encoding='utf-8')
    target = write_shortcut(template)
    print(f'\nApp launcher added: {target}')
    print('Open Activities / Show Apps, search “Little Game Hub Host”, and optionally pin it to your dock. Its normal launch starts the server and shows connection details. The extracted download can now be removed.')
    print('Ubuntu may require “Allow Launching” for a launcher you copy to the Desktop. This panel never changes that trust setting for you.')


def first_setup(bundle: Path | None) -> bool:
    if bundle is None:
        raise HostError('No installed server was found. Open Host from the full verified bundle for first setup. If you uninstalled it, preserve existing data and follow the recovery runbook.')
    print('\nFirst setup creates a private LAN server, dedicated service accounts, persistent PostgreSQL data, and TLS/pairing identity. The installer enables its two services at boot. It requires a trusted private physical LAN and administrator approval. Keep the matching protocol-3 phone app.')
    print('The installer checks existing state and refuses destructive reinstallation. No firewall/router changes are made. Physical-phone and real-Ubuntu validation remain prerelease gates.')
    if not confirm('Continue to the guided installer?'):
        print('Setup cancelled. No installer operation was started.')
        return False
    provision = confirm('Allow the installer to OFFER missing official Ubuntu 24.04 prerequisite packages? You will still review its separate package-change prompt')
    if not run_admin('install', bundle=bundle, provision=provision):
        return False
    if confirm('Add the Little Game Hub Host application shortcut for your account?', default=True):
        add_shortcut()
    return True


def perform(action: str) -> None:
    if action == 'panel':
        return
    if action == 'stop':
        if not confirm('Stop the server for everyone on this LAN? Saved games and identity stay intact; services start again at reboot'):
            return
    if action == 'restart':
        if not confirm('Restart the server? Connected phones will briefly disconnect; saved data and identity stay intact'):
            return
    if action == 'pair':
        name = input('Phone/player name (blank cancels): ').strip()
        if not name:
            return
        print('A five-minute, single-use pairing code will be displayed locally. Share it only with the person you are pairing; do not paste it in public logs.')
        run_admin(action, display_name=name)
    else:
        if action == 'status':
            print('Status shows the recorded address. Start and Diagnostics also recheck the physical LAN.')
        run_admin(action)


def menu() -> None:
    choices = {'1': 'start', '2': 'stop', '3': 'restart', '4': 'pair', '5': 'status', '6': 'doctor', '7': 'logs'}
    while True:
        print('\nLittle Game Hub Host\n  1  Start / show verified connection details\n  2  Stop server\n  3  Restart server\n  4  Pair a phone\n  5  Status\n  6  Diagnostics\n  7  Recent service logs\n  8  Add application shortcut\n  0  Close panel (server keeps its current state)')
        selection = input('Choose: ').strip()
        if selection in ('0', 'q', 'quit'):
            return
        try:
            if selection == '8':
                if confirm('Add the application shortcut for your account?', default=True):
                    add_shortcut()
            elif selection in choices:
                perform(choices[selection])
            else:
                print('Choose a number from 0 to 8.')
        except (HostError, OSError) as error:
            print(f'\nCould not complete the request: {error}')


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bundle', type=Path, help='complete extracted bundle for first setup')
    parser.add_argument('--action', choices=ACTIONS, default='start')
    args = parser.parse_args(argv)
    try:
        if os.geteuid() == 0:
            raise HostError('Run Host as your normal desktop user, without sudo. It asks for administrator access only when needed.')
        if not sys.stdin.isatty() or not sys.stdout.isatty():
            raise HostError('Open this panel in a terminal or use its Terminal=true desktop app entry. Automated input is not accepted.')
        print(platform_message(read_os_release(), platform.machine(), Path('/run/systemd/system').is_dir()))
        if not Path('/usr/bin/sudo').is_file():
            raise HostError('Ubuntu sudo is required. Ask the administrator to prepare this host.')
        if args.bundle is not None:
            args.bundle = args.bundle.resolve(strict=True)
        if MANAGER.exists() or MANAGER.is_symlink():
            checked_manager()
            if not INSTALLED_PANEL.is_file():
                raise HostError('The installed server predates this desktop launcher, or its installed panel is missing. From the complete verified new bundle, run sudo ./Install update, review its prompts, then open Host again. Do not uninstall or remove saved data.')
            perform(args.action)
        elif not first_setup(args.bundle):
            input('\nPress Enter to close. ')
            return 1
        menu()
        return 0
    except (HostError, OSError) as error:
        print(f'\nLittle Game Hub Host: {error}', file=sys.stderr)
        if sys.stdin.isatty():
            try:
                input('\nPress Enter to close. ')
            except (EOFError, KeyboardInterrupt):
                pass
        return 1
    except (EOFError, KeyboardInterrupt):
        print('\nPanel closed. Closing the panel does not stop the server or erase any data.')
        return 0


if __name__ == '__main__':
    raise SystemExit(main())
