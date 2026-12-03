import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createOutreachRepository } from '../../src/infrastructure/outreach/sqlite-outreach-repository.js';
import { createConfirmedGmailDraftService } from '../../src/application/confirmed-gmail-draft-service.js';
import { createOutreachHttpHandler } from '../../src/interfaces/http/outreach-queue-http.js';
import { runGmailDraftDeleteWorker } from '../../src/application/gmail-draft-delete-worker-runner.js';
import { deletableDraft, draftDeleteSummary } from '../../src/interfaces/http/outreach-draft-delete.js';

const account = 'sender@example.test';
const queueItem = (n) => ({ applicationKey: 'app-' + n, contactId: 'c' + n, email: `person${n}@example.test`, reviewId: 'r1', fullName: 'Person ' + n,
  subject: 'Application for delivery lead', bodyPlainText: 'Dear Person,\n\nSynthetic letter.\n\nVijay DAFAL' });
function drafted(repository, n) {
  const [item] = repository.addMany([queueItem(n)]).items;
  const operation = repository.claimDraftOperation({ queueId: item.id, sendingAccount: account });
  repository.recordDraftOutcome({ operationId: operation.id, status: 'drafted', draftId: 'draft-' + n, messageId: 'message-' + n });
  return repository.getById(item.id);
}
async function fixture(t, { runner, flag = 'true' } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'draft-delete-'));
  const repository = createOutreachRepository({ filePath: ':memory:' });
  t.after(async () => { repository.close(); await rm(root, { recursive: true, force: true }); });
  const calls = [];
  const mailboxPort = { getStatus: () => ({ mailboxCheckEnabled: true, configurationReady: true, configuredFromAddress: account }), async check() { throw new Error('no mailbox check expected'); } };
  const service = createConfirmedGmailDraftService({ repository, mailboxPort, env: { ENABLE_GMAIL_DRAFT_CREATION: flag, CV_FOLDER: root },
    runner: async () => { throw new Error('drafting must not run'); },
    deleteRunner: async (args) => { calls.push(args); if (runner) return runner(args);
      return { sent: 0, profileVerified: true, details: args.payload.drafts.map(d => ({ queueId: d.queueId, draftId: d.draftId, status: 'deleted', deleteAttempted: true })) }; } });
  return { repository, service, calls };
}

test('deleting a draft calls Gmail once, records the deletion and returns the row to new', async t => {
  const f = await fixture(t); const item = drafted(f.repository, 1);
  const result = await f.service.deleteDrafts({ queueIds: [item.id], confirmed: true });
  assert.equal(result.deleted, 1); assert.equal(result.failed, 0); assert.equal(result.sent, false);
  assert.deepEqual(f.calls[0].payload, { action: 'delete_drafts', expectedAddress: account, drafts: [{ queueId: item.id, draftId: 'draft-1' }] });
  const row = f.repository.getById(item.id);
  assert.equal(row.status, 'new'); assert.equal(row.draftId, null); assert.match(row.lastOutcome, /draft-1 deleted\. Nothing was sent/);
  const operation = f.repository.getDraftOperationById(item.draftOperationId);
  assert.equal(operation.status, 'drafted'); assert.equal(operation.draftDeleted, true); assert.equal(operation.deletedDraftId, 'draft-1');
  assert.equal(f.repository.listDraftOperations()[0].draftDeleted, true);
});

test('a deleted draft can be drafted again through the existing ledger', async t => {
  const f = await fixture(t); const item = drafted(f.repository, 1);
  await f.service.deleteDrafts({ queueIds: [item.id], confirmed: true });
  const again = f.repository.claimDraftOperation({ queueId: item.id, sendingAccount: account });
  assert.equal(again.status, 'reserved'); assert.equal(again.history.length, 1);
  f.repository.recordDraftOutcome({ operationId: again.id, status: 'drafted', draftId: 'draft-1b' });
  const row = f.repository.getById(item.id);
  assert.equal(row.status, 'drafted'); assert.equal(row.draftId, 'draft-1b');
  assert.equal(f.repository.getDraftOperationById(again.id).draftDeleted, undefined);
});

