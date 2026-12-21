import test from 'node:test';
import assert from 'node:assert/strict';
import {createDraftCheck, GONE_MESSAGE, MAX_DRAFTS_PER_CHECK} from '../../src/application/check-drafts/check-drafts.js';
import {createSendQueueStore} from '../../src/infrastructure/send-queue/sqlite-send-queue-store.js';

// Three drafts JobApp made for application A (one deleted application, say), one for B.
function fixture({checker, rows: extra = []} = {}) {
  const store = createSendQueueStore({filePath: ':memory:'});
  const rows = new Map([['q1', 'A'], ['q2', 'A'], ['q3', 'A'], ['q4', 'B'], ...extra].map(([id, reviewId]) => [id, {id, reviewId, status: 'drafted', draftId: 'r-' + id,
    messageId: 'm-' + id, email: id + '@org.test', subject: 'Application', draftOperationId: 'op-' + id}]));
  store.add([...rows.values()].map(r => ({queueId: r.id, reviewId: r.reviewId, kind: 'draft', approval: {kind: 'draft', version: 'v1', recipient: r.email}})));
  for (const i of store.list()) store.update(i.id, {state: 'drafted', message: 'Gmail draft made. Nothing was sent.'});
  const recorded = [], deletions = [], calls = [];
  const repository = {
    getById: id => rows.get(id) && {...rows.get(id)},
    getDraftOperationById: id => ({createdAt: '2026-12-15T19:40:00.000Z', id}),
    recordConfirmedSend(v) { recorded.push(v); rows.get(v.queueId).status = 'sent'; },
    recordDraftDeletion(v) { deletions.push(v); const row = [...rows.values()].find(r => r.draftOperationId === v.operationId); row.status = 'new'; }
  };
  // The Sending page's groups: drafted items whose row is still drafted.
  const ready = () => {
    const groups = new Map();
    for (const i of store.list()) {
      if (rows.get(i.queueId)?.status !== 'drafted') continue;
      if (!groups.has(i.reviewId)) groups.set(i.reviewId, {reviewId: i.reviewId, items: []});
      groups.get(i.reviewId).items.push({id: i.id, queueId: i.queueId, reviewId: i.reviewId});
    }
    return [...groups.values()];
  };
  const check = createDraftCheck({ready, store, repository, mailbox: 'me@mail.test',
    checker: checker === undefined ? async args => { calls.push(args); return {ok: true, mailbox: 'me@mail.test', results: args.drafts.map(d => ({key: d.key, status: 'draft'}))}; } : checker});
  return {check, store, rows, recorded, deletions, calls, ready, itemFor: q => store.list().find(i => i.queueId === q)};
}

test('one check of an application: sent from Gmail is recorded with Gmail\'s time, a draft stays, a gone one is listed with Remove from list', async () => {
  let seen;
  const f = fixture({checker: async args => { seen = args; return {ok: true, mailbox: 'me@mail.test', results: [
    {key: 'q1', status: 'sent', messageId: 'g1', threadId: 'tg1', sentAt: Date.parse('2026-12-16T09:00:00Z')},
    {key: 'q2', status: 'draft'}, {key: 'q3', status: 'gone'}]}; }});
  const r = await f.check.check({reviewId: 'A'});
  assert.deepEqual(seen.drafts.map(d => [d.key, d.draftId, d.draftMessageId, d.recipient, d.createdAt]), [
    ['q1', 'r-q1', 'm-q1', 'q1@org.test', Date.parse('2026-12-15T19:40:00.000Z')], ['q2', 'r-q2', 'm-q2', 'q2@org.test', Date.parse('2026-12-15T19:40:00.000Z')],
    ['q3', 'r-q3', 'm-q3', 'q3@org.test', Date.parse('2026-12-15T19:40:00.000Z')]], 'only application A is checked');
  assert.equal(seen.expectedAddress, 'me@mail.test');
  assert.deepEqual(f.recorded, [{queueId: 'q1', sendingAccount: 'me@mail.test', messageId: 'g1', threadId: 'tg1', sentAt: Date.parse('2026-12-16T09:00:00Z')}]);
  assert.deepEqual(r.counts, {checked: 3, sent: 1, drafts: 1, gone: 1, notRecorded: 0});
  assert.equal(r.text, '3 checked: 1 sent from Gmail (recorded), 1 still drafts, 1 gone from Gmail. Nothing was sent.');
  assert.deepEqual(f.deletions, [], 'a gone draft is never recorded as deleted on its own');
  assert.equal(f.itemFor('q3').message, GONE_MESSAGE);
  assert.equal(f.itemFor('q3').approval.goneFromGmail, true);
  assert.deepEqual(f.ready().find(g => g.reviewId === 'A').items.map(i => i.queueId), ['q2', 'q3'], 'the sent one leaves the list');

  // Remove from list: you deleted it in Gmail.
  f.check.removeGone({id: f.itemFor('q3').id});
  assert.deepEqual(f.deletions, [{operationId: 'op-q3', draftId: 'r-q3', outcome: 'already_gone'}]);
  assert.deepEqual(f.ready().find(g => g.reviewId === 'A').items.map(i => i.queueId), ['q2']);
  assert.throws(() => f.check.removeGone({id: f.itemFor('q2').id}), /Only a draft that Check Gmail found gone/);
  assert.throws(() => f.check.removeGone({id: 'nope'}), /no longer listed/);
});

