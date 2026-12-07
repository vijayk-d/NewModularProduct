import test from 'node:test';
import assert from 'node:assert/strict';
import {outreachErrorMessage} from '../../src/interfaces/http/outreach-queue-http.js';

const expired = Object.assign(new Error('Gmail signature could not be verified/read: Google sign-in for Gmail failed (invalid_grant): the saved authorisation has expired or was revoked. Re-authorise Gmail. No unsigned fallback was used.'), {code: 'GMAIL_AUTH_EXPIRED'});

test('an expired Gmail sign-in says so, not "storage unavailable"', () => {
  const message = outreachErrorMessage({error: expired});
  assert.match(message, /invalid_grant.*Re-authorise Gmail/);
  assert.match(message, /Nothing was sent; the queue is unchanged\.$/);
  assert.doesNotMatch(message, /storage/i);
});

test('other messages are unchanged', () => {
  assert.equal(outreachErrorMessage({error: new Error('disk I/O error')}), 'Outreach storage is unavailable. Check the server terminal; do not delete the database.');
  assert.equal(outreachErrorMessage({error: Object.assign(new Error('Pick a row.'), {statusCode: 400})}), 'Pick a row.');
  assert.match(outreachErrorMessage({error: expired, draftFailure: true}), /^The Gmail draft could not be created: Gmail signature/);
});
