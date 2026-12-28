import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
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
