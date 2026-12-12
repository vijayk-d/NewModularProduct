import json
import shutil
import sqlite3
import sys
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tools' / 'maintenance'))
from private_backup import plan, runner, staging, system  # noqa: E402


class FakeSecret:
    def __init__(self, value='a long test passphrase'):
        self.value = value

    def load(self):
        return self.value


class CopyArchiver:
    """Stands in for 7-Zip: 'packs' a folder by copying it, and checks the passphrase on the way back."""

    def __init__(self):
        self.calls = []

    def pack(self, folder, archive, password):
        self.calls.append('pack')
        shutil.make_archive(str(archive) + '.tmp', 'zip', folder)
        Path(str(archive) + '.tmp.zip').rename(archive)
        Path(str(archive) + '.pw').write_text(password)

    def test(self, archive, password):
        self.calls.append('test')

    def unpack(self, archive, target, password):
        self.calls.append('unpack')
        shutil.unpack_archive(str(archive), str(target), 'zip')


def make_db(path, rows=3):
    path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(path)
    con.execute('create table t(x)')
    con.executemany('insert into t values (?)', [(i,) for i in range(rows)])
    con.commit()
    con.close()


class Fixture(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root, ignore_errors=True)
        self.home = self.root / 'home'
        data = self.root / 'prod' / 'shared' / 'data'
        make_db(data / 'application-reviews-v1.db')
        (data / 'features.json').parent.mkdir(parents=True, exist_ok=True)
        (data / 'features.json').write_text('{}')
        (data / 'tailored-cv-pdfs').mkdir()
        (data / 'tailored-cv-pdfs' / 'cv.pdf').write_bytes(b'%PDF fake')
        (data / 'outreach.db-wal').write_bytes(b'side file')
        (data / 'node_modules').mkdir()
        (data / 'node_modules' / 'x.js').write_text('skip')
        (self.root / 'prod' / 'shared' / 'config').mkdir(parents=True)
        (self.root / 'prod' / 'shared' / 'config' / 'production.env').write_text('SECRET=1')
        lib = self.root / 'cv-library'
        (lib / 'evidence').mkdir(parents=True)
        (lib / 'catalogue.json').write_text('[]')
        (lib / 'text-index.json').write_text('rebuilt, so skipped')
        make_db(lib / 'evidence' / 'assignment-evidence-library-v1.db')
        self.cloud = self.root / 'OneDrive' / 'JobApp-backups'
        self.config = {'destinations': [str(self.cloud)], 'keepDaily': 14, 'keepWeekly': 8, 'protected': [str(self.root / 'repo'), str(self.root / 'prod')],
                       'sources': [{'name': 'production-data', 'path': str(data)},
                                   {'name': 'production-config', 'path': str(self.root / 'prod' / 'shared' / 'config' / 'production.env'), 'kind': 'file'},
                                   {'name': 'cv-library', 'path': str(lib), 'kind': 'cv-library'},
                                   {'name': 'job-applications', 'path': str(self.root / 'missing')}]}


class Backup(Fixture):
    def test_stages_reads_live_databases_safely_and_lists_every_file(self):
        manifest = staging.stage(self.config['sources'], self.root / 'stage')
        self.assertIn('production-data/application-reviews-v1.db', manifest['files'])
        self.assertIn('production-data/tailored-cv-pdfs/cv.pdf', manifest['files'])
        self.assertIn('production-config/production.env', manifest['files'])
        self.assertIn('cv-library/evidence/assignment-evidence-library-v1.db', manifest['files'])
        self.assertNotIn('cv-library/text-index.json', manifest['files'], 'indexes rebuild themselves')
        self.assertFalse([k for k in manifest['files'] if k.endswith('-wal') or 'node_modules' in k])
        self.assertEqual(manifest['warnings'], [f"Not found, so not backed up: job-applications ({self.root / 'missing'})."])
        con = sqlite3.connect(self.root / 'stage' / 'production-data' / 'application-reviews-v1.db')
        self.assertEqual(con.execute('select count(*) from t').fetchone()[0], 3)
        con.close()

    def test_a_run_writes_one_archive_to_each_destination_and_records_the_result(self):
        second = self.root / 'PersonalCloud' / 'JobApp'
        self.config['destinations'].append(str(second))
        archiver = CopyArchiver()
        record = runner.run_backup(self.config, archiver, FakeSecret(), now=lambda: datetime(2026, 12, 12, 21, 0), home=self.home)
        self.assertEqual(record['result'], 'finished-with-warnings', record.get('message'))
        self.assertEqual(archiver.calls, ['pack', 'test'])
        for d in (self.cloud, second):
            self.assertTrue((d / 'JobApp-backup-2026-12-12-2100.7z').is_file())
            self.assertFalse(list(d.glob('*.partial')))
        self.assertFalse((self.home / 'work').exists(), 'the staging copy is removed')
        self.assertEqual(json.loads((self.home / 'last-backup.json').read_text())['archive'], 'JobApp-backup-2026-12-12-2100.7z')
        self.assertIn('finished-with-warnings', (self.home / 'backup-log.txt').read_text())

    def test_a_failure_is_recorded_once_and_not_retried(self):
        class Broken(CopyArchiver):
            def pack(self, *a):
                self.calls.append('pack')
                raise system.SystemError_('7-Zip could not create the archive: disk full.')
        archiver = Broken()
        record = runner.run_backup(self.config, archiver, FakeSecret(), home=self.home)
        self.assertEqual(record['result'], 'failed')
        self.assertIn('disk full', record['message'])
        self.assertEqual(archiver.calls, ['pack'])
        self.assertFalse(self.cloud.exists() and list(self.cloud.iterdir()))

    def test_refuses_a_destination_inside_the_repository_production_or_a_source(self):
        for bad in (self.root / 'repo' / 'backups', self.root / 'prod' / 'shared' / 'backups', self.root / 'cv-library' / 'copies'):
            self.config['destinations'] = [str(bad)]
            with self.assertRaises(RuntimeError):
                runner.check_destinations(self.config)
        self.assertEqual(runner.run_backup(self.config, CopyArchiver(), FakeSecret(), home=self.home)['result'], 'failed')


