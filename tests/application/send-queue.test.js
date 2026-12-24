import test from 'node:test';
import assert from 'node:assert/strict';
import {createSendQueue} from '../../src/application/send-queue/send-queue.js';
import {createSendQueueStore} from '../../src/infrastructure/send-queue/sqlite-send-queue-store.js';
import {canSend, approvalMismatch, outcomeOf, recoverAfterRestart, sentToday, summary} from '../../src/domain/send-queue/send-queue-rules.js';

const DAY = Date.UTC(2026, 11, 12, 10, 0, 0);

function fixture({outcome = () => 'sent', draftOutcome = () => 'drafted', rows = null, enabled = true, limit = 100} = {}) {
  let now = DAY, idn = 0;
  const clock = () => now;
  const queue = new Map((rows || [
    {id: 'a1', reviewId: 'A', email: 'one@a.test', firstname: 'Ann', subject: 'Role A', v: 1},
    {id: 'a2', reviewId: 'A', email: 'two@a.test', firstname: 'Bob', subject: 'Role A', v: 1},
    {id: 'b1', reviewId: 'B', email: 'one@b.test', firstname: 'Cat', subject: 'Role B', v: 1}
  ]).map(r => [r.id, {status: 'new', ...r}]));
  const sent = new Set(), commits = [], prepares = [], cancels = [];
  const sends = {
    getStatus: () => ({sendingEnabled: true, configuredMailbox: 'me@mail.test'}),
    eligibility: item => sent.has(item.id) ? {eligible: true, mode: 'repeat'} : item.blocked ? {eligible: false, reason: 'No email address'} : {eligible: true, mode: 'new'},
    async prepare({queueId}) { prepares.push(queueId); return {ticket: 't-' + queueId, mode: sent.has(queueId) ? 'repeat' : 'new', recipient: queue.get(queueId).email}; },
    cancel({ticket}) { cancels.push(ticket); return {cancelled: true}; },
    async commit({ticket, confirmed, repeatApproved}) {
      assert.equal(confirmed, true); assert.equal(repeatApproved, false);
      const id = ticket.slice(2); commits.push(id);
      const o = outcome(id);
      if (o === 'sent') { sent.add(id); return {sent: true, persistenceConfirmed: true, messageId: 'm-' + id}; }
      throw Object.assign(new Error(o === 'not-attempted' ? 'Gmail was unreachable.' : 'The send outcome is unknown.'), {code: o === 'not-attempted' ? 'SEND_NOT_ATTEMPTED' : 'SEND_UNKNOWN'});
    }
  };
  const drafted = [];
  const drafts = {getStatus: () => ({draftCreationEnabled: true, configuredMailbox: 'me@mail.test'}),
    async draftOne({queueId, confirmed}) {
      assert.equal(confirmed, true); drafted.push(queueId);
      const o = draftOutcome(queueId);
      if (o === 'drafted') { queue.get(queueId).status = 'drafted'; return {created: true, sent: false, draftId: 'd-' + queueId}; }
      throw Object.assign(new Error(o === 'unknown' ? 'Draft outcome is uncertain.' : 'Draft creation was not attempted.'), {code: o === 'unknown' ? 'GMAIL_DRAFT_UNKNOWN' : 'GMAIL_DRAFT_NOT_CREATED'});
    }};
  const store = createSendQueueStore({filePath: ':memory:', clock, newId: () => 'q' + (++idn)});
  const sleeps = [];
  const make = (extra = {}) => createSendQueue({store, sends, drafts, getItem: id => queue.get(id), listForReview: id => [...queue.values()].filter(r => r.reviewId === id),
    version: item => 'v' + item.v, reviewFor: id => ({formData: {jobTitle: 'Job ' + id, organisationName: 'Org ' + id}}), enabled: () => enabled,
    clock, sleep: async ms => { sleeps.push(ms); }, dailyLimit: () => limit, later: () => 0, ...extra});
  return {store, sends, drafts, drafted, queue, commits, prepares, cancels, sleeps, make, advance: ms => { now += ms; }};
}

