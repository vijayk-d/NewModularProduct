import test from 'node:test';
import assert from 'node:assert/strict';
import {applicationCompletion, COMPLETION_RULE} from '../../src/domain/workflow/application-completion.js';

test('nothing recorded is in progress', () => {
  const r = applicationCompletion();
  assert.equal(r.status, 'in_progress');
  assert.equal(r.label, 'In progress');
});

test('queued, failed or uncertain mail alone stays in progress', () => {
  for (const s of ['new', 'draft_creating', 'draft_failed', 'draft_unknown', 'send_unknown'])
    assert.equal(applicationCompletion({mailStatuses: [s]}).status, 'in_progress', s);
});

test('each signal on its own makes the application complete', () => {
  assert.equal(applicationCompletion({outcome: {label: 'Interview'}}).status, 'complete');
  assert.equal(applicationCompletion({exported: true}).status, 'complete');
  assert.equal(applicationCompletion({mailStatuses: ['new', 'drafted']}).status, 'complete');
  assert.equal(applicationCompletion({mailStatuses: ['sent']}).status, 'complete');
});

test('reason names the signals found', () => {
  const r = applicationCompletion({outcome: {label: 'Applied'}, exported: true, mailStatuses: ['drafted', 'sent']});
  assert.equal(r.reason, 'Complete: outcome recorded, application pack exported, email sent.');
  assert.match(applicationCompletion({mailStatuses: ['drafted']}).reason, /Gmail draft created/);
});

test('rule text describes every signal', () => {
  for (const word of ['outcome', 'exported', 'Gmail draft', 'email', 'in progress']) assert.ok(COMPLETION_RULE.includes(word), word);
});
