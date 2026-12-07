import test from 'node:test';
import assert from 'node:assert/strict';
import {errorFix, withFix} from '../../src/domain/errors/error-fixes.js';
import {outreachErrorMessage} from '../../src/interfaces/http/outreach-queue-http.js';

test('an expired Gmail sign-in gets the reset steps, by code or by Google\'s invalid_grant reason', () => {
  for (const input of [{code: 'GMAIL_AUTH_EXPIRED'}, {code: 'GMAIL_OAUTH_REVOKED'}, {code: 'GMAIL_DRAFT_FAILED', message: 'Google sign-in for Gmail failed (invalid_grant)'}]) {
    const fix = errorFix(input);
    assert.ok(fix, JSON.stringify(input));
    assert.ok(fix.steps.some(s => s.includes('Gmail token: reset (expired or revoked)')));
    assert.ok(fix.links.some(l => l.href === '/maintenance'));
  }
});

test('a failed response carries the steps in its text and as a structured fix; others are untouched', () => {
  const error = Object.assign(new Error('Gmail signature could not be verified/read: Google sign-in for Gmail failed (invalid_grant).'), {code: 'GMAIL_AUTH_EXPIRED'});
  const payload = withFix({ok: false, code: error.code, error: outreachErrorMessage({error})});
  assert.match(payload.error, /Nothing was sent; the queue is unchanged\. How to fix: 1\. Stop JobApp/);
  assert.equal(payload.fix.title, 'Google sign-in for Gmail has expired or was revoked.');
  assert.equal(withFix(payload), payload, 'never added twice');
  const ok = {ok: true, items: []};
  assert.equal(withFix(ok), ok);
  const unknown = {ok: false, code: 'SOMETHING_NEW', error: 'Odd.'};
  assert.equal(withFix(unknown), unknown);
});

test('AI timeouts, refused keys and credit limits each get their own advice; none suggests an automatic retry', () => {
  assert.match(errorFix({code: 'REPLY_TIMEOUT'}).title, /did not answer in time/);
  assert.match(errorFix({code: 'CV_POLISH_PROVIDER_FAILED', message: 'The polishing service refused the request (HTTP 401).'}).title, /refused the API key/);
  assert.match(errorFix({code: 'ADVERT_PROVIDER_FAILED', message: 'The advert reader refused the request (HTTP 429).'}).title, /credit or rate limits/);
  assert.equal(errorFix({code: 'ADVERT_PROVIDER_FAILED', message: 'HTTP 500'}), null);
  for (const fix of [errorFix({code: 'REPLY_TIMEOUT'}), errorFix({code: 'OUTREACH_ERROR', message: 'Outreach storage is unavailable.'})]) assert.ok(!fix.steps.join(' ').match(/automatic(ally)? retr/i) || /Nothing was retried/.test(fix.steps.join(' ')));
});

test('storage failures say not to delete the database and point at the System check', () => {
  const fix = errorFix({code: 'OUTREACH_ERROR', message: 'Outreach storage is unavailable. Check the server terminal; do not delete the database.'});
  assert.equal(errorFix({code: 'OUTREACH_ERROR', message: 'The Gmail draft could not be created: the CV is open in Word.'}), null, 'a Gmail draft failure is not a storage problem');
  assert.match(fix.steps[0], /Do not delete or replace any database/);
  assert.ok(fix.links.some(l => l.href === '/system-check'));
});
