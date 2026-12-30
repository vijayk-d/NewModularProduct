import {test as base, expect} from '@playwright/test';
import {once} from 'node:events';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {reviewFixture} from '../fixtures/cv-tailoring-fixtures.js';
import {EMAILS} from '../fixtures/portal-confirmation-emails.js';

// Synthetic applications and a stand-in Gmail reader; nothing leaves this process.
const test = base.extend({on: [true, {option: true}], app: async ({on}, use) => {
  const reviews = reviewFixture(), before = Date.parse('2026-11-01T09:00:00Z');
  const items = [['r1', 'NorthForge', 'Agile Project Manager'], ['r2', 'Harwick Building Society', 'Delivery Manager'], ['r3', 'Harwick Building Society', 'Programme Manager']];
  for (const [id] of items.slice(1)) reviews.set(id, reviews.get('r1'));
  reviews.summaries = () => ({items: items.map(([id, organisation, jobTitle]) => ({id, organisation, jobTitle, createdAt: id === 'r3' ? before + 5 * 864e5 : before, updatedAt: before})), total: 3, page: 1, pages: 1});
  const reads = [];
  const server = createLocalServer({applicationReviewStore: reviews, portalApplicationsEnabled: () => true, portalConfirmationsEnabled: () => on,
    portalConfirmationReader: async args => { reads.push(args); return {ok: true, complete: true, emails: [EMAILS.bamboo, EMAILS.tenant, {...EMAILS.greenhouse, subject: '<b>Thank you</b> for applying to Blue Otter'}]}; }});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  for (const [id] of items) await fetch(`${url}/api/reviews/${id}/portal-application`, {method: 'POST', headers: {'content-type': 'application/json'}, body: '{"route":"portal"}'});
  try { await use({url, reads}); } finally { server.closeAllConnections(); await new Promise(r => server.close(r)); }
}});

test('check Gmail, tick a strong match, choose for a possible one, and see it on the application', async ({page, app}) => {
  await page.goto(app.url + '/next-steps?show=apply-online');
  await page.getByRole('link', {name: 'Check Gmail for confirmations'}).click();
  expect(app.reads.length, 'opening the page reads nothing').toBe(0);
  await page.getByRole('button', {name: 'Check Gmail for confirmations'}).click();
  await expect(page.locator('#confirmations-status')).toContainText('3 looked like application confirmations');
  const strong = page.locator('[data-group="strong"]'), possible = page.locator('[data-group="possible"]');
  await expect(strong).toContainText('Agile Project Manager, NorthForge');
  await expect(page.locator('[data-group="unmatched"]')).toContainText('<b>Thank you</b> for applying to Blue Otter');
  await expect(possible.locator('option')).toHaveText(['Choose…', /^Most likely: Programme Manager, Harwick Building Society, saved 6 Nov 2026$/, /^Delivery Manager, Harwick/]);
  await expect(possible.getByLabel('Which application?')).toHaveValue('');
  await possible.getByRole('button', {name: 'Tick Applied online'}).click();
  await expect(page.locator('#confirmations-status')).toHaveText('Choose the application first, then tick.');
  await possible.getByLabel('Which application?').selectOption('r3');
  await possible.getByRole('button', {name: 'Tick Applied online'}).click();
  await expect(possible).toHaveCount(0);
  await strong.getByRole('button', {name: 'Tick Applied online'}).click();
  await expect(page.locator('#confirmations-status')).toContainText('Applied online is ticked.');
  await expect(strong).toHaveCount(0);
  expect(app.reads.length, 'one check, one read').toBe(1);
  await page.goto(app.url + '/applications/r1#portal-application');
  await expect(page.locator('[data-portal-current]')).toHaveText('Applied online on 27 Dec 2026, confirmed by an email from app.bamboohr.com.');
});

test('the page fits a phone screen', async ({page, app}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto(app.url + '/portal-confirmations');
  await page.getByRole('button', {name: 'Check Gmail for confirmations'}).click();
  await expect(page.locator('[data-group="possible"]')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test.describe('switched off', () => {
  test.use({on: false});
  test('no link, and the page says how to switch it on', async ({page, app}) => {
    await page.goto(app.url + '/next-steps?show=apply-online');
    await expect(page.locator('[data-portal-confirmations]')).toHaveCount(0);
    await page.goto(app.url + '/portal-confirmations');
    await expect(page.locator('[data-confirmations-off]')).toContainText('Feature toggles');
    await expect(page.getByRole('button', {name: 'Check Gmail for confirmations'})).toBeDisabled();
  });
});
