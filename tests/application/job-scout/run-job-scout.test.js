import test from 'node:test';
import assert from 'node:assert/strict';
import {createJobScout, createMemoryJobScoutStore} from '../../../src/application/job-scout/run-job-scout.js';
import {createFixedAdvertSource, createGmailJobAlertSource, createCareerAlertSource, gmailDate} from '../../../src/application/job-scout/advert-sources.js';
import {createJobScoutDailyTrigger} from '../../../src/application/job-scout/daily-trigger.js';
import {createSqliteJobScoutStore} from '../../../src/infrastructure/job-scout/sqlite-job-scout-store.js';

const CVS = [{roleCode: 'DM', roleName: 'Delivery Manager', statements: ['Delivered agile delivery across five teams, reducing lead time by 30%']}];
const ad = (id, o = {}) => ({sourceKey: 'linkedin:' + id, source: 'linkedin-alert', jobId: id, link: `https://www.linkedin.com/jobs/view/${id}/`, title: 'Delivery Manager', company: 'Org ' + id,
  location: 'Manchester', workPattern: 'hybrid', text: 'Delivery Manager', receivedAt: '2026-12-06T07:00:00Z', ...o});
const NOW = Date.parse('2026-12-06T09:00:00Z');

function scout(extra = {}) {
  const store = extra.store || createMemoryJobScoutStore();
  return {store, scout: createJobScout({store, sources: [createFixedAdvertSource([ad('101'), ad('102', {title: 'Chef', text: 'Chef', company: 'Cafe'})])], loadCvs: async () => CVS, now: () => NOW, ...extra})};
}

test('a manual run collects, scores and lists the shortlist; nothing is applied, drafted or sent', async () => {
  const {scout: s} = scout();
  const r = await s.run({trigger: 'manual'});
  assert.equal(r.status, 'finished');
  assert.deepEqual(r.summary.sources, [{name: 'Fixed adverts', ok: true, found: 2, added: 2}]);
  const v = s.view();
  assert.deepEqual(v.items.map(c => c.jobId), ['101']);
  assert.deepEqual(v.weak.map(c => c.jobId), ['102']);
  assert.match(v.items[0].reason, /matches DM evidence/);
  assert.equal(v.lastRun.trigger, 'manual');
});

test('a second run keeps your decisions and adds only new adverts', async () => {
  const {scout: s} = scout();
  await s.run();
  s.dismiss('linkedin:101');
  const r = await s.run();
  assert.equal(r.summary.added, 0);
  assert.deepEqual(s.view().dismissed.map(c => c.jobId), ['101']);
  s.dismiss('linkedin:101', false);
  assert.deepEqual(s.view().items.map(c => c.jobId), ['101']);
  assert.throws(() => s.dismiss('linkedin:999'), /no longer on the Job Scout list/);
});

test('a failed source is recorded, not retried, and the others still run', async () => {
  let calls = 0;
  const broken = {name: 'Broken', async collect() { calls++; throw new Error('Gmail could not be read.'); }};
  const {scout: s} = scout({sources: [broken, createFixedAdvertSource([ad('201')])]});
  const r = await s.run();
  assert.equal(calls, 1);
  assert.equal(r.status, 'finished-with-problems');
  assert.deepEqual(r.summary.sources[0], {name: 'Broken', ok: false, error: 'Gmail could not be read.'});
  assert.equal(r.summary.added, 1);
});

test('reading starts from the day before the last successful run; a rescore does not move it on', async () => {
  const afters = [];
  const source = {name: 'Spy', async collect({after}) { afters.push(after.toISOString().slice(0, 10)); return {ok: true, adverts: []}; }};
  let now = NOW;
  const s = createJobScout({store: createMemoryJobScoutStore(), sources: [source], now: () => now, lookbackDays: 7});
  await s.run();
  now += 3 * 86400000;
  assert.equal((await s.run({collect: false})).status, 'rescored');
  await s.run();
  assert.deepEqual(afters, ['2026-11-29', '2026-12-05']);
});

test('only one run at a time', async () => {
  let release;
  const slow = {name: 'Slow', collect: () => new Promise(r => { release = () => r({ok: true, adverts: []}); })};
  const s = createJobScout({store: createMemoryJobScoutStore(), sources: [slow], now: () => NOW});
  const first = s.run();
  await new Promise(r => setImmediate(r));
  await assert.rejects(s.run(), /already running/);
  release(); await first;
});

test('an imported advert is marked Imported and rescored on its full description, not set aside as a repeat', async () => {
  const record = {importId: 'imp-1', jobTitle: 'Delivery Manager', jobDescriptionText: 'agile delivery teams lead time', advertiser: {name: 'Org 101'}, location: {text: 'Manchester', workplaceType: 'hybrid'}};
  const past = [{id: 'import:101', kind: 'import', organisationName: 'Org 101', jobTitle: 'Delivery Manager', jobAdvertLink: 'https://www.linkedin.com/jobs/view/101/', jobLocation: 'Manchester'}];
  const {scout: s} = scout({importFor: id => id === '101' ? record : null, past: () => past});
  await s.run();
  s.importOpened('linkedin:101');
  const c = s.view().items.find(x => x.jobId === '101');
  assert.equal(c.status, 'imported');
  assert.equal(c.hasDescription, true);
  assert.match(c.reason, /matches DM evidence 1\/12/);
});

