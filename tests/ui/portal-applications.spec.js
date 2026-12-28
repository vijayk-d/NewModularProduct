import {test as base, expect} from '@playwright/test';
import {once} from 'node:events';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {reviewFixture} from '../fixtures/cv-tailoring-fixtures.js';

// Synthetic application only; the portal page is never opened.
const test = base.extend({enabled: [true, {option: true}], app: async ({enabled}, use) => {
  const reviews = reviewFixture();
  reviews.summaries = () => ({items: [{id: 'r1', organisation: 'Example Ltd', jobTitle: 'Delivery Manager', updatedAt: new Date().toISOString()}], total: 1, page: 1, pages: 1});
  const server = createLocalServer({applicationReviewStore: reviews, portalApplicationsEnabled: () => enabled,
    recruiterContactStore: {async listAll() { return []; }, async listByReview() { return []; }},
    outreachRepository: {list: () => [], listDraftOperations: () => [], listSendAttempts: () => [], listSentEmails: () => [{reviewId: 'r1', status: 'sent', sentAt: new Date().toISOString()}]}});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { await use({url: 'http://127.0.0.1:' + server.address().port}); }
  finally { server.closeAllConnections(); await new Promise(r => server.close(r)); }
}});

test('paste the portal link, see Apply online in Next steps, tick it, and it leaves the list', async ({page, app}) => {
  await page.goto(app.url + '/applications/r1');
  const section = page.locator('#portal-application');
  await section.getByRole('heading', {name: 'Career portal'}).click();
  await expect(section.locator('[data-portal-current]')).toHaveText(/Not known/);
  await expect(section.getByLabel('Applied online')).toBeHidden();
  const link = section.getByLabel('Career portal link');
  await link.fill('http://jobs.example.test/1'); await link.press('Tab');
  await expect(section.locator('[data-portal-message]')).toHaveText(/must start with https/);
  await expect(link).toHaveValue('http://jobs.example.test/1');
  await link.fill('https://jobs.example.test/1'); await link.press('Tab');
  await expect(section.locator('[data-portal-message]')).toHaveText('Saved.');
  await expect(section.getByLabel('How to apply')).toHaveValue('portal');
  await expect(section.getByRole('link', {name: 'Open career portal (jobs.example.test)'})).toHaveAttribute('target', '_blank');

  await page.goto(app.url + '/next-steps?show=apply-online');
  await expect(page.locator('[data-next-filter] [aria-current="page"]')).toHaveText('Apply online (1)');
  await page.locator('[data-review-id="r1"]').getByRole('link', {name: 'Go'}).click();
  await expect(page).toHaveURL(/\/applications\/r1#portal-application$/);
  await section.getByLabel('Applied online').check();
  await expect(section.locator('[data-portal-current]')).toHaveText(/^Applied online on /);
  await section.getByLabel('Reference').fill('REF-42'); await section.getByLabel('Reference').press('Tab');
  await expect(section.locator('[data-portal-message]')).toHaveText('Saved.');
  await page.reload();
  await expect(section.getByLabel('Applied online')).toBeChecked();
  await expect(section.getByLabel('Reference')).toHaveValue('REF-42');
  await page.goto(app.url + '/next-steps?show=apply-online');
  await expect(page.locator('[data-next-empty]')).toContainText('No online applications are waiting');
});

test('the section and the filter fit a phone screen', async ({page, app}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto(app.url + '/applications/r1#portal-application');
  const section = page.locator('#portal-application');
  await section.getByLabel('How to apply').selectOption('portal');
  await section.getByLabel('Applied online').check();
  await expect(section.getByLabel('Date applied')).toBeVisible();
  const box = await section.evaluate(s => ({scroll: s.scrollWidth, client: s.clientWidth}));
  expect(box.scroll).toBeLessThanOrEqual(box.client);
  await page.goto(app.url + '/next-steps');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test.describe('switched off', () => {
  test.use({enabled: false});
  test('there is no section and no filter', async ({page, app}) => {
    const loaded = page.waitForResponse(r => r.url().endsWith('/portal-application'));
    await page.goto(app.url + '/applications/r1'); await loaded;
    await expect(page.locator('#application-outcome')).toHaveCount(1);
    await expect(page.locator('#portal-application')).toHaveCount(0);
    await page.goto(app.url + '/next-steps');
    await expect(page.locator('[data-next-filter]')).toHaveCount(0);
  });
});
