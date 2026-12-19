import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {createFixedAdvertSource} from '../../src/application/job-scout/advert-sources.js';
import {createJobScoutReviewer, estimateScoutRequest, buildScoutApiRequest} from '../../src/infrastructure/refinement/perplexity-job-scout-adapter.js';
import {FEATURES, describeFeatures} from '../../src/config/feature-toggles.js';
import {renderShell} from '../../src/interfaces/http/app-shell.js';

const ad = (id, title = 'Delivery Manager') => ({sourceKey: 'linkedin:' + id, source: 'linkedin-alert', jobId: id, link: `https://www.linkedin.com/jobs/view/${id}/`, title, company: 'Org ' + id,
  location: 'Manchester', workPattern: 'hybrid', text: title, receivedAt: new Date().toISOString()});

async function server(options = {}) {
  const s = createLocalServer({jobScoutSources: [createFixedAdvertSource([ad('301'), ad('302', 'Chef <b>')])], jobScoutCvs: async () => [{roleCode: 'DM', roleName: 'Delivery Manager', statements: ['Delivered agile delivery for teams']}],
    jobScoutEnabled: () => ({scout: true, daily: false}), ...options});
  s.listen(0, '127.0.0.1'); await once(s, 'listening');
  const base = 'http://127.0.0.1:' + s.address().port;
  const post = (p, body) => fetch(base + p, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
  return {s, base, post, close: () => new Promise(r => { s.closeAllConnections(); s.close(r); })};
}

test('the Job Scout page runs, ranks, dismisses and notes imports through the local API', async () => {
  const {base, post, close} = await server();
  try {
    let page = await (await fetch(base + '/job-scout')).text();
    assert.match(page, /<h1>Job Scout<\/h1>/);
    assert.match(page, /Job Scout has not run yet/);
    const run = await (await post('/api/job-scout/run', {})).json();
    assert.equal(run.ok, true); assert.equal(run.summary.added, 2);
    page = await (await fetch(base + '/job-scout')).text();
    assert.match(page, /data-candidate="linkedin:301"/);
    assert.match(page, /data-import="linkedin:301"/);
    assert.match(page, /Chef &lt;b&gt;/, 'advert text is escaped');
    assert.ok(!page.includes('Chef <b>'));
    assert.equal((await (await post('/api/job-scout/import-opened', {key: 'linkedin:301'})).json()).candidate.status, 'import-opened');
    assert.equal((await (await post('/api/job-scout/dismiss', {key: 'linkedin:302'})).json()).candidate.status, 'dismissed');
    assert.equal((await post('/api/job-scout/dismiss', {key: 'nope'})).status, 404);
    const prefs = await (await post('/api/job-scout/preferences', {places: 'Leeds', minScore: 10})).json();
    assert.deepEqual(prefs.preferences.places, ['Leeds']);
    const view = await (await fetch(base + '/api/job-scout')).json();
    assert.deepEqual(view.dismissed.map(c => c.jobId), ['302']);
    assert.equal((await fetch(base + '/job-scout-client.js')).headers.get('content-type'), 'text/javascript; charset=utf-8');
  } finally { await close(); }
});

test('the status filter shows New, Import opened or Already imported adverts, with counts', async () => {
  const {base, post, close} = await server({jobScoutSources: [createFixedAdvertSource([ad('301'), ad('303', 'Senior Delivery Manager'), ad('302', 'Chef')])]});
  try {
    await post('/api/job-scout/run', {});
    await post('/api/job-scout/import-opened', {key: 'linkedin:303'});
    const keys = page => [...page.matchAll(/data-candidate="([^"]+)"/g)].map(m => m[1]).sort();
    const all = await (await fetch(base + '/job-scout')).text();
    assert.deepEqual(keys(all), ['linkedin:301', 'linkedin:302', 'linkedin:303']);
    assert.match(all, /data-filter="all" aria-current="true">All \(3\)/);
    assert.match(all, /data-filter="new"[^>]*>New \(2\)/);
    assert.match(all, /data-filter="opened"[^>]*>Import opened \(1\)/);
    assert.match(all, /data-filter="imported"[^>]*>Already imported or applied \(0\)/);
    assert.deepEqual(keys(await (await fetch(base + '/job-scout?status=new')).text()), ['linkedin:301', 'linkedin:302']);
    assert.deepEqual(keys(await (await fetch(base + '/job-scout?status=opened')).text()), ['linkedin:303']);
    const none = await (await fetch(base + '/job-scout?status=imported')).text();
    assert.deepEqual(keys(none), []);
    assert.match(none, /No shortlisted adverts match this filter\. Showing only: Already imported or applied\./);
    assert.match(await (await fetch(base + '/job-scout?status=<x>')).text(), /data-filter="all" aria-current="true"/, 'an unknown filter shows everything');
  } finally { await close(); }
});

test('reading alerts needs the toggle; rescoring works without it; cross-site calls are refused', async () => {
  const {base, post, close} = await server({jobScoutEnabled: () => ({scout: false, daily: false})});
  try {
    assert.match(await (await fetch(base + '/job-scout')).text(), /data-scout-off/);
    const r = await post('/api/job-scout/run', {});
    assert.equal(r.status, 409); assert.match((await r.json()).error, /Feature toggles/);
    assert.equal((await (await post('/api/job-scout/run', {rescoreOnly: true})).json()).status, 'rescored');
    const cross = await fetch(base + '/api/job-scout/run', {method: 'POST', headers: {'content-type': 'application/json', origin: 'https://evil.test'}, body: '{}'});
    assert.equal(cross.status, 403);
    assert.equal((await fetch(base + '/api/job-scout/run', {method: 'POST', headers: {'content-type': 'text/plain'}, body: '{}'})).status, 415);
  } finally { await close(); }
});

test('the AI reviewer sends only advert card facts and role names, estimates first, and is off without a key', async () => {
  const adverts = [{key: 'linkedin:1', title: 'Delivery Manager', company: 'Org', location: 'Leeds', workPattern: 'hybrid', text: 'SECRET advert body', reason: 'x'}];
  const body = JSON.stringify(buildScoutApiRequest(adverts, ['Delivery Manager']));
  assert.ok(!body.includes('SECRET'));
  assert.ok(estimateScoutRequest(adverts, ['Delivery Manager']).usd > 0);
  assert.equal(createJobScoutReviewer({apiKey: '', enabled: true}).available, false);
  let calls = 0;
  const fetchImpl = async () => { calls++; return {ok: true, json: async () => ({status: 'completed', output_parsed: {views: [{key: 'linkedin:1', fit: 'strong', note: 'Close match.'}, {key: 'other', fit: 'strong', note: 'x'}]}})}; };
  const r = await createJobScoutReviewer({apiKey: 'k', enabled: true, roles: () => ['Delivery Manager'], fetchImpl}).review(adverts);
  assert.deepEqual(r.views, [{key: 'linkedin:1', fit: 'strong', note: 'Close match.'}]);
  const refused = createJobScoutReviewer({apiKey: 'k', enabled: true, fetchImpl: async () => { calls++; return {ok: false, status: 500}; }});
  await assert.rejects(refused.review(adverts), /HTTP 500/);
  assert.equal(calls, 2, 'one call each, never retried');
});

test('the Job Scout toggles are off by default and depend on Gmail', () => {
  const ids = Object.fromEntries(FEATURES.map(f => [f.id, f]));
  assert.deepEqual(ids['job-scout'].requires, ['gmail']);
  assert.deepEqual(ids['job-scout-daily'].requires, ['job-scout']);
  assert.equal(ids['job-scout-ai'].risk, 'paid-api');
  const d = describeFeatures({NMP_ENV: 'development'}, {file: 'Z:/does-not-exist/features.json'});
  for (const id of ['job-scout', 'job-scout-daily', 'job-scout-ai', 'job-scout-more-boards']) assert.equal(d.features.find(f => f.id === id).effective, false);
  assert.deepEqual(ids['job-scout-more-boards'].requires, ['job-scout']);
  assert.equal(ids['job-scout-more-boards'].risk, 'mailbox');
});

test('with a second board, preferences show its tick box, cards name their board and say how to import', async () => {
  const career = {...ad('c9', 'Delivery Manager'), sourceKey: 'careeralert:c9', source: 'careeralert-alert', jobId: '', company: 'Org 301', link: 'https://click.careeralert.co.uk/campaign/clicked/c9'};
  const extra = {...ad('c8', 'Programme Manager'), sourceKey: 'careeralert:c8', source: 'careeralert-alert', jobId: '', company: 'Beta', link: 'https://click.careeralert.co.uk/campaign/clicked/c8'};
  const {base, post, close} = await server({jobScoutSources: [createFixedAdvertSource([ad('301')], {name: 'LinkedIn'}), createFixedAdvertSource([career, extra], {name: 'Career Alert', board: 'careeralert'})]});
  try {
    let page = await (await fetch(base + '/job-scout')).text();
    assert.match(page, /<fieldset data-boards><legend>Also read job alerts from<\/legend><label><input type="checkbox" name="board" value="careeralert"> Career Alert/);
    assert.equal((await post('/api/job-scout/preferences', {places: '', boards: ['careeralert']})).status, 200);
    assert.equal((await post('/api/job-scout/run', {})).status, 200);
    page = await (await fetch(base + '/job-scout')).text();
    assert.match(page, /value="careeralert" checked/);
    assert.match(page, /From a LinkedIn job alert[^<]*\. Also in <a href="https:\/\/click\.careeralert\.co\.uk\/campaign\/clicked\/c9"[^>]*>a Career Alert email<\/a>/);
    assert.match(page, /data-candidate="careeralert:c8"[\s\S]*?From a Career Alert email/);
    assert.match(page, /data-import="careeralert:c8" data-paste-import>Import/);
    assert.doesNotMatch(page, /data-import="linkedin:301" data-paste-import/);
  } finally { await close(); }
  const plain = await server();
  try { assert.doesNotMatch(await (await fetch(plain.base + '/job-scout')).text(), /data-boards/, 'no boards wired, no tick boxes'); } finally { await plain.close(); }
});

test('the menu has a Job Scout link', () => {
  assert.match(renderShell('/job-scout', {NMP_ENV: 'development'}), /href="\/job-scout"[^>]*aria-current="page"/);
});
