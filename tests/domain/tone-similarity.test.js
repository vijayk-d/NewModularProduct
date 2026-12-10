import test from 'node:test';
import assert from 'node:assert/strict';
import {adviceWords, buildSimilarityIndex, similarAdvertsTone, similarityCheck, SIMILAR_MIN_EXAMPLES} from '../../src/domain/cover-letter/tone-similarity.js';
import {adviseLetterTone, TONE_ADVISOR_VERSION, SIMILAR_POINTS} from '../../src/domain/cover-letter/tone-advisor.js';
import {examples} from '../fixtures/tone-similarity-examples.js';


test('advert words drop common words, numbers and short words', () => {
  assert.deepEqual(adviceWords('The Senior Delivery Manager will work with 12 teams on CI/CD and AWS!'), ['senior', 'delivery', 'manager', 'ci', 'cd', 'aws'].filter(w => w.length >= 3));
});

test('too few earlier applications give no answer', () => {
  const index = buildSimilarityIndex(examples(5));
  assert.equal(index.size, 10);
  assert.equal(similarAdvertsTone(index, 'kubernetes terraform pipelines'), null);
  assert.ok(SIMILAR_MIN_EXAMPLES >= 20);
});

test('the tone you chose for the most similar adverts is reported, with the adverts it came from', () => {
  const index = buildSimilarityIndex(examples());
  const tech = similarAdvertsTone(index, 'We need kubernetes, terraform and observability for our microservices pipelines');
  assert.equal(tech.tone, 'concise');
  assert.equal(tech.share, 1);
  assert.ok(tech.neighbours.length >= 3 && tech.neighbours.every(n => n.reviewId.startsWith('t')));
  const lead = similarAdvertsTone(index, 'Report to the board on portfolio governance, investment and strategy');
  assert.equal(lead.tone, 'executive');
  assert.equal(similarAdvertsTone(index, 'Bakery shifts, bread and pastry'), null, 'nothing similar, no answer');
  assert.ok(similarAdvertsTone(index, 'kubernetes terraform', {excludeReviewId: 't1'}).neighbours.every(n => n.reviewId !== 't1'));
});

test('the check compares the rules and similar adverts against your own choices, leaving each one out', () => {
  const c = similarityCheck(examples());
  assert.equal(c.ready, true);
  assert.equal(c.examples, 24);
  assert.equal(c.rulesRate, 0.5, 'the rules matched only the leadership adverts');
  assert.equal(c.similarRate, 1);
  assert.ok(c.coverage > 0.5);
  assert.equal(similarityCheck(examples(5)).ready, false);
});

test('in the advisor it is one more signal, shown as a reason, and never used on a short advert', () => {
  const filler = Array.from({length: 100}, (_, i) => 'word' + i).join(' ');
  const advert = 'Report to the board on portfolio governance. ' + filler;
  const similar = {tone: 'warm', share: 0.8, count: 4, neighbours: [{tone: 'warm', label: 'Acme, Delivery Lead'}, {tone: 'warm', label: 'Beta, Head of PMO'}, {tone: 'warm'}, {tone: 'warm'}, {tone: 'concise'}]};
  const base = adviseLetterTone({jobTitle: 'Delivery Manager', advertText: advert});
  const withSimilar = adviseLetterTone({jobTitle: 'Delivery Manager', advertText: advert, similar});
  assert.equal(withSimilar.version, TONE_ADVISOR_VERSION + '+s');
  assert.equal(withSimilar.scores.warm, Math.round((base.scores.warm + SIMILAR_POINTS * 0.8) * 100) / 100);
  const reason = withSimilar.reasons.find(r => r.similar);
  assert.equal(withSimilar.primary, 'warm');
  assert.match(reason.text, /you chose this tone for 4 of the 5 most similar earlier applications \(Acme, Delivery Lead; Beta, Head of PMO\)/);
  assert.equal(adviseLetterTone({jobTitle: 'Delivery Manager', advertText: 'Short advert.', similar}).version, TONE_ADVISOR_VERSION);
});
