import test from 'node:test';
import assert from 'node:assert/strict';
import {adviseLetterTone, TONE_ADVISOR_VERSION} from '../../src/domain/cover-letter/tone-advisor.js';
import {proposeToneTuning, latestChoices, matchProposal, TUNING_MIN_DECISIONS} from '../../src/domain/cover-letter/tone-tuning.js';
import {validateCoinToss, drawTone} from '../../src/domain/cover-letter/tone-coin-toss.js';
import {toneOutcomeItems, toneOutcomeReport} from '../../src/domain/cover-letter/tone-outcomes.js';

const filler = n => Array.from({length: n}, (_, i) => 'word' + i).join(' ');
const advert = 'Work with engineers on AWS cloud infrastructure, CI/CD pipelines, APIs and microservices, tracked in Jira. ' + filler(100);

test('an approved adjustment applies only to its suggestion and kind of advert, and says so', () => {
  const base = adviseLetterTone({jobTitle: 'Delivery Manager', advertText: advert, advertiserRelationship: 'recruitment-intermediary'});
  assert.equal(base.version, TONE_ADVISOR_VERSION);
  assert.equal(base.untunedPrimary, base.primary);
  const tuning = [{id: 7, contextTone: base.primary, stratum: 'agency', toTone: 'concise', points: 3}];
  const tuned = adviseLetterTone({jobTitle: 'Delivery Manager', advertText: advert, advertiserRelationship: 'recruitment-intermediary', tuning});
  assert.equal(tuned.scores.concise, Math.round((base.scores.concise + 3) * 100) / 100);
  assert.equal(tuned.version, TONE_ADVISOR_VERSION + '+t7');
  assert.equal(tuned.untunedPrimary, base.primary);
  if (base.scores[base.primary] - base.scores.concise < 3) {
    assert.equal(tuned.primary, 'concise');
    assert.ok(tuned.reasons.some(r => r.adjustment === 7 && /Your past choices/.test(r.text)));
  }
  const employer = adviseLetterTone({jobTitle: 'Delivery Manager', advertText: advert, advertiserRelationship: 'direct-employer', tuning});
  assert.equal(employer.version, TONE_ADVISOR_VERSION, 'an agency adjustment does not touch employer adverts');
  const other = adviseLetterTone({jobTitle: 'Delivery Manager', advertText: advert, advertiserRelationship: 'recruitment-intermediary', tuning: [{...tuning[0], contextTone: 'warm'}]});
  assert.equal(other.version, TONE_ADVISOR_VERSION, 'only when the untuned suggestion matches');
  const short = adviseLetterTone({jobTitle: 'Delivery Manager', advertText: 'Short advert about AWS and Jira.', advertiserRelationship: 'recruitment-intermediary', tuning: [{...tuning[0], contextTone: 'professional'}]});
  assert.equal(short.version, TONE_ADVISOR_VERSION, 'a short advert keeps the default');
});

const decision = (id, reviewId, suggested, chosen, signals = []) => ({id, reviewId, suggestedPrimary: suggested, chosenTone: chosen, decidedAt: id, signals});

test('a proposal needs enough applications with the same suggestion, mostly overridden the same way, and only your last choice counts', () => {
  const decisions = [], rows = [];
  for (let i = 0; i < TUNING_MIN_DECISIONS; i++) {
    rows.push({reviewId: 'a' + i, stratum: 'agency'});
    decisions.push(decision(i * 2 + 1, 'a' + i, 'professional', 'professional'));
    decisions.push(decision(i * 2 + 2, 'a' + i, 'professional', i < 6 ? 'concise' : 'professional'));
  }
  assert.equal(latestChoices(decisions, rows).length, TUNING_MIN_DECISIONS);
  const t = proposeToneTuning({decisions, rows});
  assert.deepEqual(t.proposals, [{contextTone: 'professional', stratum: 'agency', toTone: 'concise', points: 1.5, n: 8, k: 6}]);
  assert.ok(matchProposal(t.proposals, {contextTone: 'professional', stratum: 'agency', toTone: 'concise'}));
  assert.equal(matchProposal(t.proposals, {contextTone: 'professional', stratum: 'all', toTone: 'warm'}), null);
  assert.deepEqual(proposeToneTuning({decisions: decisions.slice(0, -2), rows}).proposals, [], 'seven applications are not enough');
  const covered = proposeToneTuning({decisions, rows, adjustments: [{id: 1, contextTone: 'professional', stratum: 'agency', toTone: 'concise', points: 1.5}]});
  assert.deepEqual(covered.proposals, [], 'no proposal while an adjustment already covers it');
});