test('rules: a mismatch of version, recipient, mode or mailbox holds the email', () => {
  const approval = {version: 'v1', mode: 'new', account: 'me@mail.test', recipient: 'one@a.test'};
  const ok = {email: 'ONE@a.test', version: 'v1', mode: 'new', account: 'me@mail.test'};
  assert.equal(approvalMismatch(approval, ok), '');
  assert.match(approvalMismatch(approval, {...ok, version: 'v2'}), /changed after approval/);
  assert.match(approvalMismatch(approval, {...ok, email: 'x@a.test'}), /recipient changed/);
  assert.match(approvalMismatch(approval, {...ok, mode: 'repeat'}), /already sent/);
  assert.match(approvalMismatch(approval, {...ok, account: 'other@mail.test'}), /mailbox changed/);
  assert.match(approvalMismatch(approval, null), /no longer exists/);
});

test('rules: only a confirmed send keeps going; failures and unknown results pause, nothing is retried', () => {
  assert.deepEqual([outcomeOf({sent: true, messageId: 'm'}).state, outcomeOf({sent: true, messageId: 'm'}).pause], ['sent', false]);
  assert.deepEqual([outcomeOf({sent: true, messageId: 'm', error: 'x'}).state, outcomeOf({sent: true, messageId: 'm', error: 'x'}).pause], ['sent', true]);
  assert.equal(outcomeOf(null, Object.assign(new Error('no'), {code: 'SEND_NOT_ATTEMPTED'})).state, 'failed');
  assert.equal(outcomeOf(null, new Error('timeout')).state, 'uncertain');
  assert.equal(outcomeOf({sent: false}).state, 'uncertain');
  assert.deepEqual(recoverAfterRestart([{id: 'x', state: 'sending'}, {id: 'y', state: 'waiting'}]).map(r => [r.id, r.state]), [['x', 'uncertain']]);
});

test('rules: the daily limit counts today\'s sent emails in UK time', () => {
  const items = [{state: 'sent', sentAt: DAY - 3600e3}, {state: 'sent', sentAt: DAY - 86400e3}, {state: 'waiting', position: 1}];
  assert.equal(sentToday(items, DAY), 1);
  assert.deepEqual(canSend({items, paused: false, dailyLimit: 1, now: DAY}), {ok: false, reason: 'daily-limit', next: null});
  assert.deepEqual(canSend({items, paused: false, dailyLimit: 2, now: DAY}), {ok: true, reason: '', next: items[2]});
  // At the limit, a waiting draft still goes ahead of a blocked send.
  const withDraft = [...items, {state: 'waiting', position: 2, kind: 'draft'}];
  assert.equal(canSend({items: withDraft, paused: false, dailyLimit: 1, now: DAY}).next, withDraft[3]);
  assert.equal(canSend({items, paused: true, now: DAY}).reason, 'paused');
  assert.match(summary(items, {paused: false, dailyLimit: 1, now: DAY}).line, /Daily limit of 1 reached; 1 waiting/);
});

test('two applications approved one after another are sent in order, one at a time, with a gap', async () => {
  const f = fixture(), q = f.make();
  const preview = q.preview('A');
  assert.deepEqual(preview.items.map(i => i.queueId), ['a1', 'a2']);
  q.approve({reviewId: 'A', queueIds: ['a1', 'a2'], confirmed: true});
  q.approve({reviewId: 'B', queueIds: ['b1'], confirmed: true});
  await q.kick();
  assert.deepEqual(f.commits, ['a1', 'a2', 'b1']);
  assert.deepEqual(f.sleeps, [3000, 3000, 3000]);
  const s = q.status();
  assert.deepEqual(s.today.map(i => i.state), ['sent', 'sent', 'sent']);
  assert.deepEqual(s.open, []);
  assert.equal(s.summary.sentToday, 3);
  assert.equal(s.today[2].organisation, 'Org B');
  assert.deepEqual(q.preview('A').items, [], 'sent emails are not offered again');
  assert.match(q.preview('A').skipped[0].reason, /Already sent/);
});

