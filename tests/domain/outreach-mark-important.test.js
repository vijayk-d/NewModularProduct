import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultImportant, importanceState, isImportant} from '../../src/domain/outreach/mark-important.js';

test('ticked by default for recruiters and unknown advertisers, not for a direct employer', () => {
  assert.equal(defaultImportant('recruitment-intermediary'), true);
  assert.equal(defaultImportant('unknown'), true);
  assert.equal(defaultImportant('direct-employer'), false);
  assert.equal(isImportant({advertiserRelationship: 'recruitment-intermediary'}), true);
  assert.equal(isImportant({advertiserRelationship: 'direct-employer'}), false);
  assert.equal(isImportant({jobImportId: 'j1'}), true, 'an imported advert with no relationship is unknown');
  assert.equal(isImportant({}), false, 'a hand-entered advert with no relationship counts as a direct employer');
  assert.equal(isImportant({advertiserRelationship: 'something-else'}), true, 'any other value counts as unknown');
});

test('your choice wins and is kept; without it the default follows the relationship', () => {
  assert.deepEqual(importanceState({advertiserRelationship: 'direct-employer', markAsImportant: true}),
    {relationship: 'direct-employer', chosen: true, important: true, byDefault: false});
  assert.deepEqual(importanceState({advertiserRelationship: 'recruitment-intermediary', markAsImportant: false}),
    {relationship: 'recruitment-intermediary', chosen: true, important: false, byDefault: true});
  assert.equal(importanceState({advertiserRelationship: 'unknown'}).chosen, false);
});
