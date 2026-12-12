"""Daily encrypted backup of JobApp's private files to cloud folders, and the restore drill.

Commands (run from D:\\monorepo\\NewModularProduct):
  configure [--add-destination PATH] [--remove-destination PATH] [--reset]   set up or change what goes where
  set-passphrase                       store the archive passphrase for this Windows account (keep it in your password manager)
  run                                  make a backup now
  status                               last backup result and the daily task
  drill [--to FOLDER] [--archive FILE] restore the newest archive into a new folder and check every file
  install-schedule [--time 21:00]      run the backup daily (catches up after a missed day; no retry)
  uninstall-schedule                   remove the daily task
Sources are only read. Nothing is sent anywhere except the encrypted archive written to your destination folders.
"""
import argparse
import getpass
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from private_backup import plan, runner, system  # noqa: E402


def secret_store():
    return system.DpapiSecret(runner.STATE / 'passphrase.dpapi')


def cmd_configure(args):
    path = runner.STATE / 'config.json'
    config = runner.default_config() if args.reset or not path.is_file() else runner.load_config()
    for d in args.add_destination or []:
        if d not in config['destinations']:
            config['destinations'].append(d)
    for d in args.remove_destination or []:
        config['destinations'] = [x for x in config['destinations'] if x.lower() != d.lower()]
    runner.check_destinations(config)
    runner.save_config(config)
    print('Backup settings saved to ' + str(path))
    print('Destinations:')
    for d in config['destinations']:
        print('  ' + d)
    print('Sources (read only):')
    for s in config['sources']:
        print(f"  {s['name']}: {s['path']}{'' if Path(s['path']).exists() else '   (not found now)'}")
    return 0


def cmd_set_passphrase(_args):
    print('Choose a long passphrase and save it in your password manager first: without it, no backup can be opened.')
    first = getpass.getpass('Passphrase: ')
    if len(first) < 16:
        print('Use at least 16 characters. Nothing was saved.')
        return 2
    if getpass.getpass('Type it again: ') != first:
        print('The two entries differ. Nothing was saved.')
        return 2
    secret_store().save(first)
    print('Passphrase stored for this Windows account only (Windows data protection). Claude never sees it.')
    return 0


def cmd_run(args):
    record = runner.run_backup(runner.load_config(), system.SevenZip(), secret_store())
    if not args.scheduled:
        print(f"Backup {record['result']}: {record.get('message', '')}")
        for w in record.get('warnings', []):
            print('  Warning: ' + w)
    return 0 if record['result'] != 'failed' else 1


def cmd_status(_args):
    from datetime import datetime
    last = runner.read_status()
    level = plan.status_level(last, datetime.now())
    if last:
        print(f"Last backup: {last['finishedAt']}, {last['result']}. {last.get('message', '')}")
        for w in last.get('warnings', []):
            print('  Warning: ' + w)
    else:
        print('No backup has run yet.')
    print('Status: ' + {'ok': 'OK', 'warn': 'Attention: no successful backup in the last 2 days', 'fail': 'The last backup failed'}[level])
    try:
        print(system.Scheduler().describe())
    except system.SystemError_ as e:
        print(str(e))
    return 0 if level == 'ok' else 1


def cmd_drill(args):
    report = runner.drill(runner.load_config(), system.SevenZip(), secret_store(), args.to, archive=args.archive)
    print(f"Restore drill {report['result']}: {report['files']} files and {report['databases']} databases checked from {report['archive']}.")
    print('Restored to ' + report['restoredTo'] + ' (delete that folder when you have looked).')
    for p in report['problems']:
        print('  Problem: ' + p)
    return 0 if report['result'] == 'passed' else 1


def cmd_install_schedule(args):
    script = Path(__file__).resolve()
    system.Scheduler().install(system.pythonw(sys.executable), script, script.parents[2], args.time)
    print(f'Daily backup scheduled at {args.time} under your Windows account. ' + system.Scheduler().describe())
    return 0


def cmd_uninstall_schedule(_args):
    system.Scheduler().uninstall()
    print('The daily backup task is removed. Existing archives are untouched.')
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(description='Encrypted backup of JobApp private files.')
    sub = parser.add_subparsers(dest='command', required=True)
    c = sub.add_parser('configure')
    c.add_argument('--add-destination', action='append')
    c.add_argument('--remove-destination', action='append')
    c.add_argument('--reset', action='store_true')
    sub.add_parser('set-passphrase')
    r = sub.add_parser('run')
    r.add_argument('--scheduled', action='store_true')
    sub.add_parser('status')
    d = sub.add_parser('drill')
    d.add_argument('--to', default=r'D:\JobApp-restore-drill')
    d.add_argument('--archive')
    i = sub.add_parser('install-schedule')
    i.add_argument('--time', default='21:00')
    sub.add_parser('uninstall-schedule')
    args = parser.parse_args(argv)
    handler = {'configure': cmd_configure, 'set-passphrase': cmd_set_passphrase, 'run': cmd_run, 'status': cmd_status, 'drill': cmd_drill,
               'install-schedule': cmd_install_schedule, 'uninstall-schedule': cmd_uninstall_schedule}[args.command]
    try:
        return handler(args)
    except (RuntimeError, system.SystemError_) as e:
        print(str(e))
        return 1


if __name__ == '__main__':
    sys.exit(main())
