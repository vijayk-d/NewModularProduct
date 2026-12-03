import {test as base, expect} from '@playwright/test';
import {once} from 'node:events';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {reviewFixture} from '../fixtures/cv-tailoring-fixtures.js';

// Synthetic applications only: r2 is the same role at the same employer under another advert link.
const start = async (extra) => {
  const reviews = reviewFixture();
  for (const [id, data] of extra) reviews.set(id, {...reviews.get('r1'), formData: {...reviews.get('r1').formData, ...data}, createdAt: Date.UTC(2026, 9, 1)});
  const server = createLocalServer({applicationReviewStore: reviews,
    recruiterContactStore: {async listAll() { return []; }, async listByReview() { return []; }}, outreachRepository: {list: () => [], listDraftOperations: () => [], listSendAttempts: () => [], listSentEmails: () => []}});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  return {server, url: 'http://127.0.0.1:' + server.address().port};
};
const test = base.extend({app: async ({}, use) => {
  const app = await start([['r2', {jobTitle: 'Senior Delivery Manager', organisationName: 'Example', jobAdvertLink: 'https://business.test/job-repost'}], ['r3', {jobTitle: 'Data Engineer', organisationName: 'Elsewhere Ltd', jobAdvertLink: 'https://elsewhere.test/job'}]]);
  try { await use(app); } finally { app.server.closeAllConnections(); await new Promise(r => app.server.close(r)); }
}});

test('a possible repeat is shown at the top of the application with a link to the earlier one, and nothing is blocked', async ({page, app}) => {
  await page.goto(app.url + '/applications/r1');
  const warning = page.locator('#repeat-application-warning');
  await expect(warning).toContainText('You may have applied for this role before');
  await expect(warning.getByRole('link', {name: 'Senior Delivery Manager at Example'})).toHaveAttribute('href', '/applications/r2');
  await expect(warning).toContainText('saved 2026-10-01 (same organisation, same job title).');
  await expect(warning).not.toContainText('Data Engineer');
  await expect(page.locator('#cover-letter-draft')).toBeEditable();
});

base('no warning when no saved application looks like the same role', async ({page}) => {
  const app = await start([]);
  try {
    await page.goto(app.url + '/applications/r1');
    await expect(page.locator('#cover-letter-draft')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#repeat-application-warning')).toHaveCount(0);
  } finally { app.server.closeAllConnections(); await new Promise(r => app.server.close(r)); }
});
