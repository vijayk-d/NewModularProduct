import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {createSqliteToneDecisionStore} from '../../src/infrastructure/tone-advisor/sqlite-tone-decision-store.js';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {NAV_GROUPS} from '../../src/interfaces/http/app-shell.js';

const ago = d => new Date(Date.now() - d * 864e5).toISOString();
const rows = [
  {reviewId: 'old1', organisation: 'Acme', jobTitle: 'Delivery Manager', letterTone: 'executive', advertiserRelationship: 'recruitment-intermediary', appliedAt: ago(40), outcome: 'rejected'},
  {reviewId: 'new1', organisation: 'Beta', jobTitle: 'Scrum Master', letterTone: 'warm', advertiserRelationship: 'direct-employer', appliedAt: ago(5), outcome: ''},
  {reviewId: 'none', organisation: 'Gamma', jobTitle: 'Coach', letterTone: 'concise', appliedAt: '', outcome: ''}
];

async function start(t, store = createSqliteToneDecisionStore({filePath: ':memory:'})) {
  const snapshot = {read: () => ({rows, builtAt: Date.now()}), schedule() {}, status: () => ({})};
  const server = createLocalServer({insightsSnapshot: snapshot, toneDecisionStore: store, recruiterContactStore: {async listAll() { return []; }, async listByReview() { return []; }},
    outreachRepository: {list: () => [], listDraftOperations: () => [], listSendAttempts: () => [], listSentEmails: () => []}});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); store.close(); });
  return {base: 'http://127.0.0.1:' + server.address().port, store};
}
const post = (base, fields, headers = {}) => fetch(base + '/insights/tone/confirm', {method: 'POST', redirect: 'manual',
  headers: {'content-type': 'application/x-www-form-urlencoded', origin: base, ...headers}, body: new URLSearchParams(fields).toString()});

test('the page shows the warning, asks you to confirm mature applications and lists the waiting ones', async t => {
  const {base} = await start(t);
  const html = await (await fetch(base + '/insights/tone')).text();
  assert.match(html, /data-tone-warning/);
  assert.match(html, /never changes your Letter tone/);
  assert.match(html, /data-tone-item="old1" data-status="to-confirm"/);
  assert.match(html, /Check whether the rejection was automated/);
  assert.match(html, /<option value="personal_rejection" selected>/);
  assert.doesNotMatch(html, /data-tone-item="new1"/);
  assert.match(html, /Beta: 23 days left/);
  assert.doesNotMatch(html, /Gamma/);
  assert.match(html, /0 applications scored, 1 to confirm, 1 still within 28 days/);
});

test('confirming saves your category in the tone store, and it then counts in the results', async t => {
  const {base, store} = await start(t);
  const res = await post(base, {reviewId: 'old1', category: 'automated_rejection'});
  assert.equal(res.status, 303);
  assert.match(res.headers.get('location'), /^\/insights\/tone\?saved=automated_rejection#r-old1$/);
  assert.deepEqual(store.categories().map(({reviewId, category, basedOn, rulesVersion}) => ({reviewId, category, basedOn, rulesVersion})),
    [{reviewId: 'old1', category: 'automated_rejection', basedOn: 'rejected', rulesVersion: 'tone-outcomes-v1'}]);
  const json = await (await fetch(base + '/api/insights/tone')).json();
  assert.equal(json.report.scored, 1);
  assert.equal(json.report.strata.find(s => s.id === 'agency').families.find(f => f.id === 'leadership').n, 1);
  assert.match(await (await fetch(base + '/insights/tone?saved=automated_rejection')).text(), /Saved: Automated rejection/);
  assert.equal((await post(base, {reviewId: 'old1', category: 'interview'})).status, 303, 'you can change it');
  assert.equal(store.categories()[0].category, 'interview');
});

test('it refuses unknown categories, unready or unknown applications and cross-site posts, and changes nothing', async t => {
  const {base, store} = await start(t);
  assert.equal((await post(base, {reviewId: 'old1', category: 'great'})).status, 400);
  assert.equal((await post(base, {reviewId: 'new1', category: 'silence'})).status, 409);
  assert.equal((await post(base, {reviewId: 'missing', category: 'silence'})).status, 404);
  assert.equal((await post(base, {reviewId: 'old1', category: 'silence'}, {origin: 'https://evil.example'})).status, 403);
  assert.equal((await fetch(base + '/insights/tone/confirm', {method: 'POST', headers: {'content-type': 'application/json', origin: base}, body: '{}'})).status, 415);
  assert.deepEqual(store.categories(), []);
});

test('outside development the browser posts the form with Origin null: accepted only when it marks the request same-origin', async t => {
  const {base, store} = await start(t);
  assert.equal((await post(base, {reviewId: 'old1', category: 'silence'}, {origin: 'null'})).status, 403, 'null origin without the browser marker');
  assert.equal((await post(base, {reviewId: 'old1', category: 'silence'}, {origin: 'null', 'sec-fetch-site': 'cross-site'})).status, 403);
  assert.equal((await post(base, {reviewId: 'old1', category: 'silence'}, {origin: base, 'sec-fetch-site': 'same-site'})).status, 403);
  assert.deepEqual(store.categories(), []);
  assert.equal((await post(base, {reviewId: 'old1', category: 'silence'}, {origin: 'null', 'sec-fetch-site': 'same-origin'})).status, 303);
  assert.equal(store.categories()[0].category, 'silence');
});

test('the page is in the Insights menu and the new table is in the storage contract', () => {
  assert.ok(NAV_GROUPS.find(g => g.label === 'Insights').items.some(i => i.href === '/insights/tone'));
  const contract = JSON.parse(readFileSync(new URL('../../tools/deploy/storage-contract.json', import.meta.url), 'utf8'));
  assert.deepEqual(contract.additiveStores.find(s => s.file === 'tone-decisions-v1.db').tables, ['tone_decisions', 'tone_ai_tiebreaks', 'tone_reply_categories', 'tone_tuning', 'tone_coin_tosses']);
});