test('a draft already gone in Gmail (404) is recorded as deleted, not as an error', async t => {
  const f = await fixture(t, { runner: args => ({ sent: 0, profileVerified: true, details: args.payload.drafts.map(d => ({ queueId: d.queueId, status: 'already_gone', deleteAttempted: true })) }) });
  const item = drafted(f.repository, 1);
  const result = await f.service.deleteDrafts({ queueIds: [item.id], confirmed: true });
  assert.equal(result.alreadyGone, 1); assert.equal(result.failed, 0);
  assert.equal(f.repository.getById(item.id).status, 'new');
  assert.match(draftDeleteSummary(result), /1 already gone in Gmail \(recorded as deleted\)\. Nothing was sent\./);
});

test('a Gmail failure gives its real reason, keeps the draft and is not retried', async t => {
  const f = await fixture(t, { runner: args => ({ sent: 0, profileVerified: false, details: args.payload.drafts.map(d => ({ queueId: d.queueId, status: 'failed', deleteAttempted: false, reason: 'invalid_grant' })) }) });
  const item = drafted(f.repository, 1);
  const result = await f.service.deleteDrafts({ queueIds: [item.id], confirmed: true });
  assert.equal(f.calls.length, 1); assert.equal(result.failed, 1);
  assert.equal(result.results[0].message, 'The Gmail draft could not be deleted: invalid_grant. Nothing was sent; no automatic retry.');
  assert.equal(f.repository.getById(item.id).status, 'drafted'); assert.equal(f.repository.getById(item.id).draftId, 'draft-1');
});

test('a worker crash reports its reason for every row and records nothing', async t => {
  const f = await fixture(t, { runner: () => { throw new Error('the draft delete worker timed out; refresh the queue and check Gmail'); } });
  const a = drafted(f.repository, 1), b = drafted(f.repository, 2);
  const result = await f.service.deleteDrafts({ queueIds: [a.id, b.id], confirmed: true });
  assert.equal(f.calls.length, 1); assert.equal(result.failed, 2);
  assert.match(result.results[0].message, /timed out; refresh the queue and check Gmail\. Nothing was sent; no automatic retry\./);
  assert.equal(f.repository.getById(a.id).status, 'drafted');
});

test('bulk deletion acts only on rows with drafts and skips the rest with a reason', async t => {
  const f = await fixture(t); const a = drafted(f.repository, 1), b = drafted(f.repository, 2);
  const [plain] = f.repository.addMany([queueItem(3)]).items;
  const result = await f.service.deleteDrafts({ queueIds: [a.id, plain.id, b.id], confirmed: true });
  assert.equal(result.deleted, 2); assert.equal(result.skipped, 1);
  assert.equal(f.calls.length, 1); assert.deepEqual(f.calls[0].payload.drafts.map(d => d.draftId), ['draft-1', 'draft-2']);
  assert.equal(result.results.find(r => r.queueId === plain.id).message, 'This row has no Gmail draft to delete.');
  // Deleting again is refused per row (nothing left to delete), with no Gmail call.
  const again = await f.service.deleteDrafts({ queueIds: [a.id], confirmed: true });
  assert.equal(again.skipped, 1); assert.equal(f.calls.length, 1);
});

test('deletion needs confirmation and the draft feature switched on, before any Gmail call', async t => {
  const f = await fixture(t); const item = drafted(f.repository, 1);
  await assert.rejects(f.service.deleteDrafts({ queueIds: [item.id] }), /Confirm the Delete drafts action/);
  const off = await fixture(t, { flag: 'false' }); const other = drafted(off.repository, 1);
  await assert.rejects(off.service.deleteDrafts({ queueIds: [other.id], confirmed: true }), /disabled/);
  assert.equal(f.calls.length + off.calls.length, 0);
});

