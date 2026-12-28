import test from 'node:test';
import assert from 'node:assert/strict';
import {createPortalApplications} from '../../../src/application/portal-applications/portal-applications.js';
import {createSqlitePortalApplicationsStore} from '../../../src/infrastructure/portal-applications/sqlite-portal-applications-store.js';
import {createNextStepsService} from '../../../src/application/next-steps.js';
import {nextStepFor} from '../../../src/domain/workflow/next-steps.js';
import {renderNextStepsPage} from '../../../src/interfaces/http/next-steps-http.js';

const NOW = Date.parse('2026-12-28T12:00:00Z');
const ago = d => new Date(NOW - d * 864e5).toISOString();

test('changes are saved per application in their own database and read back', t => {
  const store = createSqlitePortalApplicationsStore({filePath: ':memory:'}); t.after(() => store.close());
  const portals = createPortalApplications({store, getReview: id => id === 'r1' ? {} : null, enabled: () => true, now: () => NOW});
  assert.equal(portals.get('r1').route, 'unknown');
  portals.save('r1', {url: 'https://jobs.example.test/1'});
  portals.save('r1', {applied: true});
  const saved = portals.get('r1');
  assert.deepEqual([saved.route, saved.site, saved.applied, saved.appliedOn], ['portal', 'jobs.example.test', true, '2026-12-28']);
  assert.equal(store.list().length, 1);
  assert.equal(portals.byReview().get('r1').applied, true);
  assert.throws(() => portals.save('gone', {route: 'portal'}), e => e.statusCode === 404);
});

test('switched off it saves nothing; with no database it says so instead of losing ticks', () => {
  const off = createPortalApplications({store: {get() {}, list: () => [{reviewId: 'r1'}], put() { throw new Error('must not save'); }}, getReview: () => ({}), enabled: () => false});
  assert.throws(() => off.save('r1', {route: 'portal'}), e => e.statusCode === 403);
  assert.equal(off.byReview().size, 0);
  const broken = createPortalApplications({store: null, getReview: () => ({}), enabled: () => true});
  assert.throws(() => broken.save('r1', {route: 'portal'}), e => e.statusCode === 503 && /could not open/.test(e.message));
  assert.equal(broken.byReview().size, 0);
});

const step = extra => nextStepFor({review: {id: 'r1', organisation: 'Example', jobTitle: 'PM', updatedAt: ago(1)}, now: NOW, portal: {route: 'portal'}, ...extra});

test('Next steps: email first, then Apply online ahead of the no-reply follow-up, then as before once ticked', () => {
  assert.equal(step({}).action, 'Find contacts and queue the email');
  assert.equal(step({}).applyOnline, undefined);
  for (const d of [0, 9]) {
    const s = step({sent: [{status: 'sent', sentAt: ago(d)}]});
    assert.deepEqual([s.level, s.action, s.href, s.applyOnline], ['amber', 'Apply online', '/applications/r1#portal-application', true]);
  }
  assert.equal(step({sent: [{sentAt: ago(9)}], portal: {route: 'portal', applied: true}}).action, 'Follow up: no reply for 9 days');
  assert.equal(step({sent: [{sentAt: ago(9)}], portal: null}).action, 'Follow up: no reply for 9 days');
});

test('urgent or queued work keeps its place but is still marked as waiting for the online application', () => {
  const reply = step({sent: [{sentAt: ago(2)}], replies: [{status: 'new', fromName: 'Sam'}]});
  assert.deepEqual([reply.level, reply.action, reply.applyOnline], ['red', "Answer Sam's reply", true]);
  const queued = step({sent: [{sentAt: ago(0)}], queue: [{status: 'new'}]});
  assert.deepEqual([queued.action, queued.applyOnline], ['Send 1 queued email', true]);
  assert.equal(step({sent: [{sentAt: ago(2)}], outcome: {outcome: 'rejected', label: 'Rejected'}}).applyOnline, undefined);
});

test('the service and page show the Apply online list, and no filter when the feature is off', () => {
  const service = createNextStepsService({now: () => NOW, reviews: {summaries: () => ({items: ['a', 'b'].map(id => ({id, organisation: 'Org ' + id, updatedAt: ago(1)}))})},
    sentEmails: () => ['a', 'b'].map(reviewId => ({reviewId, status: 'sent', sentAt: ago(1)})), queueItems: () => [{reviewId: 'a', status: 'new'}], portals: () => new Map([['a', {route: 'portal'}]])});
  const all = service.all();
  assert.equal(all.applyOnline, 1);
  const list = renderNextStepsPage(all, {filter: 'apply-online'});
  assert.match(list, /Org a/); assert.doesNotMatch(list, /Org b/);
  assert.match(list, /Apply online \(1\)/);
  assert.match(list, /Also: <a [^>]*href="\/applications\/a#portal-application">apply online<\/a>/);
  assert.match(renderNextStepsPage(all, {filter: 'all'}), /Org b/);
  assert.doesNotMatch(renderNextStepsPage(all), /data-next-filter/);
});