test('an email edited after approval is held, the rest carry on, and Approve again sends it as it is now', async () => {
  const f = fixture(), q = f.make();
  q.pause();
  q.approve({reviewId: 'A', queueIds: ['a1', 'a2'], confirmed: true});
  f.queue.get('a1').v = 2; // edited after approval
  q.resume();
  await q.kick();
  assert.deepEqual(f.commits, ['a2']);
  const held = q.status().open.find(i => i.queueId === 'a1');
  assert.equal(held.state, 'held');
  assert.match(held.message, /changed after approval/);
  assert.throws(() => q.reapprove({id: held.id}), /Confirm/);
  q.reapprove({id: held.id, confirmed: true});
  await q.kick();
  assert.deepEqual(f.commits, ['a2', 'a1']);
});

test('a failure pauses the queue with no retry; Resume continues with the next email', async () => {
  for (const kind of ['not-attempted', 'uncertain']) {
    const f = fixture({outcome: id => id === 'a2' ? kind : 'sent'}), q = f.make();
    q.approve({reviewId: 'A', queueIds: ['a1', 'a2'], confirmed: true});
    q.approve({reviewId: 'B', queueIds: ['b1'], confirmed: true});
    await q.kick();
    assert.deepEqual(f.commits, ['a1', 'a2'], kind);
    const s = q.status();
    assert.equal(s.summary.paused, true);
    assert.match(s.summary.pauseReason, /two@a\.test/);
    assert.equal(s.open.find(i => i.queueId === 'a2').state, kind === 'not-attempted' ? 'failed' : 'uncertain');
    await q.kick();
    assert.deepEqual(f.commits, ['a1', 'a2'], 'paused: nothing more is sent');
    q.resume(); await q.kick();
    assert.deepEqual(f.commits, ['a1', 'a2', 'b1'], 'never re-sent; the next one goes');
  }
});

test('Try again: only your click puts a Not sent email back to Waiting; it goes only after Resume; unknown results never', async () => {
  let fails = true;
  const f = fixture({outcome: id => id === 'a1' && fails ? 'not-attempted' : id === 'a2' ? 'uncertain' : 'sent'}), q = f.make();
  q.approve({reviewId: 'A', queueIds: ['a1'], confirmed: true});
  await q.kick();
  const failed = q.status().open.find(i => i.queueId === 'a1');
  assert.equal(failed.state, 'failed');
  assert.throws(() => q.tryAgain({id: failed.id}), /Confirm/);
  fails = false;
  const s = q.tryAgain({id: failed.id, confirmed: true});
  assert.equal(s.open.find(i => i.id === failed.id).state, 'waiting');
  assert.equal(s.summary.paused, true, 'the queue waits for Resume');
  await q.kick();
  assert.deepEqual(f.commits, ['a1'], 'nothing is sent before Resume');
  q.resume(); await q.kick();
  assert.deepEqual(f.commits, ['a1', 'a1']);
  assert.equal(q.status().today.find(i => i.id === failed.id).state, 'sent');
  assert.throws(() => q.tryAgain({id: failed.id, confirmed: true}), /not sent can be tried again/);
  q.approve({reviewId: 'A', queueIds: ['a2'], confirmed: true});
  await q.kick();
  const unknown = q.status().open.find(i => i.queueId === 'a2');
  assert.equal(unknown.state, 'uncertain');
  assert.throws(() => q.tryAgain({id: unknown.id, confirmed: true}), /result is unknown/);
});

test('Pause, Stop and Remove: nothing is sent while paused, Stop takes waiting emails off, the Outreach rows stay', async () => {
  const f = fixture(), q = f.make();
  q.pause();
  q.approve({reviewId: 'A', queueIds: ['a1', 'a2'], confirmed: true});
  await q.kick();
  assert.deepEqual(f.commits, []);
  const [first] = q.status().open;
  q.remove({id: first.id});
  assert.equal(q.status().open.length, 1);
  q.stop();
  assert.equal(q.status().open.length, 0);
  assert.equal(f.queue.size, 3, 'the Outreach queue is untouched');
  assert.deepEqual(q.preview('A').items.map(i => i.queueId), ['a1', 'a2'], 'they can be approved again');
});