test('an advert you already applied for goes to "Already applied or imported"', async () => {
  const past = [{id: 'r1', kind: 'applied', organisationName: 'Org 101', jobTitle: 'Delivery Manager', jobAdvertLink: 'https://www.linkedin.com/jobs/view/101/', jobLocation: 'Manchester'}];
  const {scout: s} = scout({past: () => past});
  await s.run();
  assert.deepEqual(s.view().seen.map(c => c.jobId), ['101']);
  assert.match(s.view().seen[0].reason, /^Already applied/);
});

test('the AI second opinion: manual only, estimate first, skipped above the limit, one call, never retried', async () => {
  let calls = 0;
  const reviewer = {available: true, model: 'm', estimate: items => ({usd: 0.002 * items.length}), async review(items) { calls++; return {views: items.map(i => ({key: i.key, fit: 'strong', note: 'Close to your DM CV.'})), model: 'm'}; }};
  const {scout: s} = scout({reviewer});
  await assert.rejects(s.run({trigger: 'daily', ai: {maxUsd: 1}}), /only when you start Job Scout yourself/);
  await assert.rejects(s.run({ai: {maxUsd: 5}}), /between \$0 and \$1/);
  const skipped = await s.run({ai: {maxUsd: 0}});
  assert.equal(skipped.summary.ai.status, 'skipped'); assert.equal(calls, 0);
  const done = await s.run({ai: {maxUsd: 0.5}});
  assert.equal(done.summary.ai.status, 'done'); assert.equal(calls, 1);
  assert.equal(s.view().items[0].aiView.note, 'Close to your DM CV.');
  const failing = {...reviewer, async review() { calls++; throw new Error('Refused.'); }};
  const {scout: s2} = scout({reviewer: failing});
  const r = await s2.run({ai: {maxUsd: 0.5}});
  assert.equal(r.summary.ai.status, 'failed'); assert.match(r.summary.ai.message, /Not retried/); assert.equal(calls, 2);
  assert.deepEqual(s2.aiEstimate().available, true);
});

test('the daily tick runs once per day after the time, and a failed day is not retried', async () => {
  let now = new Date(2026, 11, 6, 7, 0).getTime(), calls = 0;
  const source = {name: 'Count', async collect() { calls++; return calls === 1 ? {ok: false, error: 'down'} : {ok: true, adverts: []}; }};
  const s = createJobScout({store: createMemoryJobScoutStore(), sources: [source], now: () => now, dailyTime: '07:30'});
  assert.equal((await s.dailyTick()).reason, 'before-time');
  now = new Date(2026, 11, 6, 7, 45).getTime();
  const first = await s.dailyTick();
  assert.equal(first.ran, true); assert.equal(first.status, 'finished-with-problems');
  now = new Date(2026, 11, 6, 12, 0).getTime();
  assert.equal((await s.dailyTick()).reason, 'already-ran-today');
  now = new Date(2026, 11, 7, 7, 31).getTime();
  assert.equal((await s.dailyTick()).ran, true);
  assert.equal(calls, 2);
});

test('the daily trigger checks on a timer and stops cleanly', async () => {
  const timers = {set: [], setTimeout(fn, ms) { this.set.push(['timeout', ms]); return {unref() {}}; }, setInterval(fn, ms) { this.set.push(['interval', ms]); this.fn = fn; return {unref() {}}; }, clearTimeout() {}, clearInterval() {}};
  let ticks = 0;
  const t = createJobScoutDailyTrigger({scout: {async dailyTick() { ticks++; return {ran: false}; }}, timers});
  t.start(); t.start();
  assert.deepEqual(timers.set, [['timeout', 60000], ['interval', 900000]]);
  await timers.fn();
  assert.equal(ticks, 1);
  t.stop(); assert.equal(t.started, false);
});

test('the Gmail source turns alert emails into adverts and reports read failures without retrying', async () => {
  const requests = [];
  const read = async args => { requests.push(args); return {ok: true, alerts: [{messageId: 'm1', internalDate: NOW, text: 'Delivery Manager\nExample Ltd\nLeeds (Hybrid)\nView job: https://www.linkedin.com/comm/jobs/view/4012345678/?x=1'}]}; };
  const r = await createGmailJobAlertSource({read, expectedAddress: 'me@example.test'}).collect({after: new Date(Date.UTC(2026, 11, 1))});
  assert.deepEqual(requests, [{after: '2026/12/01', expectedAddress: 'me@example.test'}]);
  assert.equal(r.adverts[0].sourceKey, 'linkedin:4012345678');
  assert.equal(r.adverts[0].workPattern, 'hybrid');
  const failed = await createGmailJobAlertSource({read: async () => ({ok: false, code: 'SCOPE_MISSING', error: 'No read access.'}), expectedAddress: 'me@example.test'}).collect({after: new Date()});
  assert.deepEqual(failed, {ok: false, code: 'SCOPE_MISSING', error: 'No read access.'});
  assert.equal((await createGmailJobAlertSource({read, expectedAddress: ''}).collect({after: new Date()})).code, 'GMAIL_NOT_CONFIGURED');
  assert.equal(gmailDate(new Date(Date.UTC(2026, 0, 5))), '2026/01/05');
});

