import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {createJobImportService, createMemoryJobImportRepository} from '../../src/application/linkedin-job-import.js';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {reviewFixture} from '../fixtures/cv-tailoring-fixtures.js';

async function app(t, options = {}) {
  const server = createLocalServer({applicationReviewStore: reviewFixture(), portalApplicationsEnabled: () => true, ...options});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const base = 'http://127.0.0.1:' + server.address().port;
  return {base, url: base + '/api/reviews/r1/portal-application'};
}
const post = (url, body, headers = {}) => fetch(url, {method: 'POST', headers: {'content-type': 'application/json', ...headers}, body: JSON.stringify(body)});

test('the route, link and tick are saved and read back', async t => {
  const {url} = await app(t);
  const first = await (await fetch(url)).json();
  assert.deepEqual([first.enabled, first.route, first.routes.length], [true, 'unknown', 3]);
  assert.equal((await post(url, {url: 'https://jobs.example.test/1'})).status, 200);
  assert.equal((await post(url, {applied: true})).status, 200);
  const saved = await (await fetch(url)).json();
  assert.deepEqual([saved.route, saved.applied, saved.appliedOn], ['portal', true, saved.today]);
});

test('bad input, other origins and unknown applications are refused with a reason', async t => {
  const {base, url} = await app(t);
  const bad = await post(url, {url: 'http://jobs.example.test'});
  assert.equal(bad.status, 400); assert.match((await bad.json()).error, /start with https/);
  assert.equal((await post(url, {route: 'portal'}, {origin: 'https://evil.example'})).status, 403);
  assert.equal((await fetch(url, {method: 'POST', body: 'x'})).status, 415);
  assert.equal((await post(base + '/api/reviews/missing/portal-application', {route: 'portal'})).status, 404);
});

test('off: the page gets nothing to show and nothing is saved; a database that will not open is reported', async t => {
  const off = await app(t, {portalApplicationsEnabled: () => false});
  assert.deepEqual(await (await fetch(off.url)).json(), {ok: true, enabled: false});
  assert.equal((await post(off.url, {route: 'portal'})).status, 403);
  assert.doesNotMatch(await (await fetch(off.base + '/next-steps')).text(), /data-next-filter/);
  const broken = await app(t, {portalApplicationsStore: null});
  assert.equal((await post(broken.url, {route: 'portal'})).status, 503);
});

test('importing an advert with an apply route: older readers still work, the route reaches the application, and it makes no new advert version', async t => {
  const imports = createJobImportService(createMemoryJobImportRepository()), token = imports.pair(), reviews = reviewFixture();
  const review = reviews.get('r1'); reviews.set('r1', {...review, formData: {...review.formData, jobAdvertLink: 'https://www.linkedin.com/jobs/view/4473232043/'}});
  const {base, url} = await app(t, {applicationReviewStore: reviews, jobImportService: imports});
  const send = extra => post(base + '/api/job-imports', {schemaVersion: 1, source: 'linkedin', requestId: randomUUID(), jobId: '4473232043', jobAdvertLink: 'https://www.linkedin.com/jobs/view/4473232043/',
    jobTitle: 'Delivery Manager', jobDescriptionText: 'About the job\n\nLead delivery.', advertiser: {name: 'Example', linkedinUrl: ''}, location: {text: 'Leicester', workplaceType: 'hybrid', workingPatternText: ''}, jobPosters: [],
    extraction: {readerVersion: '0.5.5', extractedAt: '2026-12-29T11:00:00Z', descriptionStatus: 'unknown'}, ...extra}, {'x-job-import-token': token});
  const old = await (await send({})).json();
  assert.deepEqual([old.ok, old.revision], [true, 1]);
  assert.equal((await (await fetch(url)).json()).route, 'unknown');
  const routed = await (await send({applyRoute: {route: 'portal', url: 'https://jobs.example.test/1'}})).json();
  assert.deepEqual([routed.ok, routed.revision, routed.duplicate], [true, 1, true]);
  assert.equal('applyRoute' in imports.lookup('4473232043'), false);
  const shown = await (await fetch(url)).json();
  assert.deepEqual([shown.route, shown.url, shown.detected], ['portal', 'https://jobs.example.test/1', true]);
  assert.equal((await send({applyRoute: {route: 'guess'}})).status, 400);
  assert.equal((await send({somethingElse: 1})).status, 400);
});
