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
};
const expected = key => KNOWN[key] || [];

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
    if (!bar) problems.push('no top bar');
    if (bar && (bar.scrollWidth > bar.clientWidth + 1 || bar.querySelector('.nmp-shell__right').getBoundingClientRect().right > doc.clientWidth + 1)) problems.push('top bar cut off');
    // The top bar styles its own buttons; a page's stylesheet must not give them borders or margins.
    const restyled = bar ? [...bar.querySelectorAll('button')].filter(b => { const cs = getComputedStyle(b); return cs.borderTopWidth !== '0px' || cs.marginTop !== '0px'; }) : [];
    if (restyled.length) problems.push(`top bar buttons restyled by the page ${restyled.length}`);
    const nameless = [...document.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"]')].filter(visible).filter(b => {
      const labelled = (b.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map(id => document.getElementById(id)?.textContent || '').join('');
      return !(b.textContent.trim() || b.value?.trim?.() || b.getAttribute('aria-label')?.trim() || labelled.trim() || b.getAttribute('title')?.trim());
    });
    if (nameless.length) problems.push(`buttons without a name ${nameless.length}`);
    const shownHidden = [...document.querySelectorAll('[hidden]')].filter(visible);
    if (shownHidden.length) problems.push(`hidden elements shown ${shownHidden.length}`);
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
      expect(await layoutProblems(page), `layout problems on ${key}`).toEqual(expected(key));
      // The floating bar never covers the page heading.
      const bar = await page.locator('header.nmp-shell').count() ? await page.locator('header.nmp-shell').boundingBox() : null;
      if (bar && await page.locator('h1').first().isVisible()) expect((await page.locator('h1').first().boundingBox()).y, `heading under the bar on ${key}`).toBeGreaterThanOrEqual(bar.y + bar.height);
    });
  }
}

test('top-bar menus: click opens, Escape closes and returns focus, aria-expanded follows', async ({page, app}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto(app.url + '/next-steps');
  const bar = page.locator('header.nmp-shell');
  await expect(bar).toHaveClass(/js-menus/);
  const system = bar.getByRole('button', {name: 'System'});
  await expect(system).toHaveAttribute('aria-expanded', 'false');
  await expect(bar.getByRole('link', {name: 'System check'})).toBeHidden();
  await system.click();
  await page.mouse.move(200, 800); // a tap leaves no hover behind
  await expect(system).toHaveAttribute('aria-expanded', 'true');
  const item = bar.getByRole('link', {name: 'System check'});
  await expect(item).toBeVisible();
  const box = await item.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await item.focus();
  await page.keyboard.press('Escape');
  await expect(system).toHaveAttribute('aria-expanded', 'false');
  await expect(system).toBeFocused();
  await expect(item).toBeHidden();
  await system.click();
  await page.mouse.click(200, 800); // tapping the page outside the bar closes the menu
  await expect(system).toHaveAttribute('aria-expanded', 'false');
});

test('skip link: first Tab shows it, Enter moves focus to the main content', async ({page, app}) => {
  await page.goto(app.url + '/sending');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', {name: 'Skip to content'});
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
});
