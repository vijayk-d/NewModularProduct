import test from 'node:test';
import assert from 'node:assert/strict';
import {adviseLetterTone} from '../../src/domain/cover-letter/tone-advisor.js';
import {toneCandidates, tieBreakUseful, combineToneAdvice} from '../../src/domain/cover-letter/tone-tiebreak.js';
import {toneStyleCheck, measureLetterStyle} from '../../src/domain/cover-letter/tone-style-check.js';

const filler = n => Array.from({length: n}, (_, i) => 'word' + i).join(' ');
const advertText = 'Solve complex problems and challenges with stakeholders, collaborate across cross-functional teams. ' + filler(100);
const advice = adviseLetterTone({jobTitle: 'Delivery Manager', advertText});

test('only a close call offers the AI three tones, highest first, including the suggestion', () => {
  assert.notEqual(advice.confidence, 'high');
  assert.equal(tieBreakUseful(advice), true);
  const c = toneCandidates(advice);
  assert.equal(c.length, 3);
  assert.equal(c[0], advice.primary);
  assert.ok(c.includes(advice.secondary));
  assert.equal(tieBreakUseful({...advice, confidence: 'high'}), false);
});

test('the AI pick counts only with quotes that really appear in the advert; agreement raises confidence', () => {
  const second = toneCandidates(advice)[1];
  const agree = combineToneAdvice({advice, advertText, jobTitle: 'Delivery Manager', ai: {tone: advice.primary, rationale: 'r', evidence: [{quote: 'complex problems and challenges', why: 'w'}, {quote: 'invented phrase not there', why: 'x'}]}});
  assert.equal(agree.tone, advice.primary);
  assert.equal(agree.agreed, true);
  assert.equal(agree.confidence, 'high');
  assert.equal(agree.quotes.length, 1);
  assert.equal(agree.dropped, 1);
  const differ = combineToneAdvice({advice, advertText, ai: {tone: second, rationale: '', evidence: [{quote: 'Cross-functional  teams', why: 'w'}]}});
  assert.equal(differ.tone, second);
  assert.equal(differ.confidence, 'medium');
  assert.match(differ.note, /both are shown so you can choose/);
});

test('without a verified quote, or with a tone that was not offered, the rule-based suggestion stands', () => {
  const unbacked = combineToneAdvice({advice, advertText, ai: {tone: toneCandidates(advice)[1], evidence: [{quote: 'nothing like this', why: ''}]}});
  assert.equal(unbacked.tone, advice.primary);
  assert.equal(unbacked.confidence, 'low');
  const outside = combineToneAdvice({advice, advertText, ai: {tone: 'warm-and-fuzzy', evidence: []}});
  assert.equal(outside.tone, advice.primary);
  assert.match(outside.note, /did not name one of the offered tones/);
});

test('the style check flags what does not fit the chosen tone, and nothing for a measured letter', () => {
  const measured = 'Dear Sam,\n\nI led delivery for three agile teams. We cut lead time by a third.\nI would welcome a conversation.\n\nKind regards,\nVijay';
  assert.deepEqual(toneStyleCheck(measured, 'professional'), []);
  const chatty = "Dear Sam,\n\nI'm thrilled! I've led teams and I don't stop. It's what I do, and I'm good at it. Let's talk!\n\nKind regards,\nVijay";
  const flags = toneStyleCheck(chatty, 'professional', 'Professional and evidence-led');
  assert.ok(flags.some(f => /contractions/.test(f)));
  assert.ok(flags.some(f => /exclamation/.test(f)));
  assert.ok(flags.every(f => f.startsWith('Tone check (Professional and evidence-led): ')));
  const long = 'Dear Sam,\n\n' + Array.from({length: 4}, () => filler(26) + '.').join(' ') + '\n\nKind regards,\nVijay';
  assert.ok(toneStyleCheck(long, 'concise').some(f => /concise letters read best/.test(f)));
  assert.ok(toneStyleCheck('I believe I might be able to help, and perhaps I feel ready. I hope so.', 'confident').some(f => /hedging/.test(f)));
  assert.ok(toneStyleCheck('An exceptional, world-class and outstanding record of delivery across many programmes.', 'executive').some(f => /superlatives/.test(f)));
  assert.equal(measureLetterStyle(measured).sentences, 3, 'greeting and sign-off are not counted');
});
