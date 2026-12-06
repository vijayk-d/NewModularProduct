// The LinkedIn tabs the review page opened close when Gmail drafting starts, only when "Close these tabs" is ticked.
import test from 'node:test';
import assert from 'node:assert/strict';
import {closeOpenedSearchTabs, attachCloseTabsOnDrafting, attachAutoImportChoice, CLOSE_IMPORT_TABS_KEY} from '../../src/interfaces/http/review-page.js';

const tab = (closed = false) => ({closed, closeCalls: 0, close() { this.closeCalls++; this.closed = true; }});
function fakeDoc(ticked) {
  const box = {checked: ticked, dataset: {}, listeners: {}, addEventListener(t, f) { this.listeners[t] = f; }};
  const status = {textContent: ''};
  const listeners = [], events = [];
  return {box, status, listeners, events, dispatchEvent: e => events.push(e.type),
    querySelector: s => (s === '[data-close-import-tabs]' ? box : s === '[data-open-search-tabs-status]' ? status : null),
    querySelectorAll: s => (s === '[data-close-import-tabs]' ? [box] : []),
    addEventListener: (type, f) => listeners.push([type, f])};
}

test('ticked: drafting closes the tabs still open and says so; already-closed tabs are left alone', () => {
  const doc = fakeDoc(true), open1 = tab(), open2 = tab(), gone = tab(true), tabs = [open1, gone, open2];
  assert.equal(closeOpenedSearchTabs(doc, tabs), 2);
  assert.equal(open1.closeCalls + open2.closeCalls + gone.closeCalls, 2);
  assert.equal(tabs.length, 0);
  assert.match(doc.status.textContent, /Gmail drafting started, so the 2 LinkedIn tabs still open were closed/);
});

test('unticked: nothing is closed', () => {
  const doc = fakeDoc(false), t = tab(), tabs = [t];
  assert.equal(closeOpenedSearchTabs(doc, tabs), 0);
  assert.equal(t.closeCalls, 0);
  assert.equal(tabs.length, 1);
  assert.deepEqual(doc.events, []);
});

test('ticked: drafting signals the contact bridge to close its tabs, even when this page holds none (after a reload)', () => {
  const doc = fakeDoc(true);
  assert.equal(closeOpenedSearchTabs(doc, []), 0);
  assert.deepEqual(doc.events, ['nmp-close-search-tabs']);
  assert.match(doc.status.textContent, /Gmail drafting started, so the LinkedIn tabs this page opened are being closed/);
});

test('only a click on the queue Draft button closes the tabs, and the listener is attached once', () => {
  const doc = fakeDoc(true), t = tab(), tabs = [t];
  assert.equal(attachCloseTabsOnDrafting(doc, tabs), true);
  assert.equal(attachCloseTabsOnDrafting(doc, tabs), false);
  const [[type, onClick]] = doc.listeners;
  assert.equal(type, 'click');
  onClick({target: {closest: s => (s === '[data-queue-action="draft-direct"]' ? null : null)}});
  assert.equal(t.closeCalls, 0);
  onClick({target: {closest: s => (s === '[data-queue-action="draft-direct"]' ? {} : null)}});
  assert.equal(t.closeCalls, 1);
});

test('the close choice is remembered in this browser', () => {
  const doc = fakeDoc(true), saved = new Map([[CLOSE_IMPORT_TABS_KEY, 'false']]);
  const storage = {getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v)};
  attachAutoImportChoice(doc, storage);
  assert.equal(doc.box.checked, false);
  doc.box.checked = true; doc.box.listeners.change();
  assert.equal(saved.get(CLOSE_IMPORT_TABS_KEY), 'true');
});