test('a deleted draft no longer blocks a fresh send of the row', async t => {
  const f = await fixture(t); const item = drafted(f.repository, 1);
  await f.service.deleteDrafts({ queueIds: [item.id], confirmed: true });
  const found = f.repository.findDraftOperation({ applicationKey: item.applicationKey, email: item.email, sendingAccount: account });
  assert.equal(found.draftDeleted, true);
});

test('the draft-delete route returns per-row results and states that nothing was sent on errors', async t => {
  const repository = createOutreachRepository({ filePath: ':memory:' });
  let received = null, failWith = null;
  const port = { getStatus: () => ({}), async deleteDrafts(values) { received = values; if (failWith) throw failWith;
    return { sent: false, deleted: 1, alreadyGone: 0, failed: 0, skipped: 0, results: [{ queueId: 'q1', outcome: 'deleted', message: 'Gmail draft deleted. Nothing was sent.' }] }; } };
  const handler = createOutreachHttpHandler({ repository, contactStore: {}, getReview: () => null, gmailDraftCreationPort: port, gmailMailboxPort: { getStatus: () => ({}) }, gmailSendPort: { getStatus: () => ({}) } });
  const server = createServer((request, response) => { handler(request, response, new URL(request.url, 'http://localhost')).then(h => { if (!h) { response.writeHead(404); response.end(); } }); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); repository.close(); });
  const post = async body => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api/outreach-queue/draft-delete`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, data: await r.json() }; };
  const ok = await post({ queueIds: ['q1'], confirmed: true });
  assert.equal(ok.status, 200); assert.equal(ok.data.deleted, 1); assert.deepEqual(received, { queueIds: ['q1'], confirmed: true });
  failWith = new Error('Unexpected storage failure');
  const failed = await post({ queueIds: ['q1'], confirmed: true });
  assert.equal(failed.status, 503); assert.equal(failed.data.error, 'The Gmail drafts could not be deleted: Unexpected storage failure. Nothing was sent.');
  failWith = Object.assign(new Error('Gmail draft creation is disabled.'), { statusCode: 403 });
  const disabled = await post({ queueIds: ['q1'], confirmed: true });
  assert.equal(disabled.status, 403); assert.match(disabled.data.error, /disabled\. Nothing was sent\./);
});

function fakeSpawn(stdout, code = 0, stderr = '') {
  const spawned = [];
  const spawnImpl = (exe, args) => {
    const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.kill = () => {};
    child.stdin = Object.assign(new EventEmitter(), { end(input) { spawned.push({ args, input: JSON.parse(input) });
      setImmediate(() => { if (stdout) child.stdout.emit('data', Buffer.from(stdout)); if (stderr) child.stderr.emit('data', Buffer.from(stderr)); child.emit('close', code); }); } });
    return child;
  };
  return { spawnImpl, spawned };
}
test('the delete worker runner spawns the delete worker once and passes its stderr reason on failure', async () => {
  const payload = { action: 'delete_drafts', expectedAddress: account, drafts: [{ queueId: 'q1', draftId: 'd1' }] };
  const good = fakeSpawn(JSON.stringify({ sent: 0, details: [{ queueId: 'q1', status: 'deleted' }] }));
  const result = await runGmailDraftDeleteWorker({ payload, spawnImpl: good.spawnImpl });
  assert.equal(result.details[0].status, 'deleted'); assert.equal(good.spawned.length, 1);
  assert.match(good.spawned[0].args[0], /gmail_delete_draft_worker\.py$/);
  const bad = fakeSpawn('', 1, 'Draft delete worker rejected its request: invalid_grant');
  await assert.rejects(runGmailDraftDeleteWorker({ payload, spawnImpl: bad.spawnImpl }), /invalid_grant/);
  assert.equal(bad.spawned.length, 1);
  await assert.rejects(runGmailDraftDeleteWorker({ payload: { action: 'send', drafts: [] } }), /delete_drafts/);
});

test('only drafted rows with a Gmail draft ID are deletable in the browser', () => {
  assert.equal(deletableDraft({ status: 'drafted', draftId: 'd1' }), true);
  assert.equal(deletableDraft({ status: 'drafted', draftId: null }), false);
  assert.equal(deletableDraft({ status: 'new', draftId: 'd1' }), false);
});

test('draft deletions are kept in their own file: the outreach.db schema is unchanged', async t => {
  const { DatabaseSync } = await import('node:sqlite');
  const { DRAFT_DELETIONS_FILE } = await import('../../src/infrastructure/outreach/sqlite-outreach-repository.js');
  const folder = await mkdtemp(path.join(tmpdir(), 'draft-deletions-file-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'outreach.db');
  const schema = target => { const db = new DatabaseSync(target, { readOnly: true }); try { return db.prepare('SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type,name').all(); } finally { db.close(); } };
  const repository = createOutreachRepository({ filePath: file });
  const item = drafted(repository, 1);
  const before = JSON.stringify(schema(file));
  assert.ok(!before.includes('outreach_gmail_draft_deletions'), 'outreach.db holds no deletions table');
  const mailboxPort = { getStatus: () => ({ mailboxCheckEnabled: true, configurationReady: true, configuredFromAddress: account }), async check() {} };
  const service = createConfirmedGmailDraftService({ repository, mailboxPort, env: { ENABLE_GMAIL_DRAFT_CREATION: 'true', CV_FOLDER: folder },
    deleteRunner: async args => ({ sent: 0, details: args.payload.drafts.map(d => ({ queueId: d.queueId, status: 'deleted' })) }) });
  assert.equal((await service.deleteDrafts({ queueIds: [item.id], confirmed: true })).deleted, 1);
  repository.close();
  assert.equal(JSON.stringify(schema(file)), before, 'deleting a draft does not change the outreach.db schema');
  assert.ok(JSON.stringify(schema(path.join(folder, DRAFT_DELETIONS_FILE))).includes('outreach_gmail_draft_deletions'));
  const reopened = createOutreachRepository({ filePath: file });
  try {
    assert.equal(reopened.getById(item.id).status, 'new');
    assert.equal(reopened.getDraftOperationById(item.draftOperationId).draftDeleted, true);
  } finally { reopened.close(); }
});

test('a deletion recorded without releasing its row is finished on the next Delete, without calling Gmail', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'draft-delete-repair-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const item = { id: 'q1', email: 'person@example.test', status: 'drafted', draftId: 'draft-1', draftOperationId: 'op1' };
  const recorded = [], calls = [];
  const repository = { getById: () => item, findDraftOperation() {}, claimDraftOperation() {}, recordDraftOutcome() {},
    getDraftOperationById: () => ({ id: 'op1', queueId: 'q1', status: 'drafted', sendingAccount: account, draftDeleted: true, deletedDraftId: 'draft-1', deletionOutcome: 'deleted' }),
    recordDraftDeletion(value) { recorded.push(value); return value; } };
  const service = createConfirmedGmailDraftService({ repository, env: { ENABLE_GMAIL_DRAFT_CREATION: 'true', CV_FOLDER: root },
    mailboxPort: { getStatus: () => ({ mailboxCheckEnabled: true, configurationReady: true, configuredFromAddress: account }) },
    deleteRunner: async args => { calls.push(args); throw new Error('Gmail must not be called'); } });
  const result = await service.deleteDrafts({ queueIds: ['q1'], confirmed: true });
  assert.equal(calls.length, 0); assert.deepEqual(recorded, [{ operationId: 'op1', draftId: 'draft-1', outcome: 'deleted' }]);
  assert.equal(result.alreadyGone, 1); assert.match(result.results[0].message, /already recorded as deleted; the row is back to new\. Nothing was sent\./);
});
