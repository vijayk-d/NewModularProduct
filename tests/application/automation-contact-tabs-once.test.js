import test from 'node:test';
import assert from 'node:assert/strict';
import {createAutomation, RUN_KEY} from '../../src/interfaces/http/application-automation.js';
import {startRun} from '../../src/domain/workflow/automation-run.js';

// A minimal page: enough elements for the progress panel, two search-tab buttons that count their clicks.
class El {
  constructor(tag) { this.tag = tag; this.style = {}; this.dataset = {}; this.children = []; this.textContent = ''; }
  setAttribute() {} addEventListener() {} append(...c) { this.children.push(...c); } replaceChildren(...c) { this.children = c; } remove() {} after() {}
  querySelector() { return null; } querySelectorAll() { return []; } dispatchEvent() { return true; } closest() { return null; }
}
function page(storage) {
  const company = Object.assign(new El('button'), {textContent: 'Company People tab', clicks: 0}), global = Object.assign(new El('button'), {textContent: 'LinkedIn people search', clicks: 0});
  for (const b of [company, global]) { b.dataset.openSearchTabs = '[]'; b.dataset.tabsAttached = 'true'; b.click = () => { b.clicks++; b.dataset.openSearchTabsNext = '0'; b.dataset.openSearchTabsBlocked = String(b.blockNext === true); b.blockNext = false; }; }
  const box = Object.assign(new El('input'), {checked: true});
  const doc = {
    body: new El('body'), createElement: t => new El(t), createTextNode: t => t,
    getElementById: () => null,
    querySelector: s => (s === 'input[name="reviewId"]' ? {value: 'r1'} : null),
    querySelectorAll: s => (s === '[data-open-search-tabs]' ? [company, global] : s === '[data-auto-import-tabs]' ? [box] : []),
    defaultView: {localStorage: storage, Event: class { constructor(type) { this.type = type; } }, location: {pathname: '/'}, navigator: {}}
  };
  return {doc, company, global};
}
function memoryStorage() { const m = new Map(); return {getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k)}; }

test('the contacts step opens only the company People tabs, once per run, even when the step runs again', async () => {
  const storage = memoryStorage();
  storage.setItem(RUN_KEY, JSON.stringify({...startRun({maxUsd: 0.1, now: 1000}), step: 'contacts', reviewId: 'r1'}));
  const contactsOnce = async () => {
    const {doc, company, global} = page(storage);
    let t = 1000;
    // The first wait ends the run, so the step stops waiting for imports and returns.
    const automation = createAutomation(doc, {now: () => (t += 10), fetchImpl: async () => ({ok: true, json: async () => ({ok: true, linked: [], unlinked: []})}),
      wait: async () => { const r = JSON.parse(storage.getItem(RUN_KEY)); storage.setItem(RUN_KEY, JSON.stringify({...r, status: 'stopped'})); }});
    const outcome = await automation.steps.contacts(automation.read());
    const r = JSON.parse(storage.getItem(RUN_KEY)); storage.setItem(RUN_KEY, JSON.stringify({...r, status: 'running'}));
    return {outcome, clicks: [company.clicks, global.clicks]};
  };
  const first = await contactsOnce();
  assert.deepEqual(first.clicks, [1, 0], 'only the company People tab is opened, never the global LinkedIn people search');
  assert.ok(JSON.parse(storage.getItem(RUN_KEY)).contactTabsOpenedAt, 'the run records that the tabs were opened');
  // A page reload or a second app tab runs the step again: it waits for contacts without reopening the tabs.
  const again = await contactsOnce();
  assert.deepEqual(again.clicks, [0, 0]);
});

test('without a company People tab the contacts step skips instead of opening the global search', async () => {
  const storage = memoryStorage();
  storage.setItem(RUN_KEY, JSON.stringify({...startRun({maxUsd: 0.1, now: 1000}), step: 'contacts', reviewId: 'r1'}));
  const {doc, global} = page(storage);
  const all = doc.querySelectorAll;
  doc.querySelectorAll = s => (s === '[data-open-search-tabs]' ? [global] : all(s));
  const automation = createAutomation(doc, {now: () => 2000, fetchImpl: async () => ({ok: true, json: async () => ({ok: true})}), wait: async () => {}});
  assert.equal(await automation.steps.contacts(automation.read()), 'next');
  assert.equal(global.clicks, 0);
  const run = JSON.parse(storage.getItem(RUN_KEY));
  assert.ok(run.done.includes('contacts'));
  assert.match(run.warnings.join(' '), /No company People tab/);
});

