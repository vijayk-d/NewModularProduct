import test from 'node:test';import assert from 'node:assert/strict';
import {SECTION_COUNTS, withCount} from '../../src/interfaces/http/workspace-review-v2.js';

// A minimal page: selectors answer from a fixed map.
const page = map => ({querySelector: s => (map[s] || [])[0] || null, querySelectorAll: s => map[s] || []});
const box = value => ({value});

test('the Outreach rail labels carry the count in brackets, and stay plain without one', () => {
  assert.equal(withCount('Organisation contacts', 19), 'Organisation contacts (19)');
  assert.equal(withCount('Organisation contacts', 0), 'Organisation contacts (0)');
  assert.equal(withCount('Organisation contacts', null), 'Organisation contacts');
  assert.equal(withCount('Outreach queue', NaN), 'Outreach queue');
});

test('organisation contacts count people, not one row per email candidate', () => {
  const rows = [{dataset: {contactId: 'a'}}, {dataset: {contactId: 'a'}}, {dataset: {contactId: 'b'}}, {dataset: {clientKey: 'k1'}}];
  assert.equal(SECTION_COUNTS.organisation(page({'.organisation-contact-summary-body': [{rows}]})), 3);
  assert.equal(SECTION_COUNTS.organisation(page({})), null);
});

test('linked and available contacts are counted together, each contact once', () => {
  const doc = page({
    '.linked-imported-contacts-body,.available-imported-contacts-body': [{}],
    '.linked-imported-contacts-body input[type="checkbox"],.available-imported-contacts-body input[type="checkbox"]': [box('1'), box('2'), box('2'), box('')]
  });
  assert.equal(SECTION_COUNTS.contacts(doc), 2);
  assert.equal(SECTION_COUNTS.contacts(page({})), null);
});

test('the queue shows its total across pages once it has loaded', () => {
  assert.equal(SECTION_COUNTS.queue(page({'.outreach-queue-section': [{dataset: {queueTotal: '42'}}]})), 42);
  assert.equal(SECTION_COUNTS.queue(page({'.outreach-queue-section': [{dataset: {}}]})), null);
});
