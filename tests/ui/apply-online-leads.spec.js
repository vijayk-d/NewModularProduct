import {test as base, expect} from '@playwright/test';
import {once} from 'node:events';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {createDurableReviewStore, createMemoryReviewRepository} from '../../src/application/durable-review-store.js';
import {createJobImportService, createMemoryJobImportRepository} from '../../src/application/linkedin-job-import.js';
import {CAREERS_REPLY} from '../fixtures/apply-online-leads/careers-reply.js';

// Apply-online leads page: scan with a fake read-only Gmail reader, then the card actions. Synthetic data; no network.
const test = base.extend({app: async ({}, use) => {
  const now = Date.now(), reads = [];
  const sent = [{status: 'sent', reviewId: 'r1', threadId: 't1', messageId: 'm1', sentAt: new Date(now - 3 * 86400000).toISOString(), application: {organisationName: 'Example Data', jobTitle: 'Agile Delivery Manager'}}];
  const repository = {list: () => [], listDraftOperations: () => [], listSendAttempts: () => [], listSentEmails: () => sent};
  const contacts = {async listAll() { return []; }, async listByReview() { return []; }};
  const server = createLocalServer({applicationReviewStore: createDurableReviewStore(createMemoryReviewRepository()), jobImportService: createJobImportService(createMemoryJobImportRepository()),
    recruiterContactStore: contacts, outreachRepository: repository, prepareApplication: async () => ({}), applyOnlineLeadsEnabled: () => true,
    gmailRepliedThreads: async () => ({ok: true, threadIds: ['t1'], complete: true}),
    gmailReplyReader: async args => { reads.push(args); return {ok: true, replies: [{messageId: 'reply1', threadId: 't1', internalDate: now - 2 * 86400000, fromName: 'Sam Talent', fromAddress: 'careers@exampledata.test', subject: 'Re: Delivery', text: CAREERS_REPLY}]}; }});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { await use({url: 'http://127.0.0.1:' + server.address().port, reads}); }
  finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}});

test('Scan for leads lists the organisation with its links; joined, check-again and done work; nothing is sent', async ({page, app}) => {
  await page.goto(app.url + '/apply-online-leads');
  await expect(page.locator('[data-empty]')).toHaveText(/No leads yet/);
  await page.getByRole('button', {name: 'Scan for leads'}).click();
  await expect(page.locator('#leads-status')).toHaveText(/1 sent email\(s\) got a reply in the last 14 day\(s\); read 1 of them\..*1 reply\(ies\) asked you to apply online; 1 new lead/);
  expect(app.reads.length).toBe(1);

  const card = page.locator('[data-lead="example data"]');
  await expect(card.locator('h2')).toContainText('Example Data');
  await expect(card.locator('[data-excerpt]')).toContainText("We don't keep speculative CVs");
  await expect(card.locator('[data-lead-link="careers"]')).toHaveAttribute('href', 'https://www.exampledata.test/careers/');
  await expect(card.locator('[data-lead-link="talent-community"]')).toHaveAttribute('target', '_blank');
  await expect(card.locator('[data-thank]')).toHaveAttribute('href', '/applications/r1#recruiter-reply');

  await card.getByRole('button', {name: 'Joined talent community'}).click();
  await expect(page.locator('[data-lead="example data"] [data-joined]')).toBeVisible();
  await page.locator('[data-lead="example data"] input[data-check-again]').fill('2027-02-01');
  await expect(page.locator('#leads-status')).toHaveText(/Check-again date saved: 2027-02-01/);
  await page.reload();
  await expect(page.locator('[data-lead="example data"] input[data-check-again]')).toHaveValue('2027-02-01');

  // Add a role from their site opens the home page's add-advert box with the organisation filled in.
  await page.locator('[data-lead="example data"] [data-add-role]').click();
  await expect(page.locator('details.web-advert-paste')).toHaveAttribute('open', '');
  await expect(page.locator('input[name="webAdvert_advertiserName"]')).toHaveValue('Example Data');

  await page.goto(app.url + '/apply-online-leads');
  await page.locator('[data-lead="example data"]').getByRole('button', {name: 'Done'}).click();
  await expect(page.locator('[data-empty]')).toBeVisible();
  await page.getByRole('link', {name: /Done or not for me \(1\)/}).click();
  await page.getByRole('button', {name: 'Show again'}).click();
  await expect(page.locator('#leads-status')).toHaveText('Saved.'); // leaving sooner would cancel the save
  await page.goto(app.url + '/apply-online-leads');
  await expect(page.locator('[data-lead="example data"]')).toBeVisible();

  // On a phone the page never scrolls sideways.
  await page.setViewportSize({width: 390, height: 844});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});
