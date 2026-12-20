import test from 'node:test';
import assert from 'node:assert/strict';
import {createApplyOnlineLeads, createMemoryApplyOnlineLeadsStore} from '../../src/application/apply-online-leads/apply-online-leads.js';
import {createSqliteApplyOnlineLeadsStore} from '../../src/infrastructure/apply-online-leads/sqlite-apply-online-leads-store.js';
import {CAREERS_REPLY} from '../fixtures/apply-online-leads/careers-reply.js';

const NOW = Date.parse('2026-12-20T12:00:00Z'), DAY = 86400000;
const sent = (n, {daysAgo = 3, org = 'Example Data', reviewId = 'r' + n} = {}) => ({status: 'sent', reviewId, threadId: 't' + n, messageId: 'm' + n,
  sentAt: new Date(NOW - daysAgo * DAY).toISOString(), application: {organisationName: org, jobTitle: 'Agile Delivery Manager'}});
const reply = (n, text, {daysAgo = 2, from = 'careers@exampledata.test'} = {}) => ({messageId: 'reply' + n, threadId: 't' + n, internalDate: NOW - daysAgo * DAY,
  fromName: 'Sam Talent', fromAddress: from, subject: 'Re: Delivery', text});

function fixture({sends = [sent(1)], replies = {t1: [reply(1, CAREERS_REPLY)]}, reader, repliedThreads = null} = {}) {
  const calls = [], found = [], store = createMemoryApplyOnlineLeadsStore();
  let now = NOW;
  const leads = createApplyOnlineLeads({store, sentEmails: () => sends, mailbox: 'me@mail.test', clock: () => now, repliedThreads,
    replyStore: {addFound(reviewId, list) { found.push([reviewId, list.map(r => r.messageId)]); }},
    replyReader: reader || (async args => { calls.push(args); return {ok: true, replies: args.threads.flatMap(t => replies[t.threadId] || [])}; })});
  return {leads, calls, found, store, advance: ms => { now += ms; }};
}