test('approval needs confirmation, the toggle and current eligibility; repeat sends are never queued', () => {
  const f = fixture(), q = f.make();
  assert.throws(() => q.approve({reviewId: 'A', queueIds: ['a1']}), /Confirm/);
  f.queue.get('a2').blocked = true;
  assert.deepEqual(q.preview('A').skipped.map(s => s.reason), ['No email address']);
  assert.throws(() => q.approve({reviewId: 'A', queueIds: ['a1', 'a2'], confirmed: true}), /Nothing was queued/);
  assert.equal(q.status().open.length, 0);
  q.approve({reviewId: 'A', queueIds: ['a1'], confirmed: true});
  assert.match(q.preview('A').items.length === 0 && q.preview('A').skipped.find(s => s.queueId === 'a1').reason, /Already in the send queue/);
  const off = fixture({enabled: false}).make();
  assert.throws(() => off.preview('A'), /Feature toggles/);
});

test('mark as important: the Approve list says which emails will be marked important', () => {
  const f = fixture(), q = f.make({importanceFor: row => row.reviewId === 'A' ? 'high' : ''});
  assert.deepEqual(q.preview('A').items.map(i => i.important), [true, true]);
  assert.deepEqual(q.preview('B').items.map(i => i.important), [false]);
  assert.deepEqual(q.draftPreview('A').items.map(i => i.important), [true, true]);
  assert.deepEqual(f.make().preview('A').items.map(i => i.important), [false, false], 'off by default');
});

test('the daily limit stops sending until tomorrow', async () => {
  const f = fixture({limit: 2}), q = f.make();
  q.approve({reviewId: 'A', queueIds: ['a1', 'a2'], confirmed: true});
  q.approve({reviewId: 'B', queueIds: ['b1'], confirmed: true});
  await q.kick();
  assert.deepEqual(f.commits, ['a1', 'a2']);
  assert.equal(q.status().summary.reason, 'daily-limit');
  f.advance(86400e3); await q.kick();
  assert.deepEqual(f.commits, ['a1', 'a2', 'b1']);
});

test('a draft you sent from Gmail yourself is marked sent, the queue carries on, and it does not count towards the daily limit', async () => {
  const f = fixture({limit: 2}), q = f.make(), prepare = f.sends.prepare;
  f.sends.prepare = async args => {
    if (args.queueId === 'a1') throw Object.assign(new Error('Already sent from Gmail: recorded as sent (message g1). Nothing was sent again.'), {code: 'SENT_IN_GMAIL', recorded: true, messageId: 'g1'});
    return prepare(args);
  };
  q.approve({reviewId: 'A', queueIds: ['a1', 'a2'], confirmed: true});
  q.approve({reviewId: 'B', queueIds: ['b1'], confirmed: true});
  await q.kick();
  assert.deepEqual(f.commits, ['a2', 'b1'], 'nothing is sent for a1; the other two still go within the limit of 2');
  const s = q.status();
  assert.equal(s.summary.paused, false);
  const a1 = s.today.find(i => i.queueId === 'a1');
  assert.equal(a1.state, 'sent');
  assert.equal(a1.message, 'Sent from Gmail by you: recorded as sent, nothing sent again.');
  assert.equal(s.summary.sentToday, 2);
});

test('a draft sent from Gmail that could not be recorded, or a deleted draft, still pauses the queue', async () => {
  for (const error of [Object.assign(new Error('This draft was already sent from Gmail (message g1), but recording it here failed. Nothing was sent again; do not resend.'), {code: 'SENT_IN_GMAIL'}),
    Object.assign(new Error('Preparation failed; nothing sent: DRAFT_NOT_FOUND'), {code: 'SEND_PREFLIGHT'})]) {
    const f = fixture(), q = f.make();
    f.sends.prepare = async () => { throw error; };
    q.approve({reviewId: 'A', queueIds: ['a1', 'a2'], confirmed: true});
    await q.kick();
    assert.deepEqual(f.commits, []);
    const s = q.status();
    assert.equal(s.summary.paused, true);
    assert.equal(s.open.find(i => i.queueId === 'a1').state, 'failed');
  }
});

