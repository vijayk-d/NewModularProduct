import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createSqliteToneDecisionStore, toneDecision, TONE_DECISIONS_DB} from '../../src/infrastructure/tone-advisor/sqlite-tone-decision-store.js';
import {adviseLetterTone} from '../../src/domain/cover-letter/tone-advisor.js';
import {renderToneAdvice, renderRefinementPanel} from '../../src/interfaces/http/rendering.js';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {inspectApplicationRole} from '../../src/application/application-role-review.js';
import {readFileSync} from 'node:fs';

const advertText = 'Work with engineers on AWS cloud infrastructure, CI/CD pipelines, APIs and microservices, tracked in Jira. ' + Array.from({length: 100}, (_, i) => 'word' + i).join(' ');

test('the tone decisions database is a new additive store in the storage contract', () => {
  const contract = JSON.parse(readFileSync(new URL('../../tools/deploy/storage-contract.json', import.meta.url), 'utf8'));
  const entry = contract.additiveStores.find(s => s.file === TONE_DECISIONS_DB);
  assert.deepEqual(entry.tables, ['tone_decisions', 'tone_ai_tiebreaks', 'tone_reply_categories', 'tone_tuning', 'tone_coin_tosses']);
});

test('a decision records the suggestion and your choice, never the advert or letter text', () => {
  const store = createSqliteToneDecisionStore({filePath: ':memory:'});
  const advice = adviseLetterTone({jobTitle: 'Delivery Manager', advertText});
  store.record(toneDecision({reviewId: 'r1', advice, chosenTone: 'professional', now: 5}));
  store.record(toneDecision({reviewId: 'r1', advice, chosenTone: 'technical', now: 6}));
  const rows = store.forReview('r1');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].suggestedPrimary, 'technical');
  assert.equal(rows[0].followed, false);
  assert.equal(rows[1].followed, true);
  assert.ok(!JSON.stringify(rows).includes('word99'), 'no advert text is stored');
  assert.deepEqual(Object.keys(rows[0].signals[0]).sort(), ['points', 'quotes', 'tone']);
  store.close();
});

test('the panel shows the suggestion as advice only and leaves your Letter tone selected', () => {
  const advice = adviseLetterTone({jobTitle: 'Delivery Manager', advertText});
  const html = renderToneAdvice(advice, 'warm');
  assert.match(html, /Suggested tone: Technical and delivery-focused/);
  assert.match(html, /Your Letter tone is Warm and conversational\. The suggestion is advice only: it does not change your choice\./);
  assert.match(html, /“jira”/i);
  assert.doesNotMatch(html, /<button/, 'no button changes the tone');
  const panel = renderRefinementPanel({reviewId: 'r1', research: null, letterTone: 'warm', toneAdvice: advice});
  assert.match(panel, /<option value="warm" selected>/);
  assert.doesNotMatch(panel, /<option value="technical" selected>/);
  assert.match(panel, /data-tone-advice-primary="technical"/);
});

test('polishing records the suggested and the chosen tone; the tone sent to polishing is yours', async t => {
  const decisions = createSqliteToneDecisionStore({filePath: ':memory:'});
  const body = 'Dear {{firstname}},\n\nI led delivery.\n\nWarm regards,\nVijay DAFAL';
  const formData = {jobTitle: 'Delivery Manager', jobDescriptionText: advertText, jobAdvertLink: 'https://www.linkedin.com/jobs/view/1/', advertiserRelationship: 'unknown', organisationName: 'Example'};
  const review = {formData, prepared: {jobDescription: {role: 'Delivery Manager'}, coverLetter: {subject: 'Application', plainText: body}, recommendation: {bestCv: {role_code: 'PM', role_name: 'Project Manager'}, ats: {score: 70}}, rankedCvs: []},
    currentDraftPlainText: body, currentDraftHtml: '<p>' + body + '</p>', currentDraftSubject: 'Application', selectedCvRoleCode: 'PM'};
  const store = new Map([['r', review]]), requests = [];
  const server = createLocalServer({applicationReviewStore: store, toneDecisionStore: decisions, cvEvidenceLoader: async () => ({selectedCvText: 'Synthetic evidence'}),
    coverLetterRefinementPort: {async refine(v) { requests.push(v); return {proposedDraft: body, warnings: [], highlightPhrases: []}; }}});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); decisions.close(); });
  const url = 'http://127.0.0.1:' + server.address().port;
  const page = await (await fetch(url + '/applications/r')).text();
  assert.match(page, /data-tone-advice-primary="technical"/);
  const version = inspectApplicationRole(store.get('r').formData).version;
  const r = await fetch(url + '/cover-letter-refinement', {method: 'POST', headers: {origin: url}, body: new URLSearchParams({reviewId: 'r', applicationRoleVersion: version, letterTone: 'warm'})});
  assert.equal(r.status, 200, await r.text());
  assert.equal(requests[0].letterTone, 'warm', 'your choice is what polishing uses');
  const [row] = decisions.forReview('r');
  assert.equal(row.suggestedPrimary, 'technical');
  assert.equal(row.chosenTone, 'warm');
  assert.equal(row.followed, false);
  assert.equal(row.action, 'polish');
  const auto = await fetch(url + '/cover-letter-refinement', {method: 'POST', headers: {origin: url}, body: new URLSearchParams({reviewId: 'r', applicationRoleVersion: version, letterTone: 'technical', toneSetBy: 'automation'})});
  assert.equal(auto.status, 200);
  assert.deepEqual(decisions.forReview('r').map(d => [d.chosenTone, d.action]), [['warm', 'polish'], ['technical', 'polish-auto']], 'a tone set by automation is marked');
});