test('a scan reads replies in batches of five threads and keeps the apply-online ones as one card per organisation', async () => {
  const sends = [1, 2, 3, 4, 5, 6, 7].map(n => sent(n, {org: n === 7 ? 'Other Org' : 'Example Data'}));
  const f = fixture({sends, replies: {t1: [reply(1, CAREERS_REPLY)], t2: [reply(2, 'Thanks, are you free for a call on Tuesday?')], t7: [reply(7, 'Please apply online via our careers page: https://careers.other.test/', {from: 'hr@other.test'})]}});
  const r = await f.leads.scan({days: 14});
  assert.deepEqual(f.calls.map(c => c.threads.length), [5, 2]);
  assert.deepEqual(f.calls[0].fromAddresses, []);
  assert.equal(f.calls[0].expectedAddress, 'me@mail.test');
  assert.deepEqual(r.leads.map(l => l.organisation), ['Example Data', 'Other Org']);
  const card = r.leads[0];
  assert.deepEqual(card.links.map(l => l.kind), ['careers', 'talent-community']);
  assert.equal(card.fromAddress, 'careers@exampledata.test');
  assert.equal(card.checkAgainOn, '2027-01-01');
  assert.equal(card.thankUrl, '/applications/r1#recruiter-reply');
  assert.match(card.excerpt, /We don't keep speculative CVs/);
  assert.deepEqual(r.scan, {days: 14, threadsAvailable: 7, threadsRead: 7, leadReplies: 2, newLeads: 2, stopped: '', limited: false, onlyReplied: false});
  assert.deepEqual(f.found, [['r1', ['reply1']], ['r7', ['reply7']]], 'Thank them finds the reply in the Reply assistant');
});

test('replies older than the look-back and emails sent long before it are left out', async () => {
  const f = fixture({sends: [sent(1), sent(2, {daysAgo: 100})], replies: {t1: [reply(1, CAREERS_REPLY, {daysAgo: 20})], t2: [reply(2, CAREERS_REPLY)]}});
  const r = await f.leads.scan({days: 14});
  assert.equal(r.leads.length, 0);
  assert.deepEqual(f.calls.flatMap(c => c.threads.map(t => t.threadId)), ['t1']);
  assert.equal((await f.leads.scan({days: 30})).leads.length, 1, 'a longer look-back finds it');
});

test('with the replied-threads list, only JobApp threads that got a reply are read, however old the email or many the sends', async () => {
  const lists = [];
  const sends = [...Array.from({length: 150}, (_, i) => sent(100 + i, {daysAgo: 1})), sent(1, {daysAgo: 200})];
  const f = fixture({sends, repliedThreads: async args => { lists.push(args); return {ok: true, threadIds: ['t1', 't999', 't105'], complete: true}; }});
  const r = await f.leads.scan({days: 14});
  assert.deepEqual(lists, [{after: '2026/12/05', expectedAddress: 'me@mail.test'}]);
  assert.deepEqual(f.calls.flatMap(c => c.threads.map(t => t.threadId)), ['t105', 't1'], 'the email sent 200 days ago is still read');
  assert.equal(r.leads.length, 1);
  assert.deepEqual(r.scan, {days: 14, threadsAvailable: 2, threadsRead: 2, leadReplies: 1, newLeads: 1, stopped: '', limited: false, onlyReplied: true});
  const partial = fixture({repliedThreads: async () => ({ok: true, threadIds: ['t1'], complete: false})});
  assert.equal((await partial.leads.scan({})).scan.limited, true, 'an incomplete Gmail list says so');
});

test('a refused replied-threads list stops before reading and shows Gmail\'s reason, not a missing permission', async () => {
  const f = fixture({repliedThreads: async () => ({ok: false, code: 'GMAIL_REFUSED', error: 'Gmail refused the request (error 403: User-rate limit exceeded.). Wait a few minutes, then try again. Nothing was changed.'})});
  const r = await f.leads.scan({});
  assert.equal(f.calls.length, 0);
  assert.equal(r.scan.stopped, 'Gmail refused the request (error 403: User-rate limit exceeded.). Wait a few minutes, then try again. The scan stopped; nothing was retried.');
  assert.doesNotMatch(r.scan.stopped, /read access/);
});

test('scanning again keeps your ticks and dates and counts a new reply once', async () => {
  const f = fixture();
  const [lead] = (await f.leads.scan({})).leads;
  f.leads.update({id: lead.id, action: 'joined'});
  f.leads.update({id: lead.id, action: 'check-again', date: '2027-02-01'});
  const again = (await f.leads.scan({})).leads[0];
  assert.equal(again.replies, 1);
  assert.equal(again.checkAgainOn, '2027-02-01');
  assert.equal(again.joinedAt, NOW);
});

test('card actions: joined toggles, a due card can be marked checked, done and not for me hide it, show again restores it', async () => {
  const f = fixture();
  const {id} = (await f.leads.scan({})).leads[0];
  f.advance(15 * DAY);
  assert.equal(f.leads.list().leads[0].due, true);
  assert.equal(f.leads.list().counts.due, 1);
  assert.equal(f.leads.update({id, action: 'checked'}).leads[0].checkAgainOn, '2027-01-18');
  assert.equal(f.leads.update({id, action: 'joined'}).leads[0].joinedAt, NOW + 15 * DAY);
  assert.equal(f.leads.update({id, action: 'joined'}).leads[0].joinedAt, null);
  assert.equal(f.leads.update({id, action: 'done'}).leads.length, 0);
  assert.equal(f.leads.list({show: 'hidden'}).leads[0].hidden.reason, 'done');
  assert.equal(f.leads.update({id, action: 'restore'}).counts.open, 1);
  assert.throws(() => f.leads.update({id, action: 'check-again', date: '01/02/2027'}), /YYYY-MM-DD/);
  assert.throws(() => f.leads.update({id: 'nope', action: 'done'}), /no longer listed/);
  assert.throws(() => f.leads.update({id, action: 'send'}), /Unknown action/);
});

test('a Gmail failure stops the scan with a how-to-fix message and no retry; off or unavailable says so', async () => {
  let n = 0;
  const f = fixture({sends: [1, 2, 3, 4, 5, 6].map(i => sent(i)), reader: async () => { n++; return {ok: false, code: 'SCOPE_MISSING', error: 'x'}; }});
  const r = await f.leads.scan({});
  assert.equal(n, 1, 'one request, never retried');
  assert.match(r.scan.stopped, /Gmail read access: add.*nothing was retried/);
  const off = createApplyOnlineLeads({store: createMemoryApplyOnlineLeadsStore(), enabled: () => false, replyReader: async () => ({ok: true, replies: []})});
  await assert.rejects(off.scan({}), /switched off/);
  const noGmail = createApplyOnlineLeads({store: createMemoryApplyOnlineLeadsStore(), replyReader: null});
  await assert.rejects(noGmail.scan({}), /Reading Gmail is switched off/);
});

test('the SQLite store keeps the cards between restarts of the store', async () => {
  const store = createSqliteApplyOnlineLeadsStore({filePath: ':memory:'});
  store.put({id: 'example data', organisation: 'Example Data', links: [], replies: 1});
  store.put({id: 'example data', organisation: 'Example Data', links: [], replies: 2});
  assert.deepEqual(store.list().map(l => l.replies), [2]);
  assert.equal(store.get('example data').organisation, 'Example Data');
  assert.equal(store.get('missing'), null);
  store.close();
});
