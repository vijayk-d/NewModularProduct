import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPortalApplications, createMemoryPortalApplicationsStore} from '../../../src/application/portal-applications/portal-applications.js';
import {createSqliteAdvertRoutesStore, ADVERT_ROUTES_DB} from '../../../src/infrastructure/portal-applications/sqlite-advert-routes-store.js';

const NOW = Date.parse('2026-12-29T12:00:00Z');
function setup(t, options = {}) {
  const advertRoutes = createSqliteAdvertRoutesStore({filePath: ':memory:'}); t.after(() => advertRoutes.close());
  const reviews = {r1: {job: '111'}, r2: {job: '222'}, pasted: {job: ''}};
  const store = createMemoryPortalApplicationsStore();
  return {store, advertRoutes, portals: createPortalApplications({store, advertRoutes, enabled: () => true, now: () => NOW, getReview: id => reviews[id] || null, jobIdOf: r => r?.job || '',
    applications: () => Object.entries(reviews).map(([reviewId, r]) => ({reviewId, jobId: r.job})), ...options})};
}

test('what the reader found shows on the application and in Next steps, without saving anything for it', t => {
  const {portals, store} = setup(t);
  portals.recordAdvertRoute('111', {route: 'portal', url: 'https://jobs.example.test/1'});
  portals.recordAdvertRoute('222', {route: 'none', url: ''});
  const r1 = portals.get('r1');
  assert.deepEqual([r1.route, r1.site, r1.detected, r1.applied], ['portal', 'jobs.example.test', true, false]);
  assert.equal(portals.get('r2').route, 'none');
  assert.deepEqual([portals.get('pasted').route, portals.get('pasted').detected], ['unknown', false]);
  assert.deepEqual([...portals.byReview()].map(([id, r]) => [id, r.route]), [['r1', 'portal'], ['r2', 'none']]);
  assert.equal(store.list().length, 0);
});

test('your first change builds on what was found; after that your own choice wins over any later reading', t => {
  const {portals} = setup(t);
  portals.recordAdvertRoute('111', {route: 'portal', url: 'https://jobs.example.test/1'});
  const ticked = portals.save('r1', {applied: true});
  assert.deepEqual([ticked.route, ticked.url, ticked.applied, ticked.detected], ['portal', 'https://jobs.example.test/1', true, false]);
  portals.save('r1', {route: 'unknown', applied: false});
  portals.recordAdvertRoute('111', {route: 'none', url: ''});
  assert.equal(portals.get('r1').route, 'unknown');
  assert.equal(portals.byReview().get('r1').route, 'unknown');
});

test('nothing is kept when the feature is off, or when the routes database could not open', t => {
  const off = setup(t, {enabled: () => false});
  assert.equal(off.portals.recordAdvertRoute('111', {route: 'portal', url: ''}), null);
  assert.equal(off.advertRoutes.list().length, 0);
  const broken = setup(t, {advertRoutes: null}).portals;
  assert.equal(broken.recordAdvertRoute('111', {route: 'portal', url: ''}), null);
  assert.equal(broken.get('r1').route, 'unknown');
  assert.equal(broken.save('r1', {route: 'portal'}).route, 'portal');
});

test('the new database is registered for release', () => {
  const contract = JSON.parse(readFileSync(new URL('../../../tools/deploy/storage-contract.json', import.meta.url), 'utf8'));
  assert.deepEqual(contract.additiveStores.find(s => s.file === ADVERT_ROUTES_DB)?.tables, ['portal_advert_routes']);
});
