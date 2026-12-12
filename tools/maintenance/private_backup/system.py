"""Adapters to Windows programs: 7-Zip (encrypted archives), DPAPI (the stored passphrase) and Task Scheduler.

The passphrase only ever travels through standard input, never a command line, so it does not show in the process
list or in logs. Nothing here retries: a failure is reported and the next run tries again.
"""
import os
import shutil
import subprocess
from pathlib import Path

TASK_NAME = 'JobApp private backup'
NO_WINDOW = getattr(subprocess, 'CREATE_NO_WINDOW', 0)


class SystemError_(RuntimeError):
    pass


def find_7zip():
    for candidate in (os.environ.get('NMP_7ZIP'), shutil.which('7z'), r'C:\Program Files\7-Zip\7z.exe', r'C:\Program Files (x86)\7-Zip\7z.exe'):
        if candidate and Path(candidate).is_file():
            return candidate
    raise SystemError_('7-Zip was not found. Install it from https://www.7-zip.org, then run the backup again.')


class SevenZip:
    """AES-256 7z archives with encrypted file names (-mhe=on)."""

    def __init__(self, exe=None, run=subprocess.run):
        self.exe, self._run = exe or find_7zip(), run

    def _call(self, args, password, what):
        r = self._run([self.exe, *args, '-bso0', '-bsp0', '-y'], input=password + '\n', capture_output=True, text=True, creationflags=NO_WINDOW)
        if r.returncode != 0:
            detail = (r.stderr or r.stdout or '').strip().splitlines()
            reason = 'wrong passphrase' if any('Wrong password' in line for line in detail) else (detail[-1] if detail else f'exit code {r.returncode}')
            raise SystemError_(f'7-Zip could not {what}: {reason}.')

    def pack(self, folder, archive, password):
        # -p with no value makes 7-Zip read the passphrase from standard input.
        self._call(['a', '-t7z', '-mhe=on', '-mx=5', '-p', str(archive), str(Path(folder) / '*')], password, 'create the archive')

    def test(self, archive, password):
        self._call(['t', str(archive)], password, 'read the archive back')

    def unpack(self, archive, target, password):
        self._call(['x', '-o' + str(target), str(archive)], password, 'extract the archive')


class DpapiSecret:
    """The passphrase, encrypted with Windows' per-user protection (DPAPI) through PowerShell's SecureString."""

    def __init__(self, path, run=subprocess.run):
        self.path, self._run = Path(path), run

    def _ps(self, script, stdin=''):
        env = {**os.environ, 'NMP_SECRET_FILE': str(self.path)}
        r = self._run(['powershell', '-NoProfile', '-NonInteractive', '-Command', script], input=stdin, capture_output=True, text=True, env=env, creationflags=NO_WINDOW)
        if r.returncode != 0:
            raise SystemError_('Windows could not read or save the stored passphrase. Run set-passphrase again.')
        return r.stdout

    def exists(self):
        return self.path.is_file()

    def save(self, passphrase):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._ps('$p=[Console]::In.ReadLine(); ConvertTo-SecureString -String $p -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath $env:NMP_SECRET_FILE -NoNewline', passphrase + '\n')

    def load(self):
        if not self.exists():
            raise SystemError_('No passphrase is stored on this PC. Run: python tools\\maintenance\\backup_private_files.py set-passphrase')
        return self._ps('$s=Get-Content -LiteralPath $env:NMP_SECRET_FILE -Raw | ConvertTo-SecureString; '
                        '[Console]::Out.Write([Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)))')


def pythonw(executable):
    """pythonw.exe next to python.exe, so the daily run opens no console window; else the same interpreter."""
    p = Path(executable)
    w = p.with_name('pythonw.exe')
    return str(w) if w.is_file() else str(p)


class Scheduler:
    """A daily Windows scheduled task under the current user that catches up after a missed run."""

    def __init__(self, run=subprocess.run):
        self._run = run

    def _ps(self, script, env):
        r = self._run(['powershell', '-NoProfile', '-NonInteractive', '-Command', script], capture_output=True, text=True, env={**os.environ, **env}, creationflags=NO_WINDOW)
        if r.returncode != 0:
            raise SystemError_('Task Scheduler refused the change: ' + ((r.stderr or '').strip().splitlines() or ['unknown reason'])[-1])
        return r.stdout

    def install(self, python, script, workdir, time):
        self._ps("$a=New-ScheduledTaskAction -Execute $env:NMP_PY -Argument ('\"' + $env:NMP_SCRIPT + '\" run --scheduled') -WorkingDirectory $env:NMP_DIR; "
                 "$t=New-ScheduledTaskTrigger -Daily -At $env:NMP_TIME; "
                 "$s=New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1); "
                 "Register-ScheduledTask -TaskName $env:NMP_TASK -Action $a -Trigger $t -Settings $s -Description 'Daily encrypted backup of JobApp private files (no retry).' -Force | Out-Null",
                 {'NMP_PY': python, 'NMP_SCRIPT': str(script), 'NMP_DIR': str(workdir), 'NMP_TIME': time, 'NMP_TASK': TASK_NAME})

    def uninstall(self):
        self._ps('Unregister-ScheduledTask -TaskName $env:NMP_TASK -Confirm:$false -ErrorAction SilentlyContinue', {'NMP_TASK': TASK_NAME})

    def describe(self):
        return self._ps("$t=Get-ScheduledTask -TaskName $env:NMP_TASK -ErrorAction SilentlyContinue; if ($t) { $i=$t | Get-ScheduledTaskInfo; "
                        "'Scheduled daily. Next run: ' + $i.NextRunTime + '. Last run: ' + $i.LastRunTime + '.' } else { 'No daily task is installed.' }",
                        {'NMP_TASK': TASK_NAME}).strip()
