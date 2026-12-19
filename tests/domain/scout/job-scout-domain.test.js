import test from 'node:test';
import assert from 'node:assert/strict';
import {parseJobAlert, workPatternOf} from '../../../src/domain/scout/parse-job-alert.js';
import {scoreAdvert, rankAdverts, normalisePreferences, roleFit, locationFit, outcomeFit, freshness} from '../../../src/domain/scout/score-advert.js';
import {dailyRunDue, parseDailyTime, localDay} from '../../../src/domain/scout/daily-schedule.js';

const ALERT = [
  'Your job alert for delivery manager in United Kingdom',
  '3 new jobs match your preferences.',
  '',
  'Senior Delivery Manager',
  'Example Ltd',
  'Manchester, England, United Kingdom (Hybrid)',
  '£70K-£80K / year',
  'Actively recruiting',
  'View job: https://www.linkedin.com/comm/jobs/view/4012345678/?trackingId=abc&refId=x',
  '',
  '---------------------------------------------------------',
  '',
  'Agile Coach',
  'Sample Org',
  'London (Remote)',
  '2 connections',
  'Easy Apply',
  'View job: https://www.linkedin.com/comm/jobs/view/4022222222/?trk=y',
  '',
  'Repeat of the first job: https://www.linkedin.com/comm/jobs/view/4012345678/',
  'Java Developer',
  'Code Co',
  'View job: https://www.linkedin.com/jobs/view/java-developer-at-code-co-4033333333',
  '',
  'Unsubscribe: https://www.linkedin.com/comm/jobs/alerts?x=1'
].join('\n');

test('a LinkedIn job alert becomes one card per job, with only what the email says', () => {
  const cards = parseJobAlert(ALERT);
  assert.deepEqual(cards.map(c => c.jobId), ['4012345678', '4022222222', '4033333333']);
  assert.deepEqual(cards[0], {jobId: '4012345678', link: 'https://www.linkedin.com/jobs/view/4012345678/', title: 'Senior Delivery Manager', company: 'Example Ltd',
    location: 'Manchester, England, United Kingdom', workPattern: 'hybrid', salary: '£70K-£80K / year'});
  assert.equal(cards[1].workPattern, 'remote');
  assert.equal(cards[1].title, 'Agile Coach');
  assert.equal(cards[2].title, 'Java Developer', 'two lines are enough: title and company');
  assert.equal(cards[2].location, '');
  assert.deepEqual(parseJobAlert('No jobs here'), []);
  assert.equal(workPatternOf('Leeds (On-site)'), 'onsite');
  assert.equal(workPatternOf('Leeds'), 'unknown');
});

const CVS = [
  {roleCode: 'DM', roleName: 'Delivery Manager', statements: ['Delivered a programme of agile delivery across five teams, reducing lead time by 30%', 'Improved stakeholder reporting for a delivery portfolio', 'Reduced cost by 10%']},
  {roleCode: 'PM', roleName: 'Project Manager', statements: ['Implemented a finance system on time']}
];
const NOW = Date.parse('2026-12-06T09:00:00Z');
const advert = (o = {}) => ({jobId: '1', link: 'https://www.linkedin.com/jobs/view/1/', title: 'Senior Delivery Manager', company: 'Example Ltd', location: 'Manchester, England', workPattern: 'hybrid', text: 'Senior Delivery Manager agile delivery', receivedAt: '2026-12-06T07:00:00Z', ...o});

test('role fit picks the closest CV and counts evidence statements in the top twelve', () => {
  const fit = roleFit(advert(), CVS);
  assert.equal(fit.roleCode, 'DM');
  assert.equal(fit.matched, 2);
  assert.equal(fit.title, 1, 'senior is filler, so the title matches the role name');
  assert.ok(roleFit(advert({title: 'Agile Delivery Lead'}), CVS).title >= 0.7, 'same role family counts as close');
  assert.equal(roleFit(advert(), []).roleCode, '');
});

test('location uses your places and how welcome each work pattern is', () => {
  const prefs = normalisePreferences({places: ['Manchester', 'London'], patterns: {onsite: 0}});
  assert.equal(locationFit(advert(), prefs).value, 1);
  assert.equal(locationFit(advert({location: 'Leeds', workPattern: 'hybrid'}), prefs).inPlaces, false);
  assert.ok(locationFit(advert({location: 'Leeds'}), prefs).value < 0.3);
  assert.equal(locationFit(advert({location: 'Anywhere', workPattern: 'remote'}), prefs).value, 1);
  assert.equal(locationFit(advert({workPattern: 'onsite'}), prefs).value, 0);
});

