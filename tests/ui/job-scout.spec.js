import {test as base, expect} from '@playwright/test';
import {once} from 'node:events';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {createFixedAdvertSource} from '../../src/application/job-scout/advert-sources.js';

const ad = (id, title, o = {}) => ({sourceKey: 'linkedin:' + id, source: 'linkedin-alert', jobId: id, link: `https://www.linkedin.com/jobs/view/${id}/`, title, company: 'Org ' + id,
  location: 'Manchester, England', workPattern: 'hybrid', text: title, receivedAt: new Date().toISOString(), ...o});

const test = base.extend({app: async ({context}, use) => {
  // No network: any LinkedIn page the test opens is a local stub.
  await context.route('https://www.linkedin.com/**', route => route.fulfill({status: 200, contentType: 'text/html', body: '<title>Advert stub</title>'}));
  const server = createLocalServer({
    jobScoutSources: [createFixedAdvertSource([ad('401', 'Senior Delivery Manager'), ad('402', 'Delivery Lead', {location: 'Leeds'}), ad('403', 'Java Developer', {workPattern: 'onsite'})])],
    jobScoutCvs: async () => [{roleCode: 'DM', roleName: 'Delivery Manager', statements: ['Delivered agile delivery for five teams, reducing lead time by 30%']}],
    jobScoutEnabled: () => ({scout: true, daily: false})});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { await use({url: 'http://127.0.0.1:' + server.address().port}); }
  finally { server.closeAllConnections(); await new Promise(r => server.close(r)); }
}});

test('Job Scout: run, see a ranked shortlist with reasons, dismiss and restore, open an advert to import', async ({page, app}) => {
  await page.goto(app.url + '/job-scout');
  await expect(page.getByRole('heading', {name: 'Job Scout', level: 1})).toBeVisible();
  await expect(page.locator('[data-last-run]')).toHaveText('Job Scout has not run yet.');

  await page.getByRole('button', {name: 'Run Job Scout now'}).click();
  await expect(page.locator('[data-last-run]')).toContainText('3 advert(s) found, 3 new');
  const shortlist = page.locator('section[aria-labelledby="scout-shortlist"]');
  await expect(shortlist.locator('[data-candidate]').first()).toHaveAttribute('data-candidate', 'linkedin:401');
  await expect(shortlist.locator('[data-candidate="linkedin:401"] [data-reason]')).toContainText('matches DM evidence');
  await expect(shortlist.locator('[data-candidate="linkedin:401"] [data-reason]')).toContainText('hybrid Manchester');

  // Weak matches stay folded away below the shortlist.
  await page.locator('details[data-section="preferences"] summary').click();
  await page.getByLabel('Leave out job titles containing (comma-separated)').fill('Developer');
  await page.getByRole('button', {name: 'Save preferences'}).click();
  await expect(page.locator('#scout-status')).toContainText('Preferences saved');
  await page.getByRole('button', {name: 'Rescore without reading Gmail'}).click();
  await expect(page.locator('details[data-section="weak"]')).toContainText('Java Developer');

  await shortlist.locator('[data-dismiss="linkedin:402"]').click();
  await expect(page.locator('details[data-section="dismissed"] summary')).toHaveText('Dismissed (1)');
  await page.locator('details[data-section="dismissed"] summary').click();
  await page.locator('[data-restore="linkedin:402"]').click();
  await expect(page.locator('section[aria-labelledby="scout-shortlist"] [data-candidate="linkedin:402"]')).toBeVisible();

  const importLink = page.locator('section[aria-labelledby="scout-shortlist"] [data-import="linkedin:401"]');
  await expect(importLink).toHaveAttribute('href', 'https://www.linkedin.com/jobs/view/401/');
  await expect(importLink).toHaveAttribute('target', '_blank');
  const [advert] = await Promise.all([page.context().waitForEvent('page'), importLink.click()]);
  await advert.close();
  await expect(page.locator('#scout-status')).toContainText('use your advert reader there to import it');
  await page.reload();
  await expect(page.locator('[data-candidate="linkedin:401"] [data-status]')).toHaveText('Import opened');

  // Status filter: only the advert whose import was opened, then only the new ones; the filter survives a reload.
  await page.locator('[data-filter="opened"]').click();
  await expect(page).toHaveURL(/\/job-scout\?status=opened$/);
  await expect(page.locator('[data-candidate]')).toHaveCount(1);
  await expect(page.locator('[data-candidate="linkedin:401"]')).toBeVisible();
  await page.locator('[data-filter="new"]').click();
  await expect(page.locator('[data-filter="new"]')).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('[data-candidate="linkedin:401"]')).toHaveCount(0);
  await expect(page.locator('section[aria-labelledby="scout-shortlist"] [data-candidate="linkedin:402"]')).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-candidate="linkedin:401"]')).toHaveCount(0);
  await page.locator('[data-filter="all"]').click();
  await expect(page.locator('[data-candidate="linkedin:401"]')).toBeVisible();
});

test('Job Scout fits a phone-width screen without sideways scrolling', async ({page, app}) => {
  await page.setViewportSize({width: 390, height: 800});
  await page.goto(app.url + '/job-scout');
  await page.getByRole('button', {name: 'Run Job Scout now'}).click();
  await expect(page.locator('[data-candidate="linkedin:401"]')).toBeVisible();
  const overflow = await page.evaluate(() => document.querySelector('main').scrollWidth - document.querySelector('main').clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
