import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough, Writable} from 'node:stream';
import {readGmailSignature, signatureFailureReason} from '../../src/application/gmail-message-presentation.js';
import {createReplyThreadsStore} from '../../src/infrastructure/applications/sqlite-reply-threads-store.js';
import {createRecruiterReplyService, createReplyDraftPreparer} from '../../src/application/recruiter-reply.js';

// Synthetic addresses only. No network: the worker process and Gmail writer are fakes.
const account = 'me@example.test';
const expired = {ok: false, code: 'GMAIL_AUTH_EXPIRED', reason: 'Google sign-in for Gmail failed (invalid_grant): the saved authorisation has expired or was revoked. Re-authorise Gmail.'};
function fakeSpawn(value, exitCode = 1) {
  return () => {
    const child = new EventEmitter();
    child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.kill = () => {};
    child.stdin = new Writable({write(c, e, cb) { cb(); }, final(cb) { cb(); setImmediate(() => { child.stdout.end(typeof value === 'string' ? value : JSON.stringify(value)); child.emit('close', exitCode); }); }});
    return child;
  };
}

test('the worker reason is shown when the signature cannot be read', async () => {
  await assert.rejects(readGmailSignature({expectedAddress: account, env: {}, spawnImpl: fakeSpawn(expired)}), error => {
    assert.match(error.message, /invalid_grant.*Re-authorise Gmail.*No unsigned fallback/);
    assert.equal(error.reason, expired.reason);
    assert.equal(error.code, 'GMAIL_AUTH_EXPIRED');
    return true;
  });
});

test('unsafe or missing reasons fall back to the generic message', async () => {
  assert.equal(signatureFailureReason({reason: 'Mailbox other@example.test'}), '');
  assert.equal(signatureFailureReason({reason: 'a\nb'}), '');
  assert.equal(signatureFailureReason({reason: 'x'.repeat(301)}), '');
  assert.equal(signatureFailureReason(null), '');
  for (const out of ['not json', {ok: false, code: 'GMAIL_SIGNATURE_READ_FAILED'}]) {
    await assert.rejects(readGmailSignature({expectedAddress: account, env: {}, spawnImpl: fakeSpawn(out)}), error => {
      assert.equal(error.message, 'Gmail signature could not be verified/read. No unsigned fallback was used.');
      assert.equal(error.reason, undefined);
      return true;
    });
  }
});

test('Reply assistant says why the signature failed and makes no draft', async () => {
  const store = createReplyThreadsStore({filePath: ':memory:'}), calls = [];
  store.addFound('r1', [{messageId: 'm1', threadId: 't1', fromAddress: 'recruiter@agency.test', fromName: 'Test Recruiter', subject: 'Role', receivedAt: '2026-11-29T10:00:00Z', snippet: 'Hello', bodyText: 'Hello'}]);
  const reader = () => readGmailSignature({expectedAddress: account, env: {}, spawnImpl: fakeSpawn(expired)});
  const service = createRecruiterReplyService({reviews: new Map([['r1', {formData: {}}]]), replyStore: store, mailbox: account,
    draftWriter: async a => { calls.push(a); return {ok: true, draftId: 'd'}; },
    prepareDraft: createReplyDraftPreparer({mailbox: account, env: {ENABLE_GMAIL_SIGNATURE: 'true'}, signatureReader: reader})});
  await assert.rejects(service.createGmailDraft('r1', {messageId: 'm1', bodyPlainText: 'Thank you.'}), error => {
    assert.match(error.message, /^Your Gmail signature could not be read: Google sign-in for Gmail failed \(invalid_grant\).*No Gmail draft was made\.$/);
    assert.equal(error.code, 'REPLY_GMAIL_AUTH_EXPIRED');
    assert.equal(error.statusCode, 502);
    return true;
  });
  assert.equal(calls.length, 0);
});