test('after a restart an email left "sending" is marked Check Gmail Sent, never re-sent, and the queue waits for Resume', async () => {
  const f = fixture();
  f.store.add([{queueId: 'a1', reviewId: 'A', approval: {version: 'v1', mode: 'new', account: 'me@mail.test', recipient: 'one@a.test'}},
    {queueId: 'a2', reviewId: 'A', approval: {version: 'v1', mode: 'new', account: 'me@mail.test', recipient: 'two@a.test'}}]);
  f.store.update(f.store.list()[0].id, {state: 'sending'});
  const q = f.make();
  const s = q.status();
  assert.deepEqual(s.open.map(i => i.state), ['uncertain', 'waiting']);
  assert.equal(s.summary.paused, true);
  await q.kick();
  assert.deepEqual(f.commits, []);
  q.resume(); await q.kick();
  assert.deepEqual(f.commits, ['a2']);
});

test('store: a foreign database is never overwritten', async () => {
  const {openSqlite} = await import('../../src/infrastructure/sqlite-open.js');
  const {mkdtempSync, rmSync} = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const path = await import('node:path');
  const dir = mkdtempSync(path.join(tmpdir(), 'sendq-')), file = path.join(dir, 'x.db');
  const db = openSqlite(file); db.exec('CREATE TABLE other(x)'); db.close();
  assert.throws(() => createSendQueueStore({filePath: file}), /Unrecognised send queue database/);
  const store = createSendQueueStore({filePath: path.join(dir, 'send-queue-v1.db')});
  store.setPaused(true, 'x'); store.close();
  const again = createSendQueueStore({filePath: path.join(dir, 'send-queue-v1.db')});
  assert.equal(again.paused(), true, 'the pause survives a restart');
  again.close();
  rmSync(dir, {recursive: true, force: true});
});

test('Sending page data: earlier days are counted, load 50 at a time, and sent emails leave after 30 days', async () => {
  const rows = Array.from({length: 60}, (_, n) => ({id: 'r' + n, reviewId: 'R', email: `p${n}@r.test`, firstname: 'P' + n, subject: 'Role R', v: 1}));
  const f = fixture({rows}), q = f.make();
  q.approve({reviewId: 'R', queueIds: rows.slice(0, 55).map(r => r.id), confirmed: true});
  await q.kick();
  f.advance(86400e3); // the next day
  q.approve({reviewId: 'R', queueIds: ['r55'], confirmed: true});
  await q.kick();
  const s = q.status();
  assert.equal(s.today.length, 1);
  assert.equal(s.keepDays, 30);
  assert.deepEqual(s.earlier, [{day: '2026-12-12', count: 55}]);
  const first = q.day({day: '2026-12-12'});
  assert.deepEqual([first.total, first.items.length, first.next], [55, 50, 50]);
  const second = q.day({day: '2026-12-12', offset: first.next});
  assert.deepEqual([second.items.length, second.next], [5, null]);
  assert.throws(() => q.day({day: 'yesterday'}), /YYYY-MM-DD/);
  // 31 days later the sent emails are tidied away; one that needs you stays.
  f.store.add([{queueId: 'r59', reviewId: 'R', approval: {version: 'v1', mode: 'new', account: 'me@mail.test', recipient: 'p59@r.test'}}]);
  f.store.update(f.store.list().at(-1).id, {state: 'uncertain', message: 'Check Gmail Sent'});
  f.advance(31 * 86400e3);
  const later = f.make().status();
  assert.deepEqual([later.today.length, later.earlier.length], [0, 0]);
  assert.deepEqual(later.open.map(i => i.state), ['uncertain']);
});

