import test from 'node:test';
import assert from 'node:assert/strict';
import {createAutomation, RUN_KEY} from '../../src/interfaces/http/application-automation.js';
import {startRun} from '../../src/domain/workflow/automation-run.js';

// A fake application page straight after polishing, with the proposal's apply form.
function applyPage({overLength}) {
  const storage = new Map();
  const localStorage = {getItem: k => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k)};
  class El { constructor() { this.style = {}; this.dataset = {}; } setAttribute() {} addEventListener() {} append() {} replaceChildren() {} remove() {} scrollIntoView() {} }
  const page = {submits: 0}, form = new El(), proposal = new El();
  if (overLength) form.dataset.overLength = 'true';
  form.querySelector = () => null; form.requestSubmit = () => { page.submits++; };
  const doc = {body: new El(), createElement: () => new El(), createTextNode: t => t, addEventListener() {},
    getElementById: id => (id === 'apply-refinement-form' ? form : id === 'proposed-cover-letter' ? proposal : null),
    querySelector: () => null, querySelectorAll: () => [], defaultView: {localStorage, location: {pathname: '/'}, navigator: {}}};
  const automation = createAutomation(doc, {wait: async () => {}, now: () => 5, sound: {play() {}}});
  automation.write({...startRun({maxUsd: 0.1, now: 1}), step: 'apply', done: []});
  return Object.assign(page, {automation, run: () => JSON.parse(storage.get(RUN_KEY))});
}

test('a polished letter over the word limit stops the run for a length check, and applies once you continue', async () => {
  const page = applyPage({overLength: true});
  assert.equal(await page.automation.steps.apply(page.automation.read()), 'stopped');
  assert.equal(page.submits, 0, 'not applied before you have checked it');
  assert.equal(page.run().step, 'apply');
  assert.match(page.run().message, /over the word limit\. Check its length/);
  assert.equal(await page.automation.steps.apply({...page.automation.read(), acknowledged: 'apply'}), 'navigating');
  assert.equal(page.submits, 1);
});

test('a polished letter within the limit is applied without a stop', async () => {
  const page = applyPage({overLength: false});
  assert.equal(await page.automation.steps.apply(page.automation.read()), 'navigating');
  assert.equal(page.submits, 1);
});
