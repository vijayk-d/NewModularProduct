// The contact bridge tells the JobApp page about each import; the page refreshes its contacts and explains the result.
import test from 'node:test';
import assert from 'node:assert/strict';
import {bridgeImportMessage, attachBridgeImportNotices} from '../../src/interfaces/http/review-page.js';

test('a confirmed import for this application says how many arrived', () => {
  const m = bridgeImportMessage({kind: 'confirmed', imported: 9, duplicates: 3, emailDomain: 'acme.test'}, 'Acme.test');
  assert.equal(m.ok, true);
  assert.match(m.text, /12 contact\(s\) received for acme\.test \(9 new, 3 already stored\)/);
});

test('contacts filed under another domain are named, with the fix', () => {
  const m = bridgeImportMessage({kind: 'confirmed', imported: 5, duplicates: 0, emailDomain: 'old.test'}, 'acme.test');
  assert.equal(m.ok, false);
  assert.match(m.text, /went under old\.test, but this application uses acme\.test/);
});

test('an unconfirmed import says so and keeps the server message', () => {
  const m = bridgeImportMessage({kind: 'unconfirmed', message: 'Request timed out.'}, 'acme.test');
  assert.equal(m.ok, false);
  assert.match(m.text, /not confirmed: Request timed out\./);
});

test('the page shows the message and refreshes once for several tabs finishing together', async () => {
  const listeners = {}, status = {textContent: ''}, refreshed = [], timers = [];
  const doc = {addEventListener: (t, f) => { listeners[t] = f; },
    getElementById: id => (id === 'email-domain-input' ? {value: 'acme.test'} : null),
    querySelectorAll: s => (s === '[data-open-search-tabs-status]' ? [status] : []),
    querySelector: s => (s === '.refresh-imported-contacts-button' ? {dataset: {reviewId: 'r1'}} : null)};
  assert.equal(attachBridgeImportNotices(doc, id => refreshed.push(id), f => timers.push(f)), true);
  const detail = JSON.stringify({kind: 'confirmed', imported: 4, duplicates: 0, emailDomain: 'acme.test'});
  listeners['nmp-contacts-imported']({detail});
  listeners['nmp-contacts-imported']({detail});
  assert.match(status.textContent, /4 contact\(s\) received for acme\.test/);
  assert.equal(timers.length, 1);
  timers[0]();
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(refreshed, ['r1']);
  assert.equal(attachBridgeImportNotices(doc), false);
});
