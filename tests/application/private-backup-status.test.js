import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {privateBackupStatus, readPrivateBackupStatus, createSystemCheckProbes} from '../../src/infrastructure/system-check-probes.js';

const NOW = new Date('2026-12-12T22:00:00');

test('System check shows the daily encrypted backup: set up, recent, stale or failed', () => {
  assert.equal(privateBackupStatus(null, NOW).status, 'warn');
  assert.match(privateBackupStatus(null, NOW).fix, /backup_private_files\.py configure/);
  const ok = privateBackupStatus({result: 'finished', finishedAt: '2026-12-12T21:04:00', message: '412 files, 96.3 MB, copied to 2 folder(s).'}, NOW);
  assert.equal(ok.status, 'pass');
  assert.match(ok.detail, /96\.3 MB, copied to 2 folder/);
  assert.equal(privateBackupStatus({result: 'finished', finishedAt: '2026-12-09T21:04:00'}, NOW).status, 'warn');
  assert.match(privateBackupStatus({result: 'finished', finishedAt: '2026-12-09T21:04:00'}, NOW).detail, /3 days ago/);
  const warned = privateBackupStatus({result: 'finished-with-warnings', finishedAt: '2026-12-12T21:04:00', warnings: ['Not found, so not backed up: cv-originals (X).']}, NOW);
  assert.equal(warned.status, 'warn');
  assert.match(warned.detail, /cv-originals/);
  const failed = privateBackupStatus({result: 'failed', finishedAt: '2026-12-12T21:04:00', message: '7-Zip could not create the archive: disk full.'}, NOW);
  assert.equal(failed.status, 'fail');
  assert.match(failed.fix, /not retried automatically/);
});

test('the backup status is read from the backup tool’s own folder and never written', async () => {
  const home = mkdtempSync(path.join(tmpdir(), 'nmp-private-backup-'));
  try {
    assert.equal(await readPrivateBackupStatus({NMP_PRIVATE_BACKUP_HOME: home}), null);
    writeFileSync(path.join(home, 'last-backup.json'), JSON.stringify({result: 'finished', finishedAt: '2026-12-12T21:04:00', message: 'done'}));
    assert.equal((await readPrivateBackupStatus({NMP_PRIVATE_BACKUP_HOME: home})).result, 'finished');
    const probe = createSystemCheckProbes({stateDirectory: home, env: {NMP_PRIVATE_BACKUP_HOME: home}, now: () => NOW}).find(p => p.id === 'private-backup');
    assert.equal(probe.group, 'This PC');
    assert.equal((await probe.run()).status, 'pass');
  } finally { rmSync(home, {recursive: true, force: true}); }
});
