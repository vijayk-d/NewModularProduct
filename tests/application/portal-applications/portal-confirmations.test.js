import test from 'node:test';
import assert from 'node:assert/strict';
import {createPortalApplications, createMemoryPortalApplicationsStore} from '../../../src/application/portal-applications/portal-applications.js';
import {createPortalConfirmations} from '../../../src/application/portal-applications/portal-confirmations.js';
import {portalSummary} from '../../../src/interfaces/http/portal-applications-client.js';
import {EMAILS, APPLICATIONS} from '../../fixtures/portal-confirmation-emails.js';

const NOW = Date.parse('2026-12-29T12:00:00Z');
function setup(options = {}) {
  const store = createMemoryPortalApplicationsStore(), calls = [];
  const portals = createPortalApplications({store, enabled: () => true, now: () => NOW, getReview: id => APPLICATIONS.find(a => a.reviewId === id) || null});
  for (const a of APPLICATIONS) portals.save(a.reviewId, {route: 'portal'});
  const read = async args => { calls.push(args); return {ok: true, emails: options.emails || Object.values(EMAILS), complete: true}; };
  return {store, portals, calls, confirmations: createPortalConfirmations({read, portals, enabled: () => true, mailbox: 'me@example.test', now: () => NOW,
    applications: () => APPLICATIONS.map(({reviewId, organisation, jobTitle, createdAt}) => ({reviewId, organisation, jobTitle, createdAt})), ...options})};
}

test('one check reads Gmail once, and nothing is ticked until you click', async () => {
  const {confirmations, portals, calls, store} = setup();
  const v = await confirmations.scan({days: 30});
  assert.deepEqual(calls, [{after: '2026/11/29', expectedAddress: 'me@example.test'}]);
  assert.deepEqual([v.strong.length, v.possible.length, v.unmatched.length], [4, 1, 0]);
  assert.equal(portals.get('a1').applied, false);
  confirmations.confirm({messageId: 'm1', reviewId: 'a1'});
  const saved = portals.get('a1');
  assert.deepEqual([saved.applied, saved.appliedOn, saved.confirmedBy, saved.confirmation], [true, '2026-12-27', 'email', {messageId: 'm1', senderDomain: 'app.bamboohr.com', receivedOn: '2026-12-27'}]);
  assert.match(portalSummary(saved), /^Applied online on 27 Dec 2026, confirmed by an email from app\.bamboohr\.com\.$/);
  assert.doesNotMatch(JSON.stringify(store.list()), /Thank you|Sam|notifications@/, 'no email text or address is kept');
  assert.deepEqual([confirmations.view().strong.length, confirmations.view().done], [3, 1]);
  assert.equal(portals.save('a1', {applied: false}).confirmation, undefined, 'unticking forgets the email');
});

test('only an email from the last check, for an application offered with it, can be confirmed', async () => {
  const {confirmations} = setup();
  assert.throws(() => confirmations.confirm({messageId: 'm1', reviewId: 'a1'}), e => e.statusCode === 404 && /Check Gmail again/.test(e.message));
  await confirmations.scan();
  assert.throws(() => confirmations.confirm({messageId: 'm1', reviewId: 'a3'}), /no longer offered/);
});

test('a rejection for an application already ticked is shown for its outcome, and changes nothing', async () => {
  const no = {...EMAILS.bamboo, messageId: 'm9', text: EMAILS.bamboo.text + ' Unfortunately, you have not been successful.'};
  const {confirmations, portals} = setup({emails: [no]});
  portals.save('a1', {applied: true});
  assert.deepEqual((await confirmations.scan()).rejections.map(r => r.applications[0].reviewId), ['a1']);
});

test('a reply to an emailed application is counted but never offered', async () => {
  const {confirmations} = setup({emails: [EMAILS.bamboo, {...EMAILS.bamboo, messageId: 'm8', subject: 'RE: Application for Agile Project Manager'}]});
  const v = await confirmations.scan();
  assert.deepEqual([v.scan.found, v.scan.replies, v.strong.length + v.possible.length + v.unmatched.length], [1, 1, 1]);
  assert.throws(() => confirmations.confirm({messageId: 'm8', reviewId: 'a1'}), e => e.statusCode === 404);
});

test('off, no Gmail, a bad period and a refused read each say what to do; a failed read is not retried', async () => {
  await assert.rejects(setup({enabled: () => false}).confirmations.scan(), e => e.statusCode === 403 && /Settings > Features/.test(e.message));
  await assert.rejects(setup({read: null}).confirmations.scan(), e => e.statusCode === 503);
  await assert.rejects(setup().confirmations.scan({days: 5000}), e => e.statusCode === 400);
  let n = 0;
  const {confirmations} = setup({read: async () => { n++; return {ok: false, code: 'SCOPE_MISSING', error: 'x'}; }});
  await assert.rejects(confirmations.scan(), /Gmail read access: add/);
  assert.equal(n, 1); assert.equal(confirmations.view().scan, null);
});
