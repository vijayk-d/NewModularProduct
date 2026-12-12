"""Run a private backup, a restore drill or a status check. Adapters (7-Zip, the passphrase, the clock) are passed in."""
import json
import os
import shutil
from datetime import datetime
from pathlib import Path

from . import plan, staging

STATE = Path(os.environ.get('NMP_PRIVATE_BACKUP_HOME') or Path(os.environ.get('LOCALAPPDATA', Path.home())) / 'JobApp-backup')
REPO = Path(__file__).resolve().parents[3]
PRODUCTION = Path(r'D:\NewModularProduct-Production')


def env_value(path, key):
    """One setting from an .env-style file (only that key is read), or ''."""
    p = Path(path)
    if not p.is_file():
        return ''
    for line in p.read_text(encoding='utf-8-sig').splitlines():
        k, _, v = line.partition('=')
        if k.strip() == key:
            return v.strip().strip('"').strip("'")
    return ''


def default_config(repo=REPO, production=PRODUCTION):
    """The agreed sources (design note, part A) and the OneDrive destination. CV folders come from the settings files."""
    prod_env = Path(production) / 'shared' / 'config' / 'production.env'
    cv_library = env_value(prod_env, 'NMP_CV_LIBRARY_DIRECTORY') or r'D:\NewModularProduct-Shared\cv-library'
    cv_folder = env_value(prod_env, 'CV_FOLDER') or env_value(Path(repo) / '.env', 'CV_FOLDER')
    memory = Path.home() / '.claude' / 'projects' / 'D--monorepo-NewModularProduct' / 'memory'
    sources = [
        {'name': 'production-data', 'path': str(Path(production) / 'shared' / 'data')},
        {'name': 'production-config', 'path': str(prod_env), 'kind': 'file'},
        {'name': 'development-env', 'path': str(Path(repo) / '.env'), 'kind': 'file'},
        {'name': 'development-output', 'path': str(Path(repo) / 'output')},
        {'name': 'development-data', 'path': str(Path(repo) / 'data')},
        {'name': 'development-evidence', 'path': str(Path(repo) / 'evidence')},
        {'name': 'cv-library', 'path': cv_library, 'kind': 'cv-library'},
        {'name': 'job-applications', 'path': r'D:\JobApplications'},
        {'name': 'job-applications-dev', 'path': r'D:\JobApplications-Dev'},
        {'name': 'claude-memory', 'path': str(memory)},
    ]
    if cv_folder:
        sources.insert(6, {'name': 'cv-originals', 'path': cv_folder})
    return {'version': 1, 'destinations': [r'D:\OneDrive\JobApp-backups'], 'keepDaily': 14, 'keepWeekly': 8,
            'protected': [str(repo), str(production)], 'sources': sources}


def load_config(home=STATE):
    p = Path(home) / 'config.json'
    if not p.is_file():
        raise RuntimeError('The backup is not set up yet. Run: python tools\\maintenance\\backup_private_files.py configure')
    return json.loads(p.read_text(encoding='utf-8'))


def save_config(config, home=STATE):
    Path(home).mkdir(parents=True, exist_ok=True)
    (Path(home) / 'config.json').write_text(json.dumps(config, indent=1), encoding='utf-8')


def check_destinations(config):
    sources = [s['path'] for s in config['sources']]
    problems = [plan.destination_problem(d, sources, config.get('protected', [])) for d in config['destinations']]
    problems = [p for p in problems if p]
    if problems:
        raise RuntimeError(' '.join(problems))
    if not config['destinations']:
        raise RuntimeError('No destination folder is set. Add one with: configure --add-destination "<cloud folder>"')


def write_status(home, record):
    Path(home).mkdir(parents=True, exist_ok=True)
    tmp = Path(home) / 'last-backup.json.tmp'
    tmp.write_text(json.dumps(record, indent=1), encoding='utf-8')
    os.replace(tmp, Path(home) / 'last-backup.json')
    with open(Path(home) / 'backup-log.txt', 'a', encoding='utf-8') as log:
        log.write(f"{record['finishedAt']} {record['result']} {record.get('archive', '')} {record.get('message', '')}\n")