test('Check all checks every listed draft, at most 25 at a time, and says to press again for the rest', async () => {
  const extra = Array.from({length: 30}, (_, n) => ['x' + n, 'C']);
  const f = fixture({rows: extra});
  const r = await f.check.check({});
  assert.equal(f.calls.length, 1, 'one request');
  assert.equal(f.calls[0].drafts.length, MAX_DRAFTS_PER_CHECK);
  assert.equal(r.more, true);
  assert.match(r.text, /At most 25 are checked at a time; press Check Gmail again for the rest\. Nothing was sent\.$/);
});

test('a refusal keeps what was checked and stops; a failed read records nothing; off or missing says how to fix it', async () => {
  const partial = fixture({checker: async () => ({ok: true, mailbox: 'me@mail.test', results: [{key: 'q1', status: 'sent', messageId: 'g1', threadId: '', sentAt: 0}],
    stopped: {code: 'GMAIL_REFUSED', error: 'Gmail refused the request (error 429: User-rate limit exceeded). Wait a few minutes, then try again. Nothing was changed.'}})});
  const r = await partial.check.check({reviewId: 'A'});
  assert.equal(partial.recorded.length, 1);
  assert.equal(partial.recorded[0].sentAt, undefined, 'no Gmail time: the record uses now');
  assert.match(r.text, /^1 checked: 1 sent from Gmail \(recorded\), 0 still drafts, 0 gone from Gmail\. Gmail refused the request \(error 429: User-rate limit exceeded\)\. Wait a few minutes, then try again\. The check stopped; nothing was retried\. Nothing was sent\.$/);
  assert.equal(r.more, false);

  const failed = fixture({checker: async () => ({ok: false, code: 'SCOPE_MISSING', error: 'Gmail has not granted read access.'})});
  const f = await failed.check.check({});
  assert.deepEqual(failed.recorded, []);
  assert.match(f.text, /read access\. Nothing was recorded; nothing was retried\./);

  await assert.rejects(fixture({checker: null}).check.check({}), /Read Gmail replies/);
  await assert.rejects(fixture().check.check({reviewId: 'Z'}), /no drafts ready to check/);
  await assert.rejects(fixture().check.check({reviewId: '../x'}), /Only an application ID/);
});

test('a send that cannot be recorded is counted and says not to send it again', async () => {
  const f = fixture();
  const failing = createDraftCheck({ready: f.ready, store: f.store, mailbox: 'me@mail.test',
    checker: async () => ({ok: true, mailbox: 'me@mail.test', results: [{key: 'q1', status: 'sent', messageId: 'g1'}]}),
    repository: {getById: id => f.rows.get(id), getDraftOperationById: () => null, recordConfirmedSend() { throw new Error('disk'); }}});
  const out = await failing.check({reviewId: 'A'});
  assert.equal(out.counts.notRecorded, 1);
  assert.match(out.text, /1 sent from Gmail could not be recorded; do not send them again\./);
});
