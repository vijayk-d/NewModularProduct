import {test as base, expect} from '@playwright/test';
import {once} from 'node:events';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {reviewFixture} from '../fixtures/cv-tailoring-fixtures.js';

// Shorter application page (toggle application-page-compact; docs/application-page-layout-design.md, 5b).
// The toggle is read per request from the environment, so each test sets it before opening the page.
const test = base.extend({app: [async ({}, use) => {
  const server = createLocalServer({applicationReviewStore: reviewFixture(),
    recruiterContactStore: {async listAll() { return []; }, async listByReview() { return []; }},
    outreachRepository: {list: () => [], listDraftOperations: () => [], listSendAttempts: () => [], listSentEmails: () => []}});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { await use({url: 'http://127.0.0.1:' + server.address().port}); }
  finally { server.closeAllConnections(); await new Promise(r => server.close(r)); }
}, {scope: 'worker'}]});

const KEY = 'ENABLE_APPLICATION_PAGE_COMPACT';
let saved;
test.beforeEach(async ({context}) => {
  saved = process.env[KEY];
  await context.route(url => !/^http:\/\/127\.0\.0\.1:\d+\//.test(url.href), route => route.abort());
  await context.route('**/api/next-steps', route => route.fulfill({json: {level: 'amber', steps: [
    {reviewId: 'r1', level: 'amber', action: 'Find contacts', href: '/applications/r1#workspace-section-contacts', why: 'No contacts yet.'}]}}));
});
test.afterEach(() => { if (saved === undefined) delete process.env[KEY]; else process.env[KEY] = saved; });

const polishing = page => page.locator('#workspace-section-polishing');
const markPolished = page => page.evaluate(() => { const d = document.createElement('div'); d.className = 'refinement-proposal'; document.querySelector('main').append(d); });

test('toggle off: the page is unchanged', async ({page, app}) => {
  process.env[KEY] = 'false';
  await page.goto(app.url + '/applications/r1');
  await expect(page.locator('.workspace-section-nav')).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-nmp-features', /application-page-compact/);
  await expect(page.locator('.compact-summary, .compact-next')).toHaveCount(0);
});

test('toggle on: finished sections fold to a summary and open again', async ({page, app}) => {
  process.env[KEY] = 'true';
  await page.goto(app.url + '/applications/r1');
  const cv = page.locator('#workspace-section-cv');
  await expect(cv).toHaveAttribute('data-compact-fold', 'folded');
  await expect(cv.locator('.compact-summary')).toContainText('CV: Project Manager');
  await expect(cv.locator('.cv-active-summary')).toBeHidden();
  await cv.getByRole('button', {name: 'Show details'}).click();
  await expect(cv.locator('.cv-active-summary')).toBeVisible();
  await expect(cv.getByRole('button', {name: 'Hide details'})).toHaveAttribute('aria-expanded', 'true');
  // Unfinished: no email domain yet, so Email domain stays open with no summary.
  await expect(page.locator('#email-domain-input')).toBeVisible();
  // The next step shows at the top.
  await expect(page.locator('.compact-next')).toContainText('Next step: Find contacts');
});

test('polishing settings stay open until the first polish, then fold; the Polish button always shows', async ({page, app}) => {
  process.env[KEY] = 'true';
  await page.goto(app.url + '/applications/r1');
  const polish = polishing(page).getByRole('button', {name: 'Polish cover letter'});
  await expect(polishing(page)).toHaveAttribute('data-compact-fold', 'open');
  await markPolished(page);
  await expect(polishing(page)).toHaveAttribute('data-compact-fold', 'folded');
  await expect(polishing(page).locator('.compact-summary')).toContainText('Unknown / unclear · Standard senior · Claude Haiku 5.5');
  await expect(polishing(page).locator('select[name="polishingModel"]')).toBeHidden();
  await expect(polish).toBeVisible();
  const folded = await polishing(page).evaluate(e => e.getBoundingClientRect().height);
  expect(folded).toBeLessThan(600);
  await polishing(page).getByRole('button', {name: 'Change settings'}).click();
  await expect(polishing(page).locator('textarea[name="instructions"]')).toBeVisible();
});

test('the rail and the Automate panel open folded sections', async ({page, app}) => {
  process.env[KEY] = 'true';
  await page.goto(app.url + '/applications/r1');
  await markPolished(page);
  await expect(polishing(page)).toHaveAttribute('data-compact-fold', 'folded');
  // While Automate's panel is on the page nothing is hidden, so a run never meets a hidden control.
  await page.evaluate(() => { const a = document.createElement('aside'); a.id = 'automation-panel'; document.body.append(a); });
  await expect(polishing(page).locator('textarea[name="instructions"]')).toBeVisible();
  await expect(polishing(page).locator('.compact-summary')).toBeHidden();
  await page.evaluate(() => document.getElementById('automation-panel').remove());
  await expect(polishing(page).locator('textarea[name="instructions"]')).toBeHidden();
  await page.locator('.workspace-section-nav a[data-section-key="cv"]').click();
  await expect(page.locator('#workspace-section-cv')).toHaveAttribute('data-compact-fold', 'open');
  await expect(page.locator('.cv-active-summary')).toBeVisible();
});
