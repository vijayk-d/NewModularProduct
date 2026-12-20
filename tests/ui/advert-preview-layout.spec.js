import {test as base, expect} from '@playwright/test';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {createDurableReviewStore, createMemoryReviewRepository} from '../../src/application/durable-review-store.js';
import {createJobImportService, createMemoryJobImportRepository} from '../../src/application/linkedin-job-import.js';

// Imported adverts: the preview lists details as label and value, the advert link is clickable, the buttons are grouped,
// and the Job advert URL field has an Open advert link (advert-preview.js). Synthetic data, no network calls.
const advert = (jobId, jobTitle) => ({schemaVersion: 1, source: 'linkedin', requestId: randomUUID(), jobId, jobAdvertLink: 'https://www.linkedin.com/jobs/view/' + jobId + '/', jobTitle,
  jobDescriptionText: 'Synthetic description for a delivery role.', advertiser: {name: 'Example Advertiser', linkedinUrl: 'https://www.linkedin.com/company/example/'},
  location: {text: 'Leeds, England, United Kingdom', workplaceType: 'hybrid'}, jobPosters: [], extraction: {readerVersion: 'test', extractedAt: '2026-12-20T10:00:00.000Z', descriptionStatus: 'unknown'}});

const test = base.extend({app: async ({}, use) => {
  const jobs = createJobImportService(createMemoryJobImportRepository());
  jobs.receive(advert('6161', 'Synthetic Agile Delivery Manager'));
  const repository = {list: () => [], listDraftOperations: () => [], listSendAttempts: () => [], listSentEmails: () => []};
  const contacts = {async listAll() { return []; }, async listByReview() { return []; }};
  const server = createLocalServer({applicationReviewStore: createDurableReviewStore(createMemoryReviewRepository()), jobImportService: jobs, recruiterContactStore: contacts, outreachRepository: repository, prepareApplication: async () => ({})});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { await use({url: 'http://127.0.0.1:' + server.address().port}); }
  finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}});

test('advert preview: label and value rows, a clickable advert link, grouped buttons and an Open advert link by the URL field', async ({page, app}) => {
  await page.goto(app.url + '/');
  const open = page.locator('[data-advert-url-open]');
  await expect(open).toBeHidden();
  await page.locator('#stored-advert-status-filter').getByLabel('All', {exact: true}).check();
  await page.locator('#stored-advert-choice').selectOption('6161');

  const preview = page.locator('.stored-advert-preview .advert-preview');
  await expect(preview.locator('.ap-title')).toHaveText('Synthetic Agile Delivery Manager');
  await expect(preview.locator('dt', {hasText: 'Location'}).locator('xpath=following-sibling::dd[1]')).toHaveText('Leeds, England, United Kingdom');
  const advertLink = preview.locator('dd a', {hasText: 'https://www.linkedin.com/jobs/view/6161/'});
  await expect(advertLink).toHaveAttribute('href', 'https://www.linkedin.com/jobs/view/6161/');
  await expect(advertLink).toHaveAttribute('target', '_blank');
  await expect(preview.getByRole('link', {name: 'Advertiser on LinkedIn'})).toBeVisible();

  await expect(page.locator('[data-advert-actions="list"]').getByRole('button', {name: 'Refresh advert list'})).toBeVisible();
  await expect(page.locator('[data-advert-actions="selected"] button').last()).toHaveText('Remove selected advert from list');

  await expect(open).toBeVisible();
  await expect(open).toHaveAttribute('href', 'https://www.linkedin.com/jobs/view/6161/');
  await page.locator('input[name="jobAdvertLink"]').fill('not a link');
  await expect(open).toBeHidden();
  await page.locator('input[name="jobAdvertLink"]').fill('https://example.org/jobs/1');
  await expect(open).toHaveAttribute('href', 'https://example.org/jobs/1');

  // On a phone the page never scrolls sideways.
  await page.setViewportSize({width: 390, height: 844});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});
