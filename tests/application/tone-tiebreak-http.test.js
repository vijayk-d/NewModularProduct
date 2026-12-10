import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createToneTiebreakReader, buildToneTiebreakRequest, estimateToneTiebreakUsd} from '../../src/infrastructure/refinement/perplexity-tone-tiebreak-adapter.js';
import {createSqliteToneDecisionStore} from '../../src/infrastructure/tone-advisor/sqlite-tone-decision-store.js';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {renderToneAdvice} from '../../src/interfaces/http/rendering.js';
import {adviseLetterTone} from '../../src/domain/cover-letter/tone-advisor.js';
import {FEATURES} from '../../src/config/feature-toggles.js';
import {LETTER_TONES} from '../../src/application/cover-letter-controls.js';
import {readFileSync} from 'node:fs';

const filler = n => Array.from({length: n}, (_, i) => 'word' + i).join(' ');
const closeAdvert = 'Solve complex problems and challenges with stakeholders, collaborate across cross-functional teams. ' + filler(100);
const clearAdvert = 'Work with engineers on AWS cloud infrastructure, CI/CD pipelines, APIs and microservices, tracked in Jira. ' + filler(100);

test('the tie-break is a separate paid-API feature that needs polishing switched on', () => {
  const f = FEATURES.find(x => x.id === 'tone-advisor-ai');
  assert.equal(f.env, 'ENABLE_TONE_ADVISOR_AI');
  assert.deepEqual(f.requires, ['cover-letter-refinement']);
  assert.equal(f.risk, 'paid-api');
  const contract = JSON.parse(readFileSync(new URL('../../tools/deploy/storage-contract.json', import.meta.url), 'utf8'));
  assert.deepEqual(contract.additiveStores.find(s => s.file === 'tone-decisions-v1.db').tables, ['tone_decisions', 'tone_ai_tiebreaks', 'tone_reply_categories', 'tone_tuning', 'tone_coin_tosses']);
});

test('the request carries the job title, the advert and the three offered tones only, restricted to those tones', () => {
  const body = buildToneTiebreakRequest({jobTitle: 'Delivery Manager', advertText: closeAdvert, candidates: ['problem-solver', 'collaborative', 'professional']});
  const sent = JSON.parse(body.input[1].content[0].text);
  assert.deepEqual(Object.keys(sent).sort(), ['advert', 'jobTitle', 'tones']);
  assert.deepEqual(sent.tones.map(t => t.id), ['problem-solver', 'professional', 'collaborative']);
  assert.deepEqual(body.response_format.json_schema.schema.properties.tone.enum, sent.tones.map(t => t.id));
  const usd = estimateToneTiebreakUsd({jobTitle: 'Delivery Manager', advertText: closeAdvert, candidates: ['problem-solver', 'collaborative', 'professional']});
  assert.ok(usd > 0 && usd < 0.01, 'about a tenth of a cent: ' + usd);
});

test('a failed request is reported once and never retried; switched off it makes no call', async () => {
  let calls = 0;
  const reader = createToneTiebreakReader({apiKey: 'k', enabled: true, fetchImpl: async () => { calls++; return {ok: false, status: 500}; }});
  await assert.rejects(reader.choose({jobTitle: 'x', advertText: 'y', candidates: ['professional']}), e => e.code === 'TONE_AI_PROVIDER_FAILED' && /Nothing was retried/.test(e.message));
  assert.equal(calls, 1);
  const off = createToneTiebreakReader({apiKey: 'k', enabled: false, fetchImpl: async () => { calls++; }});
  assert.equal(off.available, false);
  await assert.rejects(off.choose({}), e => e.code === 'TONE_AI_DISABLED');
  assert.equal(calls, 1);
});

test('the client labels match the letter tones', async () => {
  const src = readFileSync(new URL('../../src/interfaces/http/review-page.js', import.meta.url), 'utf8');
  for (const t of LETTER_TONES) assert.ok(src.includes(`${/^[a-z]+$/.test(t.value) ? t.value : `'${t.value}'`}: '${t.label}'`), t.value);
});

test('the panel offers the button only for a close call with the feature on, and shows a saved answer instead', () => {
  const close = adviseLetterTone({jobTitle: 'Delivery Manager', advertText: closeAdvert});
  assert.match(renderToneAdvice(close, 'professional', {available: true, estimateUsd: 0.0012}), /Ask AI to break the tie \(up to \$0\.0012\)/);
  assert.doesNotMatch(renderToneAdvice(close, 'professional', {available: false, estimateUsd: 0.0012}), /data-tone-ai>/);
  const sure = {...close, confidence: 'high'};
  assert.doesNotMatch(renderToneAdvice(sure, 'professional', {available: true, estimateUsd: 0.0012}), /data-tone-ai/);
  const saved = renderToneAdvice(close, 'professional', {available: true, estimateUsd: 0.0012, saved: {tone: 'collaborative', confidence: 'medium', quotes: [{quote: 'cross-functional teams', why: 'teamwork'}], note: 'n', cached: true}});
  assert.match(saved, /AI tie-break: Collaborative leadership/);
  assert.match(saved, /saved answer, no new cost/);
  assert.doesNotMatch(saved, /data-tone-ai>/);
});

