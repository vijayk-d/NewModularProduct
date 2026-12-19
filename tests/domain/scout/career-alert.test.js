// Job Scout: Career Alert emails (alerts@careeralert.co.uk), the board list and the same-job rule across boards.
// The fixture is a real Career Alert email with the name, email addresses and every tracking link replaced.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseCareerAlert, splitCompanyLine, careerAlertKey} from '../../../src/domain/scout/parse-career-alert.js';
import {JOB_BOARDS, boardIdsOf, sourceLabel} from '../../../src/domain/scout/job-boards.js';
import {sameJobKey, isSameJob} from '../../../src/domain/scout/same-job.js';
import {normalisePreferences, DEFAULT_PREFERENCES} from '../../../src/domain/scout/score-advert.js';

const EMAIL = readFileSync(new URL('../../fixtures/job-scout/career-alert-email.txt', import.meta.url), 'utf8');

test('a Career Alert email gives one card per job, with organisation, location, extras and its own link', () => {
  const cards = parseCareerAlert(EMAIL);
  assert.equal(cards.length, 7);
  assert.deepEqual(cards[0], {key: 'alexander-mae-bristol|portfolio-manager-london|london', link: 'https://click.careeralert.co.uk/campaign/clicked/TEST-JOB-1',
    title: 'Portfolio Manager London', company: 'Alexander Mae (Bristol)', location: 'London', workPattern: 'unknown', salary: ''});
  assert.equal(cards[1].workPattern, 'hybrid', '"Hybrid Working" is the work pattern');
  assert.equal(cards[4].salary, '£800/day');
  assert.equal(cards[4].company, 'Reed Careers');
  assert.equal(cards[3].salary, '', 'benefits are not a salary');
  assert.deepEqual(cards.map(c => c.link.slice(-10)), ['TEST-JOB-1', 'TEST-JOB-2', 'TEST-JOB-3', 'TEST-JOB-4', 'TEST-JOB-5', 'TEST-JOB-6', 'TEST-JOB-7']);
  for (const c of cards) assert.doesNotMatch(c.title + c.company, /TOP MATCH|Good morning|Search all jobs|Unsubscribe/i);
});

test('header, footer and unrelated links never become cards, and nothing is invented', () => {
  assert.deepEqual(parseCareerAlert(''), []);
  assert.deepEqual(parseCareerAlert('Search all jobs: https://click.careeralert.co.uk/campaign/clicked/X\nUnsubscribe: https://click.careeralert.co.uk/campaign/unsub-email/Y'), []);
  assert.deepEqual(parseCareerAlert('Only a title\nhttps://click.careeralert.co.uk/campaign/clicked/Z'), [], 'a job needs a title and an organisation line');
  assert.deepEqual(splitCompanyLine('Smith - Jones Ltd - Leeds | £50,000 | Remote'), {company: 'Smith - Jones Ltd', location: 'Leeds', extras: ['£50,000', 'Remote']});
  assert.deepEqual(splitCompanyLine('Acme'), {company: 'Acme', location: '', extras: []});
});

test('the card key stays the same when the next email has new tracking links, and repeats in one email are dropped', () => {
  const again = EMAIL.replace(/TEST-JOB-(\d)/g, 'OTHER-$1');
  assert.deepEqual(parseCareerAlert(again).map(c => c.key), parseCareerAlert(EMAIL).map(c => c.key));
  assert.equal(careerAlertKey({title: 'Portfolio Manager', company: 'Outsource', location: 'London'}), 'outsource|portfolio-manager|london');
  const twice = 'Delivery Lead\nAcme - Leeds\nhttps://click.careeralert.co.uk/campaign/clicked/A\nDelivery Lead\nAcme - Leeds\nhttps://click.careeralert.co.uk/campaign/clicked/B';
  assert.equal(parseCareerAlert(twice).length, 1);
});

test('boards: only known ids are kept, all start unticked, and each source has a readable label', () => {
  assert.deepEqual(JOB_BOARDS.map(b => b.id), ['careeralert']);
  assert.deepEqual(boardIdsOf(['careeralert', 'careeralert', 'anything', 7]), ['careeralert']);
  assert.deepEqual(DEFAULT_PREFERENCES.boards, []);
  assert.deepEqual(normalisePreferences({}).boards, []);
  assert.deepEqual(normalisePreferences({boards: ['careeralert', 'x']}).boards, ['careeralert']);
  assert.equal(sourceLabel('linkedin-alert'), 'a LinkedIn job alert');
  assert.equal(sourceLabel('careeralert-alert'), 'a Career Alert email');
});

test('the same job on two boards within 14 days is one job; the same board or a later repeat is not', () => {
  const linkedin = {company: 'Sanderson Recruitment Ltd', title: 'Portfolio Manager', source: 'linkedin-alert', receivedAt: '2026-12-01T08:00:00Z'};
  const career = {company: 'sanderson recruitment', title: 'Portfolio  Manager', source: 'careeralert-alert', receivedAt: '2026-12-07T09:00:00Z'};
  assert.equal(sameJobKey(linkedin), sameJobKey(career));
  assert.equal(isSameJob(linkedin, career), true);
  assert.equal(isSameJob(linkedin, {...career, source: 'linkedin-alert'}), false, 'one board: handled by its own key');
  assert.equal(isSameJob(linkedin, {...career, receivedAt: '2026-12-20T09:00:00Z'}), false, 'more than 14 days apart');
  assert.equal(isSameJob(linkedin, {...career, title: 'Programme Manager'}), false);
  assert.equal(sameJobKey({company: '', title: 'X'}), '', 'no organisation, no match');
});