class Retention(unittest.TestCase):
    def test_keeps_fourteen_days_and_eight_weeks_and_never_touches_other_files(self):
        start = datetime(2026, 12, 12, 21, 0)
        names = [plan.archive_name(start - timedelta(days=i)) for i in range(90)] + ['notes.txt', 'JobApp-backup-old.7z']
        gone = plan.to_remove(names, 14, 8)
        kept = [n for n in names if n not in gone and plan.archive_time(n)]
        self.assertEqual(len([n for n in kept if plan.archive_time(n) > start - timedelta(days=14)]), 14)
        self.assertLessEqual(len(kept), 14 + 8)
        self.assertNotIn('notes.txt', gone)
        self.assertNotIn('JobApp-backup-old.7z', gone)
        self.assertNotIn(names[0], plan.to_remove(names, 0, 0, protect=[names[0]]))

    def test_status_turns_amber_after_two_days_and_red_on_failure(self):
        now = datetime(2026, 12, 12, 22, 0)
        self.assertEqual(plan.status_level({'result': 'finished', 'finishedAt': '2026-12-12T21:05:00'}, now), 'ok')
        self.assertEqual(plan.status_level({'result': 'finished', 'finishedAt': '2026-12-09T21:05:00'}, now), 'warn')
        self.assertEqual(plan.status_level({'result': 'failed', 'finishedAt': '2026-12-12T21:05:00'}, now), 'fail')
        self.assertEqual(plan.status_level(None, now), 'warn')


class Drill(Fixture):
    def backup(self):
        runner.run_backup(self.config, CopyArchiver(), FakeSecret(), now=lambda: datetime(2026, 12, 12, 21, 0), home=self.home)

    def test_restores_into_a_new_folder_and_checks_every_file_and_database(self):
        self.backup()
        report = runner.drill(self.config, CopyArchiver(), FakeSecret(), self.root / 'drill', now=lambda: datetime(2026, 12, 13, 9, 0))
        self.assertEqual(report['result'], 'passed', report['problems'])
        self.assertEqual(report['databases'], 2)
        self.assertTrue((Path(report['restoredTo']) / 'drill-report.json').is_file())
        with self.assertRaises(RuntimeError):
            runner.drill(self.config, CopyArchiver(), FakeSecret(), self.root / 'drill', now=lambda: datetime(2026, 12, 13, 9, 0))

    def test_a_damaged_file_fails_the_drill(self):
        self.backup()

        class Damaging(CopyArchiver):
            def unpack(self, archive, target, password):
                super().unpack(archive, target, password)
                (Path(target) / 'production-config' / 'production.env').write_text('changed')
        report = runner.drill(self.config, Damaging(), FakeSecret(), self.root / 'drill')
        self.assertEqual(report['result'], 'failed')
        self.assertIn('Changed after restore (size or checksum differs): production-config/production.env', report['problems'])

    def test_refuses_to_restore_inside_production(self):
        self.backup()
        with self.assertRaises(RuntimeError):
            runner.drill(self.config, CopyArchiver(), FakeSecret(), self.root / 'prod' / 'restore')


class Adapters(unittest.TestCase):
    def test_the_passphrase_goes_through_standard_input_never_the_command_line(self):
        seen = []

        class R:
            returncode, stdout, stderr = 0, '', ''

        def fake_run(cmd, **kw):
            seen.append((cmd, kw.get('input')))
            return R()
        z = system.SevenZip(exe='7z.exe', run=fake_run)
        z.pack('stage', 'out.7z', 'top secret phrase')
        z.unpack('out.7z', 'target', 'top secret phrase')
        system.DpapiSecret(Path('k.dpapi'), run=fake_run).save('top secret phrase')
        for cmd, stdin in seen:
            self.assertFalse(any('top secret' in part for part in cmd))
            self.assertEqual(stdin.strip(), 'top secret phrase')
        self.assertIn('-mhe=on', seen[0][0])

    def test_a_wrong_passphrase_is_named_plainly(self):
        class R:
            returncode, stdout, stderr = 2, '', 'ERROR: out.7z\nCannot open encrypted archive. Wrong password?'
        with self.assertRaisesRegex(system.SystemError_, 'wrong passphrase'):
            system.SevenZip(exe='7z.exe', run=lambda *a, **k: R()).unpack('out.7z', 't', 'x')

    @unittest.skipUnless(sys.platform == 'win32', 'needs Windows 7-Zip')
    def test_a_real_7zip_round_trip_when_installed(self):
        try:
            z = system.SevenZip()
        except system.SystemError_:
            self.skipTest('7-Zip is not installed')
        root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, root, ignore_errors=True)
        (root / 'src' / 'sub').mkdir(parents=True)
        (root / 'src' / 'sub' / 'a.txt').write_text('hello')
        z.pack(root / 'src', root / 'a.7z', 'a long test passphrase')
        z.test(root / 'a.7z', 'a long test passphrase')
        with self.assertRaisesRegex(system.SystemError_, 'wrong passphrase'):
            z.test(root / 'a.7z', 'not it')
        z.unpack(root / 'a.7z', root / 'out', 'a long test passphrase')
        self.assertEqual((root / 'out' / 'sub' / 'a.txt').read_text(), 'hello')


if __name__ == '__main__':
    unittest.main()
