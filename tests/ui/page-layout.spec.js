import {test as base, expect} from '@playwright/test';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {installCvLibrary} from '../../src/interfaces/http/cv-library-v1.js';
import {NAV_GROUPS} from '../../src/interfaces/http/app-shell.js';
import {createAssignmentEvidenceStore} from '../../src/infrastructure/applications/sqlite-assignment-evidence.js';
import {createSqliteToneDecisionStore} from '../../src/infrastructure/tone-advisor/sqlite-tone-decision-store.js';
import {reviewFixture} from '../fixtures/cv-tailoring-fixtures.js';

// UI layout baseline (docs/ui-layout-design.md, Phase 0). Every menu page, plus an application page, is checked at a
// desktop and a phone width for: one <h1>, one main landmark, no sideways scrolling, and a name on every visible button.
// A screenshot of each page is attached to the report for review; nothing is compared pixel by pixel.
// KNOWN lists what fails today. A later phase that fixes a page removes its entry; a new failure fails the spec.
const KNOWN = {
  '/outreach-scheduling @phone': ['scrolls sideways'],
  '/cover-letter-library @phone': ['scrolls sideways'],
  '/settings/features @phone': ['scrolls sideways'],
  '/maintenance @phone': ['scrolls sideways'],
};
// The top bar is cut off at phone width on every page that carries it (the System menu and the environment badge sit
// off-screen). Phase 1 fixes the bar and sets this to false.
const TOP_BAR_CUT_OFF_ON_PHONE = true;
const expected = (key, phone, hasBar) => [...(KNOWN[key] || []), ...(phone && hasBar && TOP_BAR_CUT_OFF_ON_PHONE ? ['top bar cut off'] : [])];

const WIDTHS = [{name: 'desktop', width: 1280, height: 900}, {name: 'phone', width: 390, height: 844}];
const NOT_PAGES = new Set(['/healthz']);
const PAGES = [...NAV_GROUPS.flatMap(g => g.items.map(i => i.href)).filter(h => !NOT_PAGES.has(h)), '/applications/r1'];

const test = base.extend({app: [async ({}, use) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'page-layout-')), folder = path.join(root, 'documents');
  await fs.mkdir(path.join(root, 'config')); await fs.mkdir(folder);
  const catalogue = path.join(root, 'config', 'cv-library.json');
  await fs.writeFile(catalogue, JSON.stringify({cvs: []}));
  const reviews = reviewFixture();
  reviews.summaries = () => ({items: [{id: 'r1', organisation: 'Example Ltd', jobTitle: 'Delivery Manager', updatedAt: new Date().toISOString()}], total: 1, page: 1, pages: 1});
  const rows = [{reviewId: 'r1', organisation: 'Example Ltd', jobTitle: 'Delivery Manager', letterTone: 'warm', advertiserRelationship: 'direct-employer', appliedAt: new Date().toISOString(), outcome: ''}];
  const server = createLocalServer({applicationReviewStore: reviews,
    recruiterContactStore: {async listAll() { return []; }, async listByReview() { return []; }},
    outreachRepository: {list: () => [], listDraftOperations: () => [], listSendAttempts: () => [], listSentEmails: () => []},
    insightsSnapshot: {read: () => ({rows, builtAt: Date.now()}), schedule() {}, status: () => ({})},
    evidenceLearning: {summary: () => ({applications: 1, withOutcome: 0, evidence: [], gaps: [], minUses: 3, builtAt: Date.now()})},
    toneDecisionStore: createSqliteToneDecisionStore({filePath: ':memory:'}),
    assignmentEvidenceStore: createAssignmentEvidenceStore({filePath: ':memory:'}),
    systemCheck: async () => ({overall: 'pass', checkedAt: new Date().toISOString(), counts: {fail: 0, warn: 0, pass: 1, off: 0},
      groups: [{group: 'Application', items: [{id: 'node', label: 'Node version', status: 'pass', detail: 'Node 24'}]}]})});
  installCvLibrary(server, {mode: 'development', projectRoot: root, cataloguePath: catalogue, cvFolder: folder, privateDirectory: path.join(root, 'output', 'cv-library-v1'),
    adapter: {async extract() { return {text: ''}; }}, describe: async () => ({})});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { await use({url: 'http://127.0.0.1:' + server.address().port}); }
  finally { server.closeAllConnections(); await new Promise(r => server.close(r)); await fs.rm(root, {recursive: true, force: true}); }
}, {scope: 'worker'}]});

// Nothing leaves the machine: any request to another host is refused.
test.beforeEach(async ({context}) => {
  await context.route(url => !/^http:\/\/127\.0\.0\.1:\d+\//.test(url.href), route => route.abort());
});

async function layoutProblems(page) {
  return page.evaluate(() => {
    const problems = [];
    const visible = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const h1 = document.querySelectorAll('h1').length;
    if (h1 !== 1) problems.push(`h1 count ${h1}`);
    const mains = document.querySelectorAll('main, [role="main"]').length;
    if (mains !== 1) problems.push(`main count ${mains}`);
    const doc = document.documentElement;
    if (doc.scrollWidth > doc.clientWidth + 1) problems.push('scrolls sideways');
    const bar = document.querySelector('header.nmp-shell');
    if (bar && (bar.scrollWidth > bar.clientWidth + 1 || bar.querySelector('.nmp-shell__right').getBoundingClientRect().right > doc.clientWidth + 1)) problems.push('top bar cut off');
    const nameless = [...document.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"]')].filter(visible).filter(b => {
      const labelled = (b.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map(id => document.getElementById(id)?.textContent || '').join('');
      return !(b.textContent.trim() || b.value?.trim?.() || b.getAttribute('aria-label')?.trim() || labelled.trim() || b.getAttribute('title')?.trim());
    });
    if (nameless.length) problems.push(`buttons without a name ${nameless.length}`);
    return problems;
  });
}

for (const pagePath of PAGES) {
  for (const size of WIDTHS) {
    const key = `${pagePath} @${size.name}`;
    test(`layout baseline: ${key}`, async ({page, app}, testInfo) => {
      await page.setViewportSize({width: size.width, height: size.height});
      const response = await page.goto(app.url + pagePath);
      expect(response.status(), `${pagePath} should load`).toBe(200);
      await page.waitForLoadState('networkidle').catch(() => {});
      await testInfo.attach(`${key}.png`, {body: await page.screenshot({fullPage: true}), contentType: 'image/png'});
      const hasBar = await page.locator('header.nmp-shell').count() > 0;
      expect(await layoutProblems(page), `layout problems on ${key}`).toEqual(expected(key, size.name === 'phone', hasBar));
    });
  }
}