test('past outcomes: similar roles that got replies lift the score; no history is neutral', () => {
  assert.deepEqual(outcomeFit(advert(), []), {value: 0.5, similar: 0, replies: 0});
  const good = outcomeFit(advert(), [{jobTitle: 'Delivery Manager', organisation: 'Other', outcome: 'interview'}, {jobTitle: 'Delivery Manager', organisation: 'X', outcome: 'recruiter_replied'}, {jobTitle: 'Chef', organisation: 'Y', outcome: 'no_reply'}]);
  assert.equal(good.similar, 2); assert.equal(good.replies, 2); assert.ok(good.value > 0.85);
  const quiet = outcomeFit(advert(), Array.from({length: 3}, () => ({jobTitle: 'Delivery Manager', organisation: 'Z', outcome: 'no_reply'})));
  assert.ok(quiet.value <= 0.2);
  assert.equal(outcomeFit(advert(), [{jobTitle: 'Delivery Manager', organisation: 'Z', outcome: '', clicks: 1}]).value, 0.5);
  assert.equal(outcomeFit(advert(), [{jobTitle: 'Delivery Manager', organisation: 'Z', outcome: ''}]).similar, 0, 'no outcome and no signal says nothing');
});

test('freshness falls from 1 to 0 over fourteen days', () => {
  assert.equal(freshness(advert(), NOW).value, 1);
  assert.equal(freshness(advert({receivedAt: '2026-11-22T09:00:00Z'}), NOW).value, 0);
  assert.equal(freshness(advert({receivedAt: ''}), NOW).value, 0.5);
});

test('the score explains itself in plain English', () => {
  const s = scoreAdvert(advert(), {cvs: CVS, history: [{jobTitle: 'Delivery Manager', organisation: 'A', outcome: 'interview'}], preferences: {places: ['Manchester']}, now: NOW});
  assert.equal(s.reason, 'matches DM evidence 2/12, title close to Delivery Manager, hybrid Manchester, similar to roles that got replies (1 of 1)');
  assert.equal(s.factors.fit + s.factors.location + s.factors.outcomes + s.factors.freshness >= s.score - 2, true);
  assert.equal(s.band, 'strong');
  assert.equal(s.cvRoleCode, 'DM');
});

test('an excluded title word and a low score make a weak match', () => {
  const weak = scoreAdvert(advert({title: 'Java Developer', text: 'Java Developer'}), {cvs: CVS, preferences: {excludeTerms: ['developer']}, now: NOW});
  assert.equal(weak.band, 'weak');
  assert.match(weak.reason, /^title contains "developer"/);
  const low = scoreAdvert(advert({title: 'Chef', text: 'Chef', workPattern: 'onsite', location: 'Leeds'}), {cvs: CVS, preferences: {places: ['Manchester']}, now: NOW});
  assert.equal(low.band, 'weak');
});

test('the full advert gives evidence more weight than the alert alone', () => {
  const alertOnly = scoreAdvert(advert({text: 'Senior Delivery Manager'}), {cvs: CVS, now: NOW});
  const full = scoreAdvert(advert({hasDescription: true, text: 'agile delivery programme stakeholder reporting portfolio teams lead time'}), {cvs: CVS, now: NOW});
  assert.ok(full.factors.evidenceMatched >= alertOnly.factors.evidenceMatched);
});

test('ranking sets repeats aside and lists the rest highest first', () => {
  const past = [{id: 'r1', kind: 'applied', organisationName: 'Example Ltd', jobTitle: 'Senior Delivery Manager', jobAdvertLink: 'https://www.linkedin.com/jobs/view/1/', jobLocation: 'Manchester'}];
  const ranked = rankAdverts([advert(), advert({jobId: '2', link: 'https://www.linkedin.com/jobs/view/2/', title: 'Delivery Manager', company: 'Other plc'}), advert({jobId: '3', link: 'https://www.linkedin.com/jobs/view/3/', title: 'Chef', company: 'Cafe', text: 'Chef'})], {cvs: CVS, past, now: NOW});
  assert.deepEqual(ranked.map(r => r.jobId), ['2', '3', '1']);
  assert.equal(ranked[2].band, 'seen');
  assert.match(ranked[2].reason, /^Already applied: Senior Delivery Manager at Example Ltd \(same advert link/);
});

test('preferences are cleaned and bounded', () => {
  const p = normalisePreferences({places: 'Manchester, , London', patterns: {remote: 5, hybrid: 'x'}, excludeTerms: ['Developer'], minScore: 300});
  assert.deepEqual(p, {places: ['Manchester', 'London'], patterns: {remote: 1, hybrid: 1, onsite: 0.5, unknown: 0.6}, excludeTerms: ['Developer'], minScore: 100, boards: []});
});

test('the daily run is due once per local day, at or after the chosen time', () => {
  const at = (h, m) => new Date(2026, 11, 6, h, m);
  assert.deepEqual(dailyRunDue({now: at(7, 0), time: '07:30'}), {due: false, reason: 'before-time', day: '2026-12-06'});
  assert.equal(dailyRunDue({now: at(7, 30), time: '07:30'}).due, true);
  assert.equal(dailyRunDue({now: at(18, 0), lastRunDay: '2026-12-06'}).reason, 'already-ran-today');
  assert.equal(dailyRunDue({now: at(8, 0), lastRunDay: '2026-12-05'}).due, true);
  assert.equal(parseDailyTime('25:00').text, '07:30');
  assert.equal(localDay(at(0, 5)), '2026-12-06');
});
