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

// A fake application page with an outreach queue: rows from the queue API, and a Draft button the test drives.
function queuePage({items, onDraft = () => {}, clock}) {
  const storage = new Map();
  const localStorage = {getItem: k => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k)};
  class El { constructor() { this.style = {}; this.dataset = {}; } setAttribute() {} addEventListener() {} append() {} replaceChildren() {} remove() {} }
  const statusLine = {textContent: ''};
  const section = {querySelector: s => (s === '.outreach-queue-status' ? statusLine : null), querySelectorAll: () => items.map(() => ({})), scrollIntoView() {}};
  const page = {clicks: 0, statusLine};
  const draft = {disabled: false, closest: () => section, click: () => { page.clicks++; onDraft(page, draft); }};
  const all = {checked: true};
  const doc = {body: new El(), createElement: () => new El(), createTextNode: t => t, getElementById: () => null, addEventListener() {},
    querySelector: s => (s === '.queue-select-all' ? all : s === '[data-queue-action="draft-direct"]' ? draft : s === 'input[name="reviewId"]' ? {value: 'r1'} : null),
    querySelectorAll: () => [], defaultView: {localStorage, location: {pathname: '/'}, navigator: {}, Event: class { constructor(t) { this.type = t; } }}};
  const fetchImpl = async () => ({ok: true, json: async () => ({ok: true, items})});
  const automation = createAutomation(doc, {fetchImpl, wait: async ms => { clock.t += ms; }, now: () => clock.t, sound: {play() {}}});
  automation.write({...startRun({maxUsd: 0.1, now: 1}), step: 'draft', done: [], reviewId: 'r1'});
  page.automation = automation; page.run = () => JSON.parse(storage.get(RUN_KEY) || 'null');
  return page;
}

test('when every row already has a draft or was sent, the draft step finishes without clicking Draft', async () => {
  const page = queuePage({items: [{status: 'drafted'}, {status: 'sent'}, {status: 'sent'}], clock: {t: 10}});
  assert.equal(await page.automation.steps.draft(page.automation.read()), 'next');
  assert.equal(page.clicks, 0);
  assert.equal(page.run().status, 'finished');
});

test('a long queue keeps waiting while drafts progress, however long it takes in total', async () => {
  // 22 rows at 30 seconds each is 11 minutes: longer than the old fixed allowance of 25 seconds a row.
  const clock = {t: 10};
  const items = Array.from({length: 22}, () => ({status: 'new'}));
  const page = queuePage({items, clock, onDraft: (p, draft) => {
    draft.disabled = true; const start = clock.t;
    Object.defineProperty(p.statusLine, 'textContent', {get: () => {
      const n = Math.floor((clock.t - start) / 30000) + 1;
      if (n > 22) { draft.disabled = false; for (const i of items) i.status = 'drafted'; return '22 draft(s) created; 0 error(s). Nothing sent.'; }
      return `Creating draft ${n} of 22. Do not repeat the action.`;
    }});
  }});
  const run = {...page.automation.read(), acknowledged: 'draft'};
  assert.equal(await page.automation.steps.draft(run), 'next');
  assert.equal(page.clicks, 1);
  assert.ok(clock.t > 22 * 30000, 'waited for every draft');
});

test('the automation is complete only once every row has its Gmail draft; it never sends', async () => {
  const clock = {t: 10};
  const items = [{status: 'new'}, {status: 'new'}];
  const page = queuePage({items, clock, onDraft: (p, draft) => { items[0].status = 'drafted'; p.statusLine.textContent = '2 draft(s) created; 0 error(s). Nothing sent.'; }});
  assert.equal(await page.automation.steps.draft(page.automation.read()), 'stopped');
  assert.match(page.run().message, /^1 queue row\(s\) of this application still have no Gmail draft\..*Nothing was sent\.$/);
  items[1].status = 'drafted';
  const done = queuePage({items, clock, onDraft: () => { throw new Error('nothing left to draft'); }});
  assert.equal(await done.automation.steps.draft(done.automation.read()), 'next');
  assert.equal(done.run().status, 'finished');
  assert.equal(done.run().step, 'review');
});

test('drafting with no progress for three minutes stops and says nothing was sent', async () => {
  const clock = {t: 10};
  const page = queuePage({items: [{status: 'new'}], clock, onDraft: (p, draft) => { draft.disabled = true; p.statusLine.textContent = 'Creating draft 1 of 1. Do not repeat the action.'; }});
  assert.equal(await page.automation.steps.draft(page.automation.read()), 'stopped');
  assert.match(page.run().message, /^Gmail drafts are still being created \(Creating draft 1 of 1\..*no progress for 3 minutes.*Nothing was sent\.$/);
  assert.ok(clock.t < 10 * 60000, 'stopped after the stall, not after an hour');
});