def read_status(home=STATE):
    p = Path(home) / 'last-backup.json'
    return json.loads(p.read_text(encoding='utf-8')) if p.is_file() else None


def run_backup(config, archiver, secret, now=datetime.now, home=STATE):
    """One backup: stage, pack, verify the archive, copy to each destination, apply retention. No retry on failure."""
    started = now()
    name = plan.archive_name(started)
    work = Path(home) / 'work'
    stage_dir, packed = work / 'staging', work / name
    record = {'startedAt': started.isoformat(timespec='seconds'), 'archive': name, 'destinations': [], 'warnings': []}
    try:
        check_destinations(config)
        passphrase = secret.load()
        if work.exists():
            shutil.rmtree(work)
        manifest = staging.stage(config['sources'], stage_dir)
        record['warnings'] = manifest['warnings']
        record['files'] = len(manifest['files'])
        archiver.pack(stage_dir, packed, passphrase)
        archiver.test(packed, passphrase)
        record['sizeBytes'] = packed.stat().st_size
        for dest in config['destinations']:
            d = Path(dest)
            d.mkdir(parents=True, exist_ok=True)
            partial = d / (name + '.partial')
            shutil.copyfile(packed, partial)
            os.replace(partial, d / name)
            removed = []
            for old in plan.to_remove([p.name for p in d.iterdir() if p.is_file()], config.get('keepDaily', 14), config.get('keepWeekly', 8), protect=[name]):
                (d / old).unlink()
                removed.append(old)
            record['destinations'].append({'folder': str(d), 'removedOld': removed})
        record['result'] = 'finished-with-warnings' if record['warnings'] else 'finished'
        record['message'] = f"{record['files']} files, {round(record['sizeBytes'] / 1048576, 1)} MB, copied to {len(record['destinations'])} folder(s)."
    except Exception as e:  # recorded and shown; the next scheduled run tries again
        record['result'], record['message'] = 'failed', str(e)
    finally:
        if work.exists():
            shutil.rmtree(work, ignore_errors=True)
        record['finishedAt'] = now().isoformat(timespec='seconds')
        write_status(home, record)
    return record


def newest_archive(config):
    found = []
    for dest in config['destinations']:
        d = Path(dest)
        if d.is_dir():
            found += [p for p in d.iterdir() if p.is_file() and plan.archive_time(p.name)]
    if not found:
        raise RuntimeError('No backup archive was found in the destination folders. Run a backup first.')
    return max(found, key=lambda p: plan.archive_time(p.name))


def drill(config, archiver, secret, target_root, archive=None, now=datetime.now):
    """Restore an archive into a NEW folder and prove it: every file against the manifest, every database checked."""
    archive = Path(archive) if archive else newest_archive(config)
    target = Path(target_root) / now().strftime('%Y-%m-%d-%H%M%S')
    if target.exists():
        raise RuntimeError(f'{target} already exists; nothing was extracted over it.')
    for p in config.get('protected', []) + [s['path'] for s in config['sources']]:
        if plan.inside(target, p):
            raise RuntimeError(f'The drill folder {target} is inside {p}; choose a folder outside JobApp.')
    target.mkdir(parents=True)
    archiver.unpack(archive, target, secret.load())
    manifest = json.loads((target / 'manifest.json').read_text(encoding='utf-8'))
    problems = plan.manifest_problems(manifest['files'], staging.scan(target))
    databases = staging.check_databases(target)
    problems += [f'Database check failed: {path} ({result})' for path, result in databases.items() if result != 'ok']
    report = {'archive': str(archive), 'restoredTo': str(target), 'checkedAt': now().isoformat(timespec='seconds'),
              'files': len(manifest['files']), 'databases': len(databases), 'backupWarnings': manifest.get('warnings', []),
              'result': 'passed' if not problems else 'failed', 'problems': problems}
    (target / 'drill-report.json').write_text(json.dumps(report, indent=1), encoding='utf-8')
    return report
