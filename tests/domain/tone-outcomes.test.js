import test from 'node:test';
import assert from 'node:assert/strict';
import {TONE_FAMILIES, toneFamily, proposeCategory, maturity, toneOutcomeItems, toneOutcomeReport, evidenceStrength, REPLY_CATEGORIES, MATURE_DAYS} from '../../src/domain/cover-letter/tone-outcomes.js';
import {TONE_IDS} from '../../src/domain/cover-letter/tone-advisor.js';

const NOW = Date.parse('2026-12-10T12:00:00Z');
const ago = d => new Date(NOW - d * 864e5).toISOString();
const row = (id, o = {}) => ({reviewId: id, organisation: 'Org ' + id, jobTitle: 'Delivery Manager', letterTone: 'professional', advertiserRelationship: 'direct-employer', appliedAt: ago(40), outcome: '', ...o});

test('every tone belongs to exactly one of three families', () => {
  assert.deepEqual(TONE_FAMILIES.flatMap(f => f.tones).sort(), [...TONE_IDS].sort());
  assert.equal(toneFamily('executive'), 'leadership');
  assert.equal(toneFamily('warm'), 'energetic');
  assert.equal(toneFamily('technical'), 'measured');
});

test('the scores follow the agreed ordinal scale, and leaving out is not scored', () => {
  assert.deepEqual(Object.fromEntries(REPLY_CATEGORIES.map(c => [c.id, c.score])),
    {silence: 0, automated_rejection: 0, personal_rejection: 0.25, call_or_info: 0.75, interview: 1, exclude: null});
});

test('a category is proposed from the outcome you recorded', () => {
  assert.equal(proposeCategory(''), 'silence');
  assert.equal(proposeCategory('no_reply'), 'silence');
  assert.equal(proposeCategory('rejected'), 'personal_rejection');
  assert.equal(proposeCategory('recruiter_replied'), 'call_or_info');
  assert.equal(proposeCategory('offer'), 'interview');
  assert.equal(proposeCategory('withdrawn'), 'exclude');
});

test('an application is ready 28 days after applying, or sooner once someone replied', () => {
  assert.equal(maturity(row('a', {appliedAt: ''}), NOW).state, 'not-applied');
  assert.deepEqual(maturity(row('a', {appliedAt: ago(10)}), NOW), {state: 'waiting', age: 10, daysLeft: MATURE_DAYS - 10});
  assert.equal(maturity(row('a', {appliedAt: ago(10), outcome: 'no_reply'}), NOW).state, 'waiting', 'no reply yet does not settle it early');
  assert.equal(maturity(row('a', {appliedAt: ago(10), outcome: 'recruiter_replied'}), NOW).state, 'mature');
  assert.equal(maturity(row('a', {appliedAt: ago(28)}), NOW).state, 'mature');
});

test('a confirmation counts only while the outcome it was based on is still current', () => {
  const items = toneOutcomeItems([row('a'), row('b', {outcome: 'interview'}), row('c', {appliedAt: ago(3)}), row('d', {appliedAt: ''}), row('e')],
    [{reviewId: 'a', category: 'silence', basedOn: ''}, {reviewId: 'b', category: 'silence', basedOn: ''}], {now: NOW});
  assert.deepEqual(items.map(i => [i.reviewId, i.status]), [['a', 'confirmed'], ['b', 'changed'], ['c', 'waiting'], ['e', 'to-confirm']]);
  assert.equal(items.find(i => i.reviewId === 'b').category, null);
  assert.equal(items.find(i => i.reviewId === 'b').proposed, 'interview');
  assert.equal(items[0].stratum, 'employer');
});

test('the report scores only confirmed applications, by family and by agency or employer', () => {
  const rows = [], confirmations = [];
  const add = (id, tone, rel, category) => { rows.push(row(id, {letterTone: tone, advertiserRelationship: rel})); confirmations.push({reviewId: id, category, basedOn: ''}); };
  add('1', 'professional', 'direct-employer', 'interview');
  add('2', 'concise', 'direct-employer', 'silence');
  add('3', 'executive', 'recruitment-intermediary', 'call_or_info');
  add('4', 'warm', 'recruitment-intermediary', 'automated_rejection');
  add('5', 'warm', 'recruitment-intermediary', 'exclude');
  rows.push(row('6'));
  const r = toneOutcomeReport(toneOutcomeItems(rows, confirmations, {now: NOW}));
  assert.equal(r.scored, 4);
  assert.equal(r.excluded, 1);
  assert.equal(r.toConfirm, 1);
  assert.equal(r.overallScore, 0.438);
  const all = r.strata.find(s => s.id === 'all'), measured = all.families.find(f => f.id === 'measured');
  assert.deepEqual({n: measured.n, human: measured.humanReplies, avg: measured.averageScore}, {n: 2, human: 1, avg: 0.5});
  assert.ok(measured.low <= measured.estimate && measured.estimate <= measured.high);
  assert.equal(r.strata.find(s => s.id === 'agency').n, 2);
  assert.equal(all.comparison.strength.id, 'none', 'two applications per family is no evidence');
  assert.deepEqual(r.tones, [{tone: 'concise', n: 1}, {tone: 'executive', n: 1}, {tone: 'professional', n: 1}, {tone: 'warm', n: 1}]);
});

test('small groups are pulled towards the overall average, and a comparison needs real numbers to look strong', () => {
  const rows = [], confirmations = [];
  for (let i = 0; i < 3; i++) { rows.push(row('w' + i, {letterTone: 'warm'})); confirmations.push({reviewId: 'w' + i, category: 'interview', basedOn: ''}); }
  for (let i = 0; i < 30; i++) { rows.push(row('p' + i)); confirmations.push({reviewId: 'p' + i, category: 'silence', basedOn: ''}); }
  const all = toneOutcomeReport(toneOutcomeItems(rows, confirmations, {now: NOW})).strata.find(s => s.id === 'all');
  const energetic = all.families.find(f => f.id === 'energetic');
  assert.equal(energetic.averageScore, 1);
  assert.ok(energetic.estimate < 0.5, 'three interviews out of three is not read as a sure thing: ' + energetic.estimate);
  assert.equal(all.comparison.leader, 'energetic');
  assert.equal(all.comparison.strength.id, 'none');
  assert.deepEqual([9, 10, 30, 100, 200].map(n => evidenceStrength(n).id), ['none', 'very-weak', 'weak', 'moderate', 'reasonable']);
});