test('the Career Alert source asks the worker for its own board and keys cards on organisation, title and location', async () => {
  const calls = [];
  const text = 'TOP MATCH\nPortfolio Manager\nOutsource - London | Hybrid Working\nhttps://click.careeralert.co.uk/campaign/clicked/T1';
  const src = createCareerAlertSource({expectedAddress: 'me@example.test', read: async args => { calls.push(args); return {ok: true, alerts: [{internalDate: String(NOW), text}, {internalDate: String(NOW), text}]}; }});
  assert.equal(src.board, 'careeralert');
  const r = await src.collect({after: new Date(NOW)});
  assert.deepEqual(calls, [{after: gmailDate(new Date(NOW)), expectedAddress: 'me@example.test', source: 'careeralert'}]);
  assert.equal(r.adverts.length, 1, 'the same job in two emails of one run is listed once');
  assert.deepEqual({key: r.adverts[0].sourceKey, source: r.adverts[0].source, jobId: r.adverts[0].jobId, workPattern: r.adverts[0].workPattern},
    {key: 'careeralert:outsource|portfolio-manager|london', source: 'careeralert-alert', jobId: '', workPattern: 'hybrid'});
  assert.equal((await createCareerAlertSource({read: async () => ({ok: false, code: 'SCOPE_MISSING', error: 'Re-authorise Gmail.'}), expectedAddress: 'me@example.test'}).collect({after: new Date(NOW)})).code, 'SCOPE_MISSING');
  assert.equal((await createCareerAlertSource({read: async () => assert.fail('not called')}).collect({after: new Date(NOW)})).code, 'GMAIL_NOT_CONFIGURED');
});

test('a board is read only when ticked, and a job already listed from another board is noted on that card', async () => {
  const career = (id, o = {}) => ad(id, {sourceKey: 'careeralert:' + id, source: 'careeralert-alert', jobId: '', link: 'https://click.careeralert.co.uk/campaign/clicked/' + id, ...o});
  const linkedin = createFixedAdvertSource([ad('201', {company: 'Acme Ltd'})], {name: 'LinkedIn'});
  const board = createFixedAdvertSource([career('c1', {company: 'acme'}), career('c2', {company: 'Beta'})], {name: 'Career Alert', board: 'careeralert'});
  const {store, scout: s} = scout({sources: [linkedin, board]});
  let r = await s.run({trigger: 'manual'});
  assert.deepEqual(r.summary.sources.map(x => x.name), ['LinkedIn'], 'an unticked board is not read');
  assert.deepEqual(s.view().boards, [{id: 'careeralert', label: 'Career Alert', sender: 'alerts@careeralert.co.uk'}]);
  s.setPreferences({...store.preferences(), boards: ['careeralert']});
  r = await s.run({trigger: 'manual'});
  assert.deepEqual(r.summary.sources.find(x => x.name === 'Career Alert'), {name: 'Career Alert', ok: true, found: 2, added: 1});
  assert.equal(store.candidate('careeralert:c1'), null, 'the Acme job is already listed from LinkedIn');
  assert.deepEqual(store.candidate('linkedin:201').alsoOn, [{source: 'careeralert-alert', link: 'https://click.careeralert.co.uk/campaign/clicked/c1'}]);
  assert.ok(store.candidate('careeralert:c2'));
  await s.run({trigger: 'manual'});
  assert.equal(store.candidate('linkedin:201').alsoOn.length, 1, 'noted once');
  s.setPreferences({places: 'Leeds'});
  assert.deepEqual(store.preferences().boards, ['careeralert'], 'a form without board ticks keeps them');
  s.setPreferences({places: 'Leeds', boards: []});
  assert.deepEqual(store.preferences().boards, []);
});

test('the SQLite store keeps candidates, runs and preferences in its own tables', async () => {
  const store = createSqliteJobScoutStore({filePath: ':memory:'});
  try {
    const {scout: s} = scout({store});
    await s.run();
    s.setPreferences({places: 'Manchester', minScore: 30});
    assert.deepEqual(store.preferences().places, ['Manchester']);
    assert.equal(store.candidates().length, 2);
    assert.equal(store.lastRun({status: 'finished'}).trigger, 'manual');
    assert.equal(store.runs(5).length, 1);
    s.dismiss('linkedin:101');
    assert.equal(store.candidate('linkedin:101').status, 'dismissed');
  } finally { store.close(); }
});