test('drafting: queued drafts are made one at a time with draftOne and nothing is sent; the application is then ready to check', async () => {
  const f = fixture(), q = f.make();
  assert.deepEqual(q.draftPreview('A').items.map(i => i.queueId), ['a1', 'a2']);
  q.queueDrafts({reviewId: 'A', queueIds: ['a1', 'a2'], confirmed: true});
  await q.kick();
  assert.deepEqual(f.drafted, ['a1', 'a2']);
  assert.deepEqual([f.commits, f.prepares], [[], []], 'a draft item never sends');
  const s = q.status();
  assert.deepEqual(s.open, []);
  assert.deepEqual(s.ready.map(({items, ...g}) => g), [{reviewId: 'A', organisation: 'Org A', jobTitle: 'Job A', count: 2, applicationDeleted: false}]);
  // A deleted application keeps its drafts in the list, marked so the page offers no Approve sending link.
  assert.equal(f.make({hasReview: () => false}).status().ready[0].applicationDeleted, true);
  // Each made draft is listed under its application, for the page's folded list.
  assert.deepEqual(s.ready[0].items.map(i => [i.kind, i.state, i.queueId]).sort(), [['draft', 'drafted', 'a1'], ['draft', 'drafted', 'a2']]);
  assert.match(q.draftPreview('A').skipped[0].reason, /Already has a Gmail draft/);
  // Approving the drafted rows for sending is your separate step; once queued for sending, A is no longer "ready".
  q.pause();
  q.approve({reviewId: 'A', queueIds: ['a1', 'a2'], confirmed: true});
  assert.deepEqual(q.status().ready, []);
});

test('drafting: a failed or unknown draft pauses the queue and is never made again; an edited row is held', async () => {
  for (const kind of ['failed', 'unknown']) {
    const f = fixture({draftOutcome: id => id === 'a1' ? kind : 'drafted'}), q = f.make();
    q.queueDrafts({reviewId: 'A', queueIds: ['a1', 'a2'], confirmed: true});
    await q.kick();
    assert.deepEqual(f.drafted, ['a1'], kind);
    const s = q.status();
    assert.equal(s.summary.paused, true);
    const a1 = s.open.find(i => i.queueId === 'a1');
    assert.deepEqual([a1.kind, a1.state], ['draft', kind === 'failed' ? 'failed' : 'uncertain']);
    q.resume(); await q.kick();
    assert.deepEqual(f.drafted, ['a1', 'a2'], 'no retry; the next one goes');
  }
  const f = fixture(), q = f.make();
  q.pause();
  q.queueDrafts({reviewId: 'A', queueIds: ['a1'], confirmed: true});
  f.queue.get('a1').v = 2;
  q.resume(); await q.kick();
  const held = q.status().open[0];
  assert.deepEqual([held.state, f.drafted], ['held', []]);
  assert.match(held.message, /changed after you queued the draft/);
  q.reapprove({id: held.id, confirmed: true}); await q.kick();
  assert.deepEqual(f.drafted, ['a1']);
});

test('drafting: drafts and sends go in approval order; at the sending limit drafts still go; a restart mid-draft is Check Gmail Drafts', async () => {
  const f = fixture({limit: 0}), q = f.make();
  q.pause();
  q.approve({reviewId: 'B', queueIds: ['b1'], confirmed: true});
  q.queueDrafts({reviewId: 'A', queueIds: ['a1'], confirmed: true});
  q.resume(); await q.kick();
  assert.deepEqual([f.commits, f.drafted], [[], ['a1']], 'the send waits for tomorrow; the draft goes');
  assert.equal(q.status().summary.reason, 'daily-limit');

  const g = fixture();
  g.store.add([{queueId: 'a1', reviewId: 'A', approval: {kind: 'draft', version: 'v1', recipient: 'one@a.test'}, details: {kind: 'draft'}}]);
  g.store.update(g.store.list()[0].id, {state: 'drafting'});
  const r = g.make().status().open[0];
  assert.deepEqual([r.kind, r.state], ['draft', 'uncertain']);
  assert.match(r.message, /Check Gmail Drafts/);
});
