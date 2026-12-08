import test from 'node:test';
import assert from 'node:assert/strict';
import {createAutomation, draftOutcome, RUN_KEY} from '../../src/interfaces/http/application-automation.js';
import {startRun} from '../../src/domain/workflow/automation-run.js';

test('drafts created with no errors complete the step', () => {
  assert.deepEqual(draftOutcome('3 draft(s) created; 0 error(s). Nothing sent.\nq1: draft d1; message m1'), {kind: 'done', created: 3});
});

test('a failed draft names the first error and says nothing was sent', () => {
  const outcome = draftOutcome('1 draft(s) created; 1 error(s). Nothing sent.\nq1: draft d1; message m1\nq2: Gmail draft attachment missing');
  assert.equal(outcome.kind, 'failed');
  assert.match(outcome.text, /1 draft\(s\) created, 1 failed: Gmail draft attachment missing/);
});

test('a Send batch that finished in the same queue is reported as sent, never as "nothing was sent"', () => {
  const outcome = draftOutcome('Batch finished: 12 confirmed sent · 0 uncertain · 0 skipped/not sent. See Batch results.');
  assert.equal(outcome.kind, 'sent');
  assert.equal(outcome.sent, 12);
  assert.match(outcome.text, /12 email\(s\) were confirmed sent/);
  assert.match(outcome.text, /the automation sent nothing itself/);
  assert.doesNotMatch(outcome.text, /Nothing was sent/);
  assert.equal(draftOutcome('Background run finished: 4 sent of 5. See Batch results.').sent, 4);
});

test('any other status is an error that says the automation sent nothing', () => {
  const outcome = draftOutcome('Gmail draft creation is switched off.');
  assert.equal(outcome.kind, 'error');
  assert.equal(outcome.text, 'Gmail drafts were not created: Gmail draft creation is switched off. The automation sent nothing.');
});

test('the draft step does not click Draft while the queue is busy with a Send batch', async () => {
  const storage = new Map();
  const localStorage = {getItem: k => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k)};
  const statusLine = {textContent: 'Sending in the background 3/12 · batch 1/1. You can use other pages meanwhile; no automatic retries.'};
  const section = {querySelector: s => (s === '.outreach-queue-status' ? statusLine : null), querySelectorAll: () => [], scrollIntoView() {}};
  let clicked = false;
  const draft = {disabled: true, closest: () => section, click: () => { clicked = true; }};
  const all = {checked: false};
  class El { constructor() { this.style = {}; this.dataset = {}; } setAttribute() {} addEventListener() {} append() {} replaceChildren() {} remove() {} }
  const doc = {body: new El(), createElement: () => new El(), createTextNode: t => t, getElementById: () => null, addEventListener() {}, querySelector:s => (s === '.queue-select-all' ? all : s === '[data-queue-action="draft-direct"]' ? draft : null), querySelectorAll: () => [],
    defaultView: {localStorage, location: {pathname: '/'}, navigator: {}}};
  const automation = createAutomation(doc, {wait: async () => {}, now: () => 5, sound: {play() {}}});
  automation.write({...startRun({maxUsd: 0.1, now: 1}), step: 'draft', done: []});
  assert.equal(await automation.steps.draft(automation.read()), 'stopped');
  assert.equal(clicked, false, 'Draft was not clicked');
  const run = JSON.parse(storage.get(RUN_KEY));
  assert.match(JSON.stringify(run), /The outreach queue is busy \(Sending in the background 3\/12/);
  assert.match(JSON.stringify(run), /The automation sent nothing/);
});
