"""Copy the configured sources into a staging folder, read-only towards every source.

SQLite databases are copied with SQLite's backup API (safe while JobApp is running) and checked with quick_check.
Every staged file is listed in manifest.json with its size and SHA-256, so a restore can be verified.
"""
import hashlib
import json
import shutil
import sqlite3
from pathlib import Path

SKIP_DIRS = {'node_modules', '__pycache__', '.git'}
SKIP_SUFFIXES = ('-wal', '-shm', '-journal')
SQLITE_SUFFIXES = ('.db', '.sqlite', '.sqlite3')
SQLITE_HEADER = b'SQLite format 3\x00'


class StagingError(RuntimeError):
    pass


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def is_sqlite(path):
    if path.suffix.lower() not in SQLITE_SUFFIXES:
        return False
    with open(path, 'rb') as f:
        return f.read(16) == SQLITE_HEADER


def copy_sqlite(src, dst):
    """Consistent copy of a live database, then quick_check on the copy. Raises StagingError on a bad copy."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    source = sqlite3.connect(src.resolve().as_uri() + '?mode=ro', uri=True)
    target = sqlite3.connect(dst)
    try:
        source.backup(target)
        result = target.execute('PRAGMA quick_check').fetchone()[0]
    finally:
        target.close()
        source.close()
    if result != 'ok':
        raise StagingError(f'The database copy failed its check: {src} ({result}).')


def copy_file(src, dst):
    dst.parent.mkdir(parents=True, exist_ok=True)
    if is_sqlite(src):
        copy_sqlite(src, dst)
    else:
        shutil.copyfile(src, dst)


def walk(root):
    """Files under root, skipping links, caches and SQLite side files (the backup API already includes their data)."""
    for path in sorted(Path(root).rglob('*')):
        rel = path.relative_to(root)
        if any(part in SKIP_DIRS for part in rel.parts) or path.is_symlink() or not path.is_file():
            continue
        if path.name.endswith(SKIP_SUFFIXES):
            continue
        yield path, rel


def cv_library_files(root):
    """The same CV library parts ship backs up: catalogue, ownership and the evidence databases. Indexes rebuild."""
    root = Path(root)
    for name in ('catalogue.json', 'ownership.json'):
        p = root / name
        if p.is_file() and not p.is_symlink():
            yield p, Path(name)
    evidence = root / 'evidence'
    if evidence.is_dir():
        for p in sorted(evidence.glob('*.db')):
            if p.is_file() and not p.is_symlink():
                yield p, Path('evidence') / p.name


def stage(sources, staging):
    """Copy every source into staging/<name>/... and write staging/manifest.json. Returns the manifest dict.

    sources: [{'name', 'path', 'kind': 'folder' | 'file' | 'cv-library'}]. A missing source is recorded as a warning,
    not an error, so one unplugged folder does not stop the rest being backed up.
    """
    staging = Path(staging)
    if staging.exists():
        raise StagingError(f'The staging folder already exists: {staging}. Remove it, then run the backup again.')
    staging.mkdir(parents=True)
    files, warnings, counts = {}, [], {}
    for source in sources:
        name, path, kind = source['name'], Path(source['path']), source.get('kind', 'folder')
        if not path.exists():
            warnings.append(f'Not found, so not backed up: {name} ({path}).')
            continue
        if kind == 'file':
            items = [(path, Path(path.name))] if path.is_file() else []
        elif kind == 'cv-library':
            items = list(cv_library_files(path))
        else:
            items = list(walk(path))
        for src, rel in items:
            dst = staging / name / rel
            copy_file(src, dst)
            key = (Path(name) / rel).as_posix()
            files[key] = {'size': dst.stat().st_size, 'sha256': sha256(dst)}
        counts[name] = len(items)
    manifest = {'version': 1, 'files': files, 'counts': counts, 'warnings': warnings}
    (staging / 'manifest.json').write_text(json.dumps(manifest, indent=1), encoding='utf-8')
    return manifest


def scan(folder):
    """Size and SHA-256 of every file under folder (except the top-level manifest.json), keyed like the manifest."""
    folder = Path(folder)
    top_manifest = folder / 'manifest.json'
    return {p.relative_to(folder).as_posix(): {'size': p.stat().st_size, 'sha256': sha256(p)}
            for p in sorted(folder.rglob('*')) if p.is_file() and p != top_manifest}


def check_databases(folder):
    """integrity_check every SQLite file under folder. Returns {relative path: 'ok' or the problem}."""
    folder, results = Path(folder), {}
    for p in sorted(folder.rglob('*')):
        if p.is_file() and is_sqlite(p):
            con = sqlite3.connect(p.resolve().as_uri() + '?mode=ro', uri=True)
            try:
                results[p.relative_to(folder).as_posix()] = con.execute('PRAGMA integrity_check').fetchone()[0]
            except sqlite3.DatabaseError as e:
                results[p.relative_to(folder).as_posix()] = str(e)
            finally:
                con.close()
    return results
