import test from 'node:test';
import assert from 'node:assert/strict';
import {preflightReason} from '../../src/application/gmail-send-service.js';

test('a failed Gmail sign-in says how to fix it', () => {
  const text = preflightReason({error: 'SEND_PREFLIGHT_FAILED', reason: 'GMAIL_SIGN_IN_FAILED', detail: 'invalid_grant'});
  assert.match(text, /Gmail sign-in failed \(invalid_grant\)/);
  assert.match(text, /Re-authorise Gmail/);
});

test('a Gmail error names its status', () => {
  assert.match(preflightReason({error: 'SEND_PREFLIGHT_FAILED', reason: 'GMAIL_HTTP_ERROR', status: 403}), /error 403/);
});

test('a message problem shows the worker reason', () => {
  const text = preflightReason({error: 'SEND_PREFLIGHT_FAILED', reason: 'MESSAGE_INVALID', detail: 'Selected CV must be an existing PDF/DOCX beneath CV_FOLDER.'});
  assert.match(text, /could not be prepared \(Selected CV must be/);
});

test('an older worker without a reason keeps the plain code', () => {
  assert.equal(preflightReason({error: 'SEND_PREFLIGHT_FAILED'}), 'SEND_PREFLIGHT_FAILED');
  assert.equal(preflightReason({}), 'invalid receipt');
});

test('a 403 shows Google\'s reason and the step, and a missing permission points to Gmail read access', () => {
  const text = preflightReason({error: 'SEND_PREFLIGHT_FAILED', reason: 'GMAIL_HTTP_ERROR', status: 403, step: 'gmail', detail: 'Request had insufficient authentication scopes.'});
  assert.match(text, /Gmail refused reading the Gmail draft \(error 403: Request had insufficient authentication scopes\)/);
  assert.match(text, /Gmail read access: check/);
  assert.match(preflightReason({reason: 'GMAIL_HTTP_ERROR', status: 403, step: 'sign-in', detail: 'User-rate limit exceeded.'}), /checking the sending mailbox.*sending limit/);
  assert.match(preflightReason({reason: 'GMAIL_HTTP_ERROR', status: 403, detail: 'Something new.'}), /Nothing was sent\. Google.s reason above/);
});
