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