test('when the browser blocks every LinkedIn tab the run stops and says so, and Continue automation opens them', async () => {
  const storage = memoryStorage();
  storage.setItem(RUN_KEY, JSON.stringify({...startRun({maxUsd: 0.1, now: 1000}), step: 'contacts', reviewId: 'r1'}));
  const {doc, company} = page(storage);
  company.dataset.openSearchTabs = JSON.stringify(['u1', 'u2', 'u3', 'u4']);
  company.blockNext = true;
  let t = 1000;
  const automation = createAutomation(doc, {now: () => (t += 10), fetchImpl: async () => ({ok: true, json: async () => ({ok: true, linked: [], unlinked: []})}),
    wait: async () => { const r = JSON.parse(storage.getItem(RUN_KEY)); storage.setItem(RUN_KEY, JSON.stringify({...r, status: 'stopped'})); }});
  assert.equal(await automation.steps.contacts(automation.read()), 'stopped');
  let run = JSON.parse(storage.getItem(RUN_KEY));
  assert.equal(company.clicks, 1);
  assert.equal(run.contactTabsBlocked, true);
  assert.match(run.message, /^The browser blocked the LinkedIn tabs/);
  // Continue automation (acknowledged) opens them again, this time allowed, then waits for contacts.
  storage.setItem(RUN_KEY, JSON.stringify({...run, status: 'running', acknowledged: 'contacts'}));
  await automation.steps.contacts(automation.read());
  run = JSON.parse(storage.getItem(RUN_KEY));
  assert.equal(company.clicks, 2, 'Continue opened the tabs');
  assert.equal(run.contactTabsBlocked, false);
});

test('a minimised panel opens again when the run stops and needs you, but not for your own Pause', async () => {
  const {stopRun, pauseRun} = await import('../../src/domain/workflow/automation-run.js');
  const storage = memoryStorage();
  const {doc} = page(storage);
  const automation = createAutomation(doc, {now: () => 2000, wait: async () => {}, sound: {play() {}}});
  automation.write({...startRun({maxUsd: 0.1, now: 1000}), step: 'keywords', reviewId: 'r1'});
  storage.setItem('jobapp.automation.panel', JSON.stringify({minimised: true}));
  automation.write(pauseRun(automation.read(), {now: 2000}));
  assert.equal(JSON.parse(storage.getItem('jobapp.automation.panel')).minimised, true, 'your Pause keeps it minimised');
  automation.write({...automation.read(), status: 'running', pausedByYou: false});
  automation.write(stopRun(automation.read(), 'The Keywords check did not finish.', {now: 2000}));
  assert.equal(JSON.parse(storage.getItem('jobapp.automation.panel')).minimised, false, 'a stop that needs you opens it');
});

test('buttons the page script has not connected yet are not clicked as if the tabs had opened', async () => {
  const storage = memoryStorage();
  storage.setItem(RUN_KEY, JSON.stringify({...startRun({maxUsd: 0.1, now: 1000}), step: 'contacts', reviewId: 'r1'}));
  const {doc, company} = page(storage);
  delete company.dataset.tabsAttached;
  let t = 1000;
  const automation = createAutomation(doc, {now: () => (t += 1000), fetchImpl: async () => ({ok: true, json: async () => ({ok: true})}), wait: async () => {}});
  const outcome = await automation.steps.contacts(automation.read());
  const run = JSON.parse(storage.getItem(RUN_KEY));
  assert.equal(company.clicks, 0);
  assert.equal(run.contactTabsOpenedAt, undefined, 'the tabs are not recorded as opened');
  assert.match(run.message || String(outcome?.message || ''), /LinkedIn tab buttons were not ready on this page, so no tab was opened/);
});
