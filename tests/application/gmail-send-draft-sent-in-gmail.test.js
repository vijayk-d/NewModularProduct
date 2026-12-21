import test from 'node:test';
import assert from 'node:assert/strict';
import {createGmailSendService} from '../../src/application/gmail-send-service.js';

const account = 'sender@business.test';
function fixture(reply, {recordFails = false} = {}) {
  const item = {id: 'q', applicationKey: 'app', status: 'drafted', email: 'zoe@business.test', firstname: 'Zoe', subject: 'Application', bodyPlainText: 'Dear Zoe,\n\nText.', bodyHtml: 'Dear Zoe,<br>Text.', attachment: {relativePath: 'cv.pdf'},
    draftId: 'draft-1', messageId: 'm1', draftOperationId: 'op-1', sendingAccount: account};
  const payloads = [], recorded = [];
  const repository = {
    getById: () => structuredClone(item), findDraftOperation: () => null,
    getDraftOperationById: id => id === 'op-1' ? {createdAt: '2026-12-10T09:00:00.000Z'} : null,
    getSendState: () => ({blocked: false, hasSent: false, retryAllowed: false, last: null}),
    claimSendAttempt() { throw new Error('must not claim a send'); }, finishSendAttempt() { throw new Error('must not finish a send'); },
    recordConfirmedSend(v) { if (recordFails) throw new Error('disk'); recorded.push(v); item.status = 'sent'; }
  };
  const service = createGmailSendService({repository, env: {ENABLE_GMAIL: 'true', ENABLE_GMAIL_SENDING: 'true'},
    mailboxPort: {getStatus: () => ({mailboxCheckEnabled: true, configurationReady: true, configuredFromAddress: account})},
    runner: async ({payload}) => { payloads.push(payload); if (payload.action !== 'prepare') throw new Error('must not commit'); return reply; }});
  return {service, payloads, recorded, item};
}

test('a draft already sent from Gmail is recorded as a confirmed send, and nothing is sent again', async () => {
  const f = fixture({ok: false, sent: false, sendingAttempted: false, error: 'DRAFT_SENT_IN_GMAIL', sentInGmail: true, sendingAccount: account, messageId: 'm1', threadId: 't1'});
  await assert.rejects(f.service.prepare({queueId: 'q'}), e => e.code === 'SENT_IN_GMAIL' && e.recorded === true && e.messageId === 'm1' && /Already sent from Gmail: recorded as sent \(message m1\)\. Nothing was sent again\./.test(e.message));
  assert.deepEqual(f.recorded, [{queueId: 'q', sendingAccount: account, messageId: 'm1', threadId: 't1'}]);
  assert.equal(f.payloads.length, 1);
  assert.deepEqual([f.payloads[0].draftMessageId, f.payloads[0].draftSubject, f.payloads[0].draftCreatedAt], ['m1', 'Application', Date.parse('2026-12-10T09:00:00.000Z')]);
});

test('a receipt for another mailbox or a bad id is not recorded', async () => {
  for (const reply of [{sendingAccount: 'other@business.test', messageId: 'm1'}, {sendingAccount: account, messageId: 'local-1'}]) {
    const f = fixture({ok: false, sent: false, sendingAttempted: false, error: 'DRAFT_SENT_IN_GMAIL', sentInGmail: true, ...reply});
    await assert.rejects(f.service.prepare({queueId: 'q'}), /invalid Gmail sent receipt/);
    assert.deepEqual(f.recorded, []);
  }
});

test('if recording fails, the message says it was sent from Gmail and must not be resent', async () => {
  const f = fixture({ok: false, sent: false, sendingAttempted: false, error: 'DRAFT_SENT_IN_GMAIL', sentInGmail: true, sendingAccount: account, messageId: 'm1'}, {recordFails: true});
  await assert.rejects(f.service.prepare({queueId: 'q'}), e => e.code === 'SENT_IN_GMAIL' && /do not resend/.test(e.message));
});

test('a draft gone from Gmail with no sent copy explains itself instead of a bare code', async () => {
  const f = fixture({ok: false, sent: false, sendingAttempted: false, error: 'DRAFT_NOT_FOUND'});
  await assert.rejects(f.service.prepare({queueId: 'q'}), /Gmail draft is no longer there and no matching sent email was found/);
  assert.deepEqual(f.recorded, []);
});
