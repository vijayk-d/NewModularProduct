import test from 'node:test';
import assert from 'node:assert/strict';
import {assessLetterQuality,longBulletWarnings,MAX_BULLET_WORDS} from '../../src/domain/cover-letter/letter-quality-policy.js';
import {MAX_BULLET_WORDS as APP_MAX} from '../../src/application/evidence-bullet-policy.js';

// Synthetic letter only. The editor shows list items without a marker, so plain 'At X, I' lines must count too.
const long='At Example Energy, I led the centre of excellence for scaling agility, setting methods and practices used by teams across four time zones and shaping the roadmap with leadership. I also led enterprise transformation across operations, improving delivery efficiency by 35% and saving £1.2M a year.';
const short='At Example Bank, I cut support costs by £500K a year through early delivery of identity features.';

test('the live letter check flags an evidence bullet over the limit, with or without a marker', () => {
  assert.equal(APP_MAX, MAX_BULLET_WORDS);
  for (const line of [long, '• ' + long, '* ' + long]) {
    const w = longBulletWarnings('Dear Sam,\n\n' + line + '\n' + short);
    assert.equal(w.length, 1);
    assert.match(w[0], /^Example Energy bullet is 46 words; keep each to about 40 \(at most 45\)/);
  }
});

test('assessLetterQuality includes the long-bullet warning so the editor status shows it', () => {
  const q = assessLetterQuality(['Dear Sam,', 'Opening paragraph.', long, short, 'Closing paragraph.', 'Kind regards,\nTest Person'].join('\n\n'));
  assert.ok(q.warnings.some(x => /Example Energy bullet is 46 words/.test(x)));
  assert.ok(!q.warnings.some(x => /Example Bank bullet/.test(x)));
});