async function app(t, {advert, reader}) {
  const store = createSqliteToneDecisionStore({filePath: ':memory:'});
  const review = {formData: {jobTitle: 'Delivery Manager', jobDescriptionText: advert, jobAdvertLink: 'https://www.linkedin.com/jobs/view/1/', advertiserRelationship: 'unknown', organisationName: 'Example'},
    prepared: {jobDescription: {role: 'Delivery Manager'}, coverLetter: {subject: 'Application', plainText: 'Dear x'}, recommendation: {bestCv: {role_code: 'PM'}, ats: {score: 70}}, rankedCvs: []},
    currentDraftPlainText: 'Dear x', currentDraftHtml: '<p>Dear x</p>', currentDraftSubject: 'Application', letterTone: 'warm'};
  const reviews = new Map([['r', review]]);
  const server = createLocalServer({applicationReviewStore: reviews, toneDecisionStore: store, toneTiebreakReader: reader});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); store.close(); });
  const url = 'http://127.0.0.1:' + server.address().port;
  return {url, reviews, store, ask: () => fetch(url + '/api/tone-advice/ai', {method: 'POST', headers: {origin: url, 'content-type': 'application/json'}, body: JSON.stringify({reviewId: 'r'})})};
}

test('asking the AI: one call, checked quotes, saved for the advert; asking again costs nothing; the Letter tone is untouched', async t => {
  const calls = [];
  const reader = {available: true, model: 'm', async choose(input) { calls.push(input); return {tone: 'collaborative', evidence: [{quote: 'cross-functional teams', why: 'teamwork'}], rationale: 'Collaboration is stressed.', model: 'm'}; }};
  const f = await app(t, {advert: closeAdvert, reader});
  const page = await (await fetch(f.url + '/applications/r')).text();
  assert.match(page, /Ask AI to break the tie/);
  const first = await (await f.ask()).json();
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.equal(first.cached, false);
  assert.equal(first.result.tone, 'collaborative');
  assert.deepEqual(first.result.quotes.map(q => q.quote), ['cross-functional teams']);
  assert.deepEqual(Object.keys(calls[0]).sort(), ['advertText', 'candidates', 'jobTitle']);
  const again = await (await f.ask()).json();
  assert.equal(again.cached, true);
  assert.equal(calls.length, 1, 'the saved answer is reused');
  assert.equal(f.reviews.get('r').letterTone, 'warm', 'your tone is unchanged');
  const after = await (await fetch(f.url + '/applications/r')).text();
  assert.match(after, /AI tie-break: Collaborative leadership/);
  assert.doesNotMatch(after, /Ask AI to break the tie/);
});

test('no AI question for a confident suggestion, and a clear message when the feature is off', async t => {
  let calls = 0;
  const reader = {available: true, async choose() { calls++; return {}; }};
  const sure = await app(t, {advert: clearAdvert, reader});
  const r = await sure.ask();
  assert.equal(adviseLetterTone({jobTitle: 'Delivery Manager', advertText: clearAdvert}).confidence, 'high');
  assert.equal(r.status, 409);
  assert.equal((await r.json()).code, 'TONE_AI_NOT_NEEDED');
  const off = await app(t, {advert: closeAdvert, reader: {available: false, async choose() { calls++; }}});
  const o = await off.ask();
  assert.equal(o.status, 503);
  assert.match((await o.json()).error, /Turn on "Tone advisor AI tie-break"/);
  assert.equal(calls, 0);
});

test('tone check notes show beside a proposal but are not quality warnings, so they never block using it', async () => {
  const {renderRefinementPanel} = await import('../../src/interfaces/http/rendering.js');
  const html = renderRefinementPanel({reviewId: 'r1', research: null, letterTone: 'concise', refinementProposal: {proposedDraft: 'Dear x,\n\nI led delivery.\n\nKind regards,\nVijay', warnings: [], toneFlags: ['Tone check (Concise and understated): sentences average 31 words.']}});
  assert.match(html, /data-tone-flags/);
  assert.match(html, /it does not block using this proposal/);
  assert.doesNotMatch(html, /<h3>Warnings<\/h3>/);
});
