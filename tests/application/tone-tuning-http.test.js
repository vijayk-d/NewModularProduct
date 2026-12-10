import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createSqliteToneDecisionStore} from '../../src/infrastructure/tone-advisor/sqlite-tone-decision-store.js';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {adviseLetterTone} from '../../src/domain/cover-letter/tone-advisor.js';
import {FEATURES} from '../../src/config/feature-toggles.js';
import {NAV_GROUPS} from '../../src/interfaces/http/app-shell.js';

const filler = n => Array.from({length: n}, (_, i) => 'word' + i).join(' ');
const advert = 'Work with engineers on AWS cloud infrastructure, CI/CD pipelines, APIs and microservices, tracked in Jira. ' + filler(100);

async function app(t, {coinToss = false, random = () => 0.7} = {}) {
  const store = createSqliteToneDecisionStore({filePath: ':memory:'});
  const review = {formData: {jobTitle: 'Delivery Manager', jobDescriptionText: advert, jobAdvertLink: 'https://www.linkedin.com/jobs/view/1/', advertiserRelationship: 'recruitment-intermediary', organisationName: 'Example'},
    prepared: {jobDescription: {role: 'Delivery Manager'}, coverLetter: {subject: 'Application', plainText: 'Dear x'}, recommendation: {bestCv: {role_code: 'PM'}, ats: {score: 70}}, rankedCvs: []},
    currentDraftPlainText: 'Dear x', currentDraftHtml: '<p>Dear x</p>', currentDraftSubject: 'Application', letterTone: 'warm'};
  const reviews = new Map([['r', review]]);
  const rows = Array.from({length: 8}, (_, i) => ({reviewId: 'a' + i, advertiserRelationship: 'recruitment-intermediary'}));
  const base = adviseLetterTone({jobTitle: 'Delivery Manager', advertText: advert, advertiserRelationship: 'recruitment-intermediary'});
  rows.forEach((r, i) => store.record({reviewId: r.reviewId, advisorVersion: 'tone-advisor-v1', suggestedPrimary: base.primary, confidence: 'high', chosenTone: i < 7 ? 'concise' : base.primary, followed: i >= 7, signals: []}));
  const server = createLocalServer({applicationReviewStore: reviews, toneDecisionStore: store, insightsSnapshot: {read: () => ({rows, builtAt: Date.now()}), schedule() {}, status: () => ({})},
    toneCoinTossEnabled: () => coinToss, toneRandom: random});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); store.close(); });
  const url = 'http://127.0.0.1:' + server.address().port;
  const form = (path, fields, headers = {}) => fetch(url + path, {method: 'POST', redirect: 'manual', headers: {'content-type': 'application/x-www-form-urlencoded', origin: url, ...headers}, body: new URLSearchParams(fields).toString()});
  const toss = body => fetch(url + '/api/tone-advice/coin-toss', {method: 'POST', headers: {'content-type': 'application/json', origin: url}, body: JSON.stringify({reviewId: 'r', ...body})});
  return {url, store, reviews, base, form, toss};
}

test('the tuning page proposes from your choices; approving changes the suggestion only, and retiring undoes it', async t => {
  const f = await app(t);
  const page = await (await fetch(f.url + '/insights/tone/tuning')).text();
  assert.match(page, /your Letter tone is never set for you/);
  assert.match(page, /You chose Concise and understated in 7 of 8 such applications/);
  assert.equal(f.store.tuning().length, 0, 'nothing changes before you approve');
  assert.equal((await f.form('/insights/tone/tuning/approve', {contextTone: f.base.primary, stratum: 'agency', toTone: 'warm'})).status, 409, 'only a shown proposal');
  const ok = await f.form('/insights/tone/tuning/approve', {contextTone: f.base.primary, stratum: 'agency', toTone: 'concise'});
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get('location'), '/insights/tone/tuning?done=approved');
  const [adj] = f.store.tuning();
  assert.deepEqual({c: adj.contextTone, s: adj.stratum, to: adj.toTone, n: adj.n, k: adj.k, retired: adj.retiredAt}, {c: f.base.primary, s: 'agency', to: 'concise', n: 8, k: 7, retired: null});
  const after = await (await fetch(f.url + '/insights/tone/tuning?done=approved')).text();
  assert.match(after, /data-tuning-done/);
  assert.match(after, /data-tuning-active="1"/);
  assert.doesNotMatch(after, /data-tuning-proposal=/, 'an approved proposal is not offered again');
  const review = await (await fetch(f.url + '/applications/r')).text();
  assert.match(review, /tone-advisor-v1\+t1/);
  assert.match(review, /Tone tuning<\/a>/);
  assert.equal(f.reviews.get('r').letterTone, 'warm', 'your Letter tone is unchanged');
  assert.equal((await f.form('/insights/tone/tuning/retire', {id: '1'})).status, 303);
  assert.ok(f.store.tuning()[0].retiredAt);
  assert.equal((await f.form('/insights/tone/tuning/retire', {id: '1'})).status, 404);
  assert.doesNotMatch(await (await fetch(f.url + '/applications/r')).text(), /tone-advisor-v1\+t/);
});

test('tuning refuses cross-site posts and changes nothing', async t => {
  const f = await app(t);
  assert.equal((await f.form('/insights/tone/tuning/approve', {contextTone: f.base.primary, stratum: 'agency', toTone: 'concise'}, {origin: 'https://evil.example'})).status, 403);
  assert.deepEqual(f.store.tuning(), []);
});

test('the coin toss is off unless switched on, draws once per application and never changes the Letter tone', async t => {
  const off = await app(t);
  assert.doesNotMatch(await (await fetch(off.url + '/applications/r')).text(), /data-tone-toss/);
  assert.equal((await off.toss({tones: ['warm', 'concise'], notPriority: true})).status, 503);
  let draws = 0;
  const on = await app(t, {coinToss: true, random: () => { draws++; return 0.7; }});
  assert.match(await (await fetch(on.url + '/applications/r')).text(), /Toss the coin/);
  assert.equal((await on.toss({tones: ['warm', 'concise']})).status, 400, 'needs your confirmation');
  const first = await (await on.toss({tones: ['warm', 'concise'], notPriority: true})).json();
  assert.deepEqual({ok: first.ok, tones: first.toss.tones, drawn: first.toss.drawn, repeated: first.repeated}, {ok: true, tones: ['concise', 'warm'], drawn: 'warm', repeated: false});
  const again = await (await on.toss({tones: ['executive', 'technical'], notPriority: true})).json();
  assert.equal(again.repeated, true);
  assert.equal(again.toss.drawn, 'warm', 'no second toss');
  assert.equal(draws, 1);
  const page = await (await fetch(on.url + '/applications/r')).text();
  assert.match(page, /data-tone-toss-drawn="warm"/);
  assert.doesNotMatch(page, /Toss the coin/);
  assert.equal(on.reviews.get('r').letterTone, 'warm');
});

test('the coin toss is a local feature, off by default, and Tone tuning is in the Insights menu', () => {
  const f = FEATURES.find(x => x.id === 'tone-coin-toss');
  assert.deepEqual({env: f.env, risk: f.risk, dev: f.developmentDefault}, {env: 'ENABLE_TONE_COIN_TOSS', risk: 'local', dev: undefined});
  assert.ok(NAV_GROUPS.find(g => g.label === 'Insights').items.some(i => i.href === '/insights/tone/tuning'));
});
