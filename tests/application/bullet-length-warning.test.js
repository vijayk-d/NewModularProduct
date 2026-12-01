import test from 'node:test';
import assert from 'node:assert/strict';
import {evidenceBulletWarnings, bulletWordCount, MAX_BULLET_WORDS} from '../../src/application/evidence-bullet-policy.js';

// Synthetic letters only.
const words = n => Array.from({length: n}, (_, i) => 'word' + i).join(' ');
const bullet = (org, n) => `• At ${org}, I ${words(n - 4)}.`;

test('a bullet over 45 words is flagged with its employer and length', () => {
  assert.equal(MAX_BULLET_WORDS, 45);
  const long = bullet('Example Data', 50);
  assert.equal(bulletWordCount(long), 50);
  const w = evidenceBulletWarnings(`Intro.\n${long}\n${bullet('Example Bank', 30)}`).join(' ');
  assert.match(w, /Example Data bullet is 50 words; keep each to about 40 \(at most 45\)/);
  assert.doesNotMatch(w, /Example Bank bullet/);
});

test('bullets of 45 words or fewer are not flagged, and nor is prose', () => {
  const w = evidenceBulletWarnings(`${words(80)}\n${bullet('Example Data', 45)}\n${bullet('Example Bank', 40)}`).join(' ');
  assert.doesNotMatch(w, /bullet is \d+ words/);
});

test('an unmarked "At X, I" evidence line is measured too', () => {
  assert.match(evidenceBulletWarnings(`Intro.\nAt Example Data, I ${words(50)}.`).join(' '), /Example Data bullet is 54 words/);
});
