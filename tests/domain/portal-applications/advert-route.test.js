import test from 'node:test';
import assert from 'node:assert/strict';
import {advertRoute, mergeAdvertRoute} from '../../../src/domain/portal-applications/advert-route.js';

test('the reader\'s route is checked; an unusable portal address is left out instead of refusing the advert', () => {
  assert.equal(advertRoute(undefined), null, 'an older reader sends none');
  assert.deepEqual(advertRoute({route: 'portal', url: 'https://jobs.example.test/1'}), {route: 'portal', url: 'https://jobs.example.test/1'});
  for (const url of ['http://jobs.example.test/1', 'javascript:alert(1)', 'https://www.linkedin.com/jobs/view/1/', 'https://u:p@jobs.example.test/', 42]) assert.deepEqual(advertRoute({route: 'portal', url}), {route: 'portal', url: ''});
  assert.deepEqual(advertRoute({route: 'none', url: 'https://jobs.example.test/1'}), {route: 'none', url: ''});
  for (const bad of ['portal', [], {}, {route: 'maybe'}, {route: 'portal', extra: 1}]) assert.throws(() => advertRoute(bad), e => e.statusCode === 400 && /latest LinkedIn advert reader/.test(e.message));
});

test('a later reading replaces the earlier one, but never loses what was found', () => {
  const portal = {route: 'portal', url: 'https://jobs.example.test/1'};
  assert.deepEqual(mergeAdvertRoute(portal, {route: 'unknown', url: ''}), portal);
  assert.deepEqual(mergeAdvertRoute(portal, {route: 'portal', url: ''}), portal);
  assert.deepEqual(mergeAdvertRoute(portal, {route: 'none', url: ''}), {route: 'none', url: ''});
  assert.equal(mergeAdvertRoute(null, {route: 'unknown', url: ''}), null);
});
