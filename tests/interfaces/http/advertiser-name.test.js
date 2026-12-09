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
  const reader = readFileSync(new URL('../../../tampermonkey/LinkedIn-Job-Advert-Reader-v0.5.3-dual-port.user.js', import.meta.url), 'utf8');
  assert.match(reader, /@version\s+0\.5\.3/);
  assert.match(reader, /const UI_LABEL = \/\^\(\?:send\|share/);
  assert.match(reader, /First line of About the company/);
});

// Loads the reader's own header function, so the test checks the script that is installed in Tampermonkey.
function readerHeaderFields() {
  const reader = readFileSync(new URL('../../../tampermonkey/LinkedIn-Job-Advert-Reader-v0.5.3-dual-port.user.js', import.meta.url), 'utf8');
  const label = /\n  const UI_LABEL = [^\n]+\n/.exec(reader)[0], start = reader.indexOf('  function headerFields('), end = reader.indexOf('\n  }\n', start) + 4;
  const clean = value => String(value || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
  return new Function('clean', label + reader.slice(start, end) + '\nreturn headerFields;')(clean);
}

test('the advert reader reads title, company and location when LinkedIn puts the location on its own line', () => {
  const headerFields = readerHeaderFields();
  const own = headerFields(['Example Insurance Group', 'Send', 'Delivery Lead', 'London Area, United Kingdom', 'Promoted by hirer · Responses managed off LinkedIn', 'On-site']);
  assert.deepEqual({title: own.title, company: own.company, location: own.location}, {title: 'Delivery Lead', company: 'Example Insurance Group', location: 'London Area, United Kingdom'});
  const classic = headerFields(['Example Insurance Group', 'Delivery Lead', 'London, England, United Kingdom · 2 days ago · 30 applicants', 'Hybrid']);
  assert.deepEqual({title: classic.title, company: classic.company, location: classic.location}, {title: 'Delivery Lead', company: 'Example Insurance Group', location: 'London, England, United Kingdom'});
  const noPlace = headerFields(['Example Insurance Group', 'Delivery Lead', 'Promoted by hirer · 30 applicants']);
  assert.equal(noPlace.title, 'Delivery Lead', 'a status line with no location line above it keeps the title');
});

test('reader v0.5.3 never takes a repeated job title for the company, and ignores the /company/unavailable/ placeholder', () => {
  const headerFields = readerHeaderFields();
  const repeated = headerFields(['Example Travel Insurance', 'Agile Delivery Manager', 'Agile Delivery Manager', 'London Area, United Kingdom', 'Promoted by hirer · Responses managed off LinkedIn']);
  assert.deepEqual({title: repeated.title, company: repeated.company}, {title: 'Agile Delivery Manager', company: 'Example Travel Insurance'});
  const reader = readFileSync(new URL('../../../tampermonkey/LinkedIn-Job-Advert-Reader-v0.5.3-dual-port.user.js', import.meta.url), 'utf8');
  const placeholder = new Function(/\n  const PLACEHOLDER_COMPANY = [^\n]+\n/.exec(reader)[0] + 'return PLACEHOLDER_COMPANY;')();
  assert.ok(placeholder.test('https://www.linkedin.com/company/unavailable/'));
  assert.ok(!placeholder.test('https://www.linkedin.com/company/unavailable-travel/'), 'a real company whose name starts with the word is kept');
  assert.match(reader, /Ignored the job title/);
  assert.match(reader, /Company link in About the company/);
});
