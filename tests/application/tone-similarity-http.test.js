import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createSqliteToneDecisionStore} from '../../src/infrastructure/tone-advisor/sqlite-tone-decision-store.js';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {FEATURES} from '../../src/config/feature-toggles.js';
import {examples} from '../fixtures/tone-similarity-examples.js';

const filler = 'the role and the team will be with you and our '.repeat(10);

async function app(t, {enabled}) {
  const store = createSqliteToneDecisionStore({filePath: ':memory:'}), reviews = new Map();
  for (const e of examples(12)) {
    reviews.set(e.reviewId, {formData: {jobTitle: 'Role ' + e.reviewId, organisationName: 'Org ' + e.reviewId, jobDescriptionText: e.text}, letterTone: e.tone});
    store.record({reviewId: e.reviewId, advisorVersion: 'tone-advisor-v1', suggestedPrimary: e.suggested, confidence: 'high', chosenTone: e.tone, followed: e.tone === e.suggested, signals: []});
  }
  reviews.set('r', {formData: {jobTitle: 'Platform Delivery Manager', jobDescriptionText: 'Own kubernetes, terraform, observability and microservices pipelines. ' + filler, jobAdvertLink: 'https://www.linkedin.com/jobs/view/1/', advertiserRelationship: 'unknown', organisationName: 'Example'},
    prepared: {jobDescription: {role: 'Delivery Manager'}, coverLetter: {subject: 'Application', plainText: 'Dear x'}, recommendation: {bestCv: {role_code: 'PM'}, ats: {score: 70}}, rankedCvs: []},
    currentDraftPlainText: 'Dear x', currentDraftHtml: '<p>Dear x</p>', currentDraftSubject: 'Application', letterTone: 'professional'});
  const server = createLocalServer({applicationReviewStore: reviews, toneDecisionStore: store, insightsSnapshot: {read: () => ({rows: [], builtAt: Date.now()}), schedule() {}, status: () => ({})},
    toneSimilarityEnabled: () => enabled});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); store.close(); });
  return {url: 'http://127.0.0.1:' + server.address().port, reviews};
}

test('switched off, the suggestion uses the rules only, and Tone tuning still shows the check', async t => {
  const f = await app(t, {enabled: false});
  const page = await (await fetch(f.url + '/applications/r')).text();
  assert.doesNotMatch(page, /Adverts like this one: you chose/);
  assert.doesNotMatch(page, /tone-advisor-v1\+s/);
  const tuning = await (await fetch(f.url + '/insights/tone/tuning')).text();
  assert.match(tuning, /data-similarity-state="off"/);
  assert.match(tuning, /Checked on your 24 earlier applications/);
});

test('switched on, the review page includes the tone you chose for similar adverts, and the Letter tone is unchanged', async t => {
  const f = await app(t, {enabled: true});
  const page = await (await fetch(f.url + '/applications/r')).text();
  assert.match(page, /tone-advisor-v1\+s/);
  assert.match(page, /Adverts like this one: you chose this tone for \d+ of the \d+ most similar earlier applications/);
  assert.match(page, /data-tone-advice-primary="concise"/);
  assert.equal(f.reviews.get('r').letterTone, 'professional');
  assert.match(await (await fetch(f.url + '/insights/tone/tuning')).text(), /data-similarity-state="on"/);
});

test('the signal is a local feature, off by default', () => {
  const x = FEATURES.find(f => f.id === 'tone-similarity');
  assert.deepEqual({env: x.env, risk: x.risk, dev: x.developmentDefault}, {env: 'ENABLE_TONE_SIMILARITY', risk: 'local', dev: undefined});
});
