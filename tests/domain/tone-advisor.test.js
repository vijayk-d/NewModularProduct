import test from 'node:test';
import assert from 'node:assert/strict';
import {adviseLetterTone, TONE_IDS, TONE_ADVISOR_VERSION} from '../../src/domain/cover-letter/tone-advisor.js';
import {LETTER_TONES} from '../../src/application/cover-letter-controls.js';

const filler = n => Array.from({length: n}, (_, i) => 'word' + i).join(' ');

test('the advisor knows exactly the tones the letter form offers', () => {
  assert.deepEqual([...TONE_IDS].sort(), LETTER_TONES.map(t => t.value).sort());
});

test('a short advert stays with Professional and evidence-led, at low confidence, and says why', () => {
  const a = adviseLetterTone({jobTitle: 'Head of Delivery', advertText: 'Lead our delivery strategy and roadmap.'});
  assert.equal(a.primary, 'professional');
  assert.equal(a.confidence, 'low');
  assert.match(a.note, /short \(6 words\)/);
  assert.equal(a.version, TONE_ADVISOR_VERSION);
});

test('a senior, strategy-heavy advert suggests Executive and strategic, quoting the words that drove it', () => {
  const advertText = 'You will own the delivery strategy and roadmap for the portfolio, report to the board, manage the budget and shape the operating model. ' + filler(120);
  const a = adviseLetterTone({jobTitle: 'Head of Delivery', advertText});
  assert.equal(a.primary, 'executive');
  const quotes = a.reasons.filter(r => r.tone === 'executive').flatMap(r => r.quotes);
  assert.ok(quotes.includes('Head of'), 'the title is quoted');
  for (const q of ['strategy', 'roadmap', 'portfolio', 'board']) assert.ok(quotes.includes(q), q);
  for (const q of quotes) assert.ok(('Head of Delivery ' + advertText).toLowerCase().includes(q.toLowerCase()), 'every quote is in the title or advert: ' + q);
});

test('a technical delivery advert suggests Technical and delivery-focused', () => {
  const a = adviseLetterTone({jobTitle: 'Delivery Manager', advertText: 'Work with engineers on AWS cloud infrastructure, CI/CD pipelines, APIs and microservices, tracked in Jira. ' + filler(100)});
  assert.equal(a.primary, 'technical');
});

test('a public-sector advert keeps the measured default even with a senior title', () => {
  const a = adviseLetterTone({jobTitle: 'Delivery Manager', organisationName: 'Department for Work and Pensions', advertText: 'Civil Service role assessed against Success Profiles. Work with stakeholders. ' + filler(100)});
  assert.equal(a.primary, 'professional');
  assert.ok(a.reasons.some(r => /Public sector/.test(r.text)));
});

test('a recruiter\'s emailed advert leans concise; "our client" in an agency advert is not read as consultancy', () => {
  const email = adviseLetterTone({jobTitle: 'Scrum Master', emailAdvert: true, advertText: 'Our client needs a Scrum Master for a 6 month contract. ' + filler(100)});
  assert.equal(email.primary, 'concise');
  const agency = adviseLetterTone({jobTitle: 'Scrum Master', advertiserRelationship: 'recruitment-intermediary', advertText: 'Our client, a leading bank, is seeking a Scrum Master. Our client offers hybrid working. ' + filler(100)});
  assert.equal(agency.scores.consultative, 0);
});

test('close signals give a secondary tone and lower confidence; the result is the same every time', () => {
  const input = {jobTitle: 'Delivery Manager', advertText: 'Solve complex problems and challenges with stakeholders, collaborate across cross-functional teams. ' + filler(100)};
  const a = adviseLetterTone(input);
  assert.ok(a.secondary, 'a second tone is offered');
  assert.notEqual(a.confidence, 'high');
  assert.deepEqual(adviseLetterTone(input), a, 'deterministic');
});

test('empty input is safe and suggests the default', () => {
  const a = adviseLetterTone();
  assert.equal(a.primary, 'professional');
  assert.equal(a.confidence, 'low');
});
