// Opening the LinkedIn tabs hands this page's email domain to the contact bridge, and saves a domain found by research.
import test from 'node:test';
import assert from 'node:assert/strict';
import {domainForSearchTabs} from '../../src/interfaces/http/review-page.js';

function page(value, manual) {
  const input = {value, dataset: {manual: String(manual)}};
  return {getElementById: id => (id === 'email-domain-input' ? input : null),
    querySelector: s => (s === '.find-email-domain-button' ? {dataset: {reviewId: 'r1'}} : null)};
}

test('a researched (unsaved) domain is sent to the bridge at once and saved for this application', async () => {
  const published = [], saved = [];
  const r = domainForSearchTabs(page(' New-Org.test ', false), v => published.push(v), (id, v) => saved.push([id, v]));
  assert.deepEqual(published, ['new-org.test']);
  await r.saving;
  assert.deepEqual(saved, [['r1', 'new-org.test']]);
});

test('a saved domain is sent to the bridge again (another application may have changed it) but not re-saved', () => {
  const published = [], saved = [];
  const r = domainForSearchTabs(page('acme.test', true), v => published.push(v), (id, v) => saved.push([id, v]));
  assert.deepEqual(published, ['acme.test']);
  assert.equal(r.saving, null);
  assert.deepEqual(saved, []);
});

test('no domain on the page: nothing is sent or saved', () => {
  const published = [];
  assert.deepEqual(domainForSearchTabs(page('', false), v => published.push(v), () => assert.fail('saved')), {published: false, saving: null});
  assert.deepEqual(published, []);
});

test('a failed save does not break opening the tabs', async () => {
  const r = domainForSearchTabs(page('new-org.test', false), () => {}, () => { throw new Error('offline'); });
  assert.equal(await r.saving, null);
});