test('tones automation chose are not your choices, so they never teach the advisor', () => {
  const decisions = [decision(1, 'a', 'professional', 'warm'), {...decision(2, 'a', 'professional', 'professional'), action: 'polish-auto'}, {...decision(3, 'b', 'professional', 'professional'), action: 'polish-auto'}];
  assert.deepEqual(latestChoices(decisions).map(c => [c.reviewId, c.chosen]), [['a', 'warm']]);
});

test('a tuned decision counts against the untuned suggestion, and an adjustment you keep undoing is flagged', () => {
  const adj = {id: 3, contextTone: 'professional', stratum: 'all', toTone: 'concise', points: 1.5};
  const decisions = Array.from({length: 5}, (_, i) => decision(i + 1, 'r' + i, 'concise', 'professional', [{tone: 'concise', points: 1.5, quotes: [], adjustment: 3}]));
  const choices = latestChoices(decisions, [], [adj]);
  assert.ok(choices.every(c => c.suggested === 'professional' && c.stratum === 'unknown'));
  const t = proposeToneTuning({decisions, adjustments: [adj]});
  assert.deepEqual(t.review, [{id: 3, n: 5, kept: 0, wentBack: 5, worthRetiring: true}]);
});

test('the coin toss needs two different tones and your confirmation, and is a fixed 50/50 draw', () => {
  assert.throws(() => validateCoinToss({tones: ['warm', 'concise']}), /not a priority/);
  assert.throws(() => validateCoinToss({tones: ['warm'], notPriority: true}), /two letter tones/);
  assert.throws(() => validateCoinToss({tones: ['warm', 'loud'], notPriority: true}), /two letter tones/);
  assert.throws(() => validateCoinToss({tones: ['warm', 'warm'], notPriority: true}), /different/);
  const tones = validateCoinToss({tones: ['warm', 'concise'], notPriority: true});
  assert.deepEqual(tones, ['concise', 'warm']);
  assert.equal(drawTone(tones, 0), 'concise');
  assert.equal(drawTone(tones, 0.4999), 'concise');
  assert.equal(drawTone(tones, 0.5), 'warm');
  assert.throws(() => drawTone(tones, 1));
});

test('tone outcomes compare coin-tossed applications on their own, counting only those where you used the drawn tone', () => {
  const NOW = Date.parse('2026-12-10T12:00:00Z'), applied = new Date(NOW - 40 * 864e5).toISOString();
  const rows = [{reviewId: 'x', letterTone: 'warm', appliedAt: applied, outcome: 'interview'}, {reviewId: 'y', letterTone: 'professional', appliedAt: applied, outcome: ''}];
  const items = toneOutcomeItems(rows, [{reviewId: 'x', category: 'interview', basedOn: 'interview'}, {reviewId: 'y', category: 'silence', basedOn: ''}],
    {now: NOW, tosses: [{reviewId: 'x', tones: ['professional', 'warm'], drawn: 'warm'}, {reviewId: 'y', tones: ['concise', 'professional'], drawn: 'concise'}]});
  assert.deepEqual(items.map(i => i.coinToss), [true, false]);
  assert.equal(toneOutcomeReport(items).strata.find(s => s.id === 'coin-toss').n, 1);
});
