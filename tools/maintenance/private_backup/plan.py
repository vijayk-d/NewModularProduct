"""Pure rules for the private backup: archive names, retention, destination safety and manifest checks. No I/O."""
import re
from datetime import datetime, date

ARCHIVE_PREFIX = 'JobApp-backup-'
ARCHIVE_PATTERN = re.compile(r'^JobApp-backup-(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})\.7z$')


def archive_name(now):
    """The file name for an archive made at this local time, e.g. JobApp-backup-2026-12-12-2100.7z."""
    return now.strftime(ARCHIVE_PREFIX + '%Y-%m-%d-%H%M.7z')


def archive_time(name):
    """The local time in an archive name, or None for any other file (never touched by retention)."""
    m = ARCHIVE_PATTERN.match(name)
    if not m:
        return None
    y, mo, d, h, mi = map(int, m.groups())
    try:
        return datetime(y, mo, d, h, mi)
    except ValueError:
        return None


def to_remove(names, keep_daily=14, keep_weekly=8, protect=()):
    """Archive names to delete: keep the newest archive of each of the newest keep_daily days and of each of the
    newest keep_weekly ISO weeks. Files that are not JobApp archives, and any name in protect, are never returned."""
    dated = sorted(((archive_time(n), n) for n in names if archive_time(n)), reverse=True)
    keep, days, weeks = set(protect), [], []
    for when, name in dated:
        day, week = when.date(), when.isocalendar()[:2]
        if day not in days and len(days) < keep_daily:
            days.append(day)
            keep.add(name)
        if week not in weeks and len(weeks) < keep_weekly:
            weeks.append(week)
            keep.add(name)
    return [n for _, n in dated if n not in keep]


def _norm(path):
    return str(path).replace('/', '\\').rstrip('\\').lower() + '\\'


def inside(child, parent):
    """True when child is parent or lies inside it (Windows paths, case-insensitive)."""
    return _norm(child).startswith(_norm(parent))


def destination_problem(destination, sources, protected):
    """Why a destination is unsafe, or '' when it is fine. A destination may not be inside, or contain, a source,
    the repository or the production folder: the backup would then copy itself or write where it must not."""
    for p in protected:
        if inside(destination, p):
            return f'{destination} is inside {p}; choose a cloud folder outside JobApp.'
    for s in sources:
        if inside(destination, s) or inside(s, destination):
            return f'{destination} overlaps the backed-up folder {s}; choose a separate folder.'
    return ''


def manifest_problems(expected, actual):
    """Compare the manifest written at backup time with what was restored. Both map relative path -> {size, sha256}.
    Returns a list of plain-English problems (empty when every file matches)."""
    problems = []
    for path, info in sorted(expected.items()):
        got = actual.get(path)
        if got is None:
            problems.append(f'Missing after restore: {path}')
        elif got.get('sha256') != info.get('sha256') or got.get('size') != info.get('size'):
            problems.append(f'Changed after restore (size or checksum differs): {path}')
    for path in sorted(set(actual) - set(expected)):
        problems.append(f'Not in the manifest: {path}')
    return problems


def status_level(last, now):
    """'ok', 'warn' or 'fail' for the System check row, from the last-backup record (or None)."""
    if not last:
        return 'warn'
    if last.get('result') == 'failed':
        return 'fail'
    try:
        finished = datetime.fromisoformat(str(last.get('finishedAt')))
    except ValueError:
        return 'warn'
    age_days = (now - finished).total_seconds() / 86400
    return 'warn' if age_days > 2 or last.get('result') != 'finished' else 'ok'
