import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createMarkImportantHandler} from '../../src/interfaces/http/mark-important-http.js';
import {createDurableReviewStore, createMemoryReviewRepository} from '../../src/application/durable-review-store.js';

function fixture({enabled = true, relationship = 'direct-employer'} = {}) {
  const store = createDurableReviewStore(createMemoryReviewRepository());
  store.set('r1', {formData: {organisationName: 'Example Data', jobTitle: 'Delivery Lead', advertiserRelationship: relationship}});
  const handler = createMarkImportantHandler({store, enabled: () => enabled,
    sendJson: (res, status, data) => { res.status = status; res.data = data; }, sendText: (res, status, text) => { res.status = status; res.text = text; }});
  const call = async (method, path, body, headers = {}) => {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    req.method = method; req.headers = {host: 'localhost', ...(body === undefined ? {} : {'content-type': 'application/json'}), ...headers};
    const res = {}; const handled = await handler(req, res, new URL('http://localhost' + path)); return {handled, ...res};
  };
  return {store, call};
}

test('the checkbox state follows the advertiser by default, and your choice is saved and kept', async () => {
  const f = fixture();
  const first = await f.call('GET', '/api/reviews/r1/mark-important');
  assert.deepEqual([first.status, first.data.enabled, first.data.important, first.data.chosen], [200, true, false, false], 'a direct employer starts unticked');
  const ticked = await f.call('POST', '/api/reviews/r1/mark-important', {important: true});
  assert.deepEqual([ticked.status, ticked.data.important, ticked.data.chosen], [200, true, true]);
  assert.equal(f.store.get('r1').formData.markAsImportant, true);
  assert.equal(f.store.get('r1').formData.organisationName, 'Example Data', 'nothing else changes');
  const reset = await f.call('POST', '/api/reviews/r1/mark-important', {important: null});
  assert.deepEqual([reset.data.important, reset.data.chosen], [false, false]);
  assert.equal('markAsImportant' in f.store.get('r1').formData, false);
  const recruiter = fixture({relationship: 'recruitment-intermediary'});
  assert.equal((await recruiter.call('GET', '/api/reviews/r1/mark-important')).data.important, true, 'a recruiter starts ticked');
});

test('switched off, wrong input, another site or a missing application are refused; the script is served', async () => {
  const off = fixture({enabled: false});
  assert.equal((await off.call('GET', '/api/reviews/r1/mark-important')).data.enabled, false);
  const refused = await off.call('POST', '/api/reviews/r1/mark-important', {important: true});
  assert.equal(refused.status, 403);
  assert.match(refused.data.error, /Settings > Features/);
  const f = fixture();
  assert.equal((await f.call('POST', '/api/reviews/r1/mark-important', {important: 'yes'})).status, 400);
  assert.equal((await f.call('POST', '/api/reviews/r1/mark-important', {important: true, other: 1})).status, 400);
  assert.equal((await f.call('POST', '/api/reviews/r1/mark-important', {important: true}, {origin: 'https://evil.example'})).status, 403);
  assert.equal((await f.call('GET', '/api/reviews/nope/mark-important')).status, 404);
  const script = await f.call('GET', '/mark-important-controls.js');
  assert.match(script.text, /attachMarkImportantControls/);
  assert.equal((await f.call('GET', '/api/reviews/r1/keywords')).handled, false);
});
