import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {advertiserName} from '../../../src/interfaces/http/job-import-controls.js';

test('a LinkedIn button label is never taken for the company name', () => {
  for (const label of ['Send', 'share', 'Easy Apply', 'Save']) assert.equal(advertiserName(label), '');
  assert.equal(advertiserName(' Duck Creek Technologies '), 'Duck Creek Technologies');
  assert.equal(advertiserName('Sendai Holdings'), 'Sendai Holdings', 'only whole labels are rejected');
});

test('the advert reader skips button labels and falls back to About the company', () => {
  const reader = readFileSync(new URL('../../../tampermonkey/LinkedIn-Job-Advert-Reader-v0.5.1-dual-port.user.js', import.meta.url), 'utf8');
  assert.match(reader, /@version\s+0\.5\.1/);
  assert.match(reader, /const UI_LABEL = \/\^\(\?:send\|share/);
  assert.match(reader, /First line of About the company/);
});
