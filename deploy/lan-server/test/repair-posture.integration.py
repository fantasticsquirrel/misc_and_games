#!/usr/bin/python3
"""Real PG16 repair posture regression, inside a fresh disposable container only.
Mount reviewed source read-only at /source. No systemd/NIC/GUI proof is claimed.
"""
import grp
import hashlib
import json
import os
from pathlib import Path
import pwd
import subprocess
from typing import Any

PG = Path('/usr/lib/postgresql/16/bin')
SOURCE = Path('/source/deploy/lan-server/Install')
ROOT = Path('/fixture-posture')
DATA = Path('/var/lib/little-game-hub')
PGDATA = DATA/'postgresql'
SOCKET = Path('/run/little-game-hub')
APP = 'little-game-hub'
DB = APP+'-db'
ENV = {'PATH':'/usr/sbin:/usr/bin:/sbin:/bin','HOME':'/nonexistent','LC_ALL':'C','LANG':'C'}


def command(args, identity=None, check=True):
    opts: dict[str, Any] = {}
    if identity:
        p = pwd.getpwnam(identity)
        opts = dict(user=p.pw_uid,group=p.pw_gid,extra_groups=os.getgrouplist(identity,p.pw_gid))
    r = subprocess.run([str(a) for a in args],env=ENV,capture_output=True,text=True,timeout=40,**opts)
    if check and r.returncode:
        raise AssertionError(f'{Path(str(args[0])).name} failed {r.returncode}: {r.stderr[-2000:]}')
    return r


def sql(text):
    return command([PG/'psql','-X','--no-password','-h',SOCKET,'-p','55432','-U',DB,'-d','postgres','-At','-v','ON_ERROR_STOP=1','-c',text],DB).stdout.strip()


def main():
    assert os.geteuid()==0 and Path('/.dockerenv').exists(), 'fresh disposable Docker root only'
    assert not ROOT.exists() and not DATA.exists() and not SOCKET.exists()
    for user in [APP,DB]:
        try: pwd.getpwnam(user)
        except KeyError: pass
        else: raise AssertionError('fixture service account already exists')
    ROOT.mkdir(mode=0o755)
    command(['groupadd','--system',APP])
    command(['useradd','--system','--gid',APP,'--home-dir','/nonexistent','--shell','/usr/sbin/nologin',APP])
    command(['useradd','--system','--user-group','--groups',APP,'--home-dir',DATA,'--shell','/usr/sbin/nologin',DB])
    db, app, group = pwd.getpwnam(DB), pwd.getpwnam(APP), grp.getgrnam(APP).gr_gid
    DATA.mkdir(mode=0o710); os.chown(DATA,0,group)
    PGDATA.mkdir(mode=0o700); os.chown(PGDATA,db.pw_uid,group)
    SOCKET.mkdir(mode=0o770); os.chown(SOCKET,db.pw_uid,group)
    command([PG/'initdb','-D',PGDATA,'--no-locale','--encoding=UTF8','--auth-local=peer','--auth-host=reject','--username='+DB],DB)
    hba=PGDATA/'pg_hba.conf'
    hba.write_text(f'local little_game_hub {APP} peer\nlocal all {DB} peer\nlocal all all reject\nhost all all 0.0.0.0/0 reject\nhost all all ::0/0 reject\n')
    hba.chmod(0o600); os.chown(hba,db.pw_uid,group)
    log=ROOT/'pg.log'; log.touch(mode=0o600); os.chown(log,db.pw_uid,db.pw_gid)
    source=SOURCE.read_text().split('\ntrap installer_exit EXIT')[0]
    harness=ROOT/'guard.sh'
    harness.write_text(source+f'\nPG_BIN={PG}\nDB_UID={db.pw_uid}\nAPP_UID={app.pw_uid}\nAPP_GID={group}\nDB_GID={db.pw_gid}\nrepair_database_posture\n')
    started=False
    try:
        command([PG/'pg_ctl','-D',PGDATA,'-l',log,'-o',f'-p 55432 -k {SOCKET} -c listen_addresses= -c unix_socket_group={APP} -c unix_socket_permissions=0770','-w','start'],DB)
        started=True
        sql(f'CREATE ROLE "{APP}" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS')
        sql(f'CREATE DATABASE little_game_hub OWNER "{APP}"')
        good=command(['/bin/bash',harness],check=False)
        assert good.returncode==0, 'valid original writable primary posture refused: '+good.stderr
        sql(f'GRANT pg_read_all_data TO "{APP}"')
        elevated=command(['/bin/bash',harness],check=False)
        assert elevated.returncode!=0, 'repair admitted unexpected inherited elevated role membership'
        sql(f'REVOKE pg_read_all_data FROM "{APP}"')
        sql('ALTER DATABASE little_game_hub SET default_transaction_read_only=on')
        readonly=command(['/bin/bash',harness],check=False)
        assert readonly.returncode!=0, 'repair admitted database read-only role setting'
        sql('ALTER DATABASE little_game_hub RESET default_transaction_read_only')
        assert command(['/bin/bash',harness],check=False).returncode==0
        print(json.dumps({'postgresql':command([PG/'postgres','--version']).stdout.strip(),'installSha256':hashlib.sha256(SOURCE.read_bytes()).hexdigest(),'realWritablePrimaryAccepted':True,'realElevatedMembershipRefused':True,'realReadOnlyDatabaseSettingRefused':True,'fixture':'real PG16 and unchanged extracted production repair posture function; no physical/systemd/package proof'},indent=2))
    finally:
        if started: command([PG/'pg_ctl','-D',PGDATA,'-m','fast','-w','stop'],DB,check=False)


if __name__=='__main__':
    main()
