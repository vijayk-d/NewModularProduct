import {test as base, expect} from '@playwright/test';
import {once} from 'node:events';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {createSqliteToneDecisionStore} from '../../src/infrastructure/tone-advisor/sqlite-tone-decision-store.js';

const ago = d => new Date(Date.now() - d * 864e5).toISOString();
const rows = [
  {reviewId: 'old1', organisation: 'Acme', jobTitle: 'Delivery Manager', letterTone: 'executive', advertiserRelationship: 'recruitment-intermediary', appliedAt: ago(40), outcome: 'rejected'},
  {reviewId: 'new1', organisation: 'Beta', jobTitle: 'Scrum Master', letterTone: 'warm', advertiserRelationship: 'direct-employer', appliedAt: ago(5), outcome: ''}
];

const test = base.extend({app: async ({}, use) => {
  const store = createSqliteToneDecisionStore({filePath: ':memory:'});
  const server = createLocalServer({insightsSnapshot: {read: () => ({rows, builtAt: Date.now()}), schedule() {}, status: () => ({})}, toneDecisionStore: store,
    recruiterContactStore: {async listAll() { return []; }, async listByReview() { return []; }}, outreachRepository: {list: () => [], listDraftOperations: () => [], listSendAttempts: () => [], listSentEmails: () => []}});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { await use({url: 'http://127.0.0.1:' + server.address().port, store}); }
  finally { server.closeAllConnections(); await new Promise(r => server.close(r)); store.close(); }
}});

test('confirm a reply category on the tone outcomes page and see it counted, with the warning always shown', async ({page, app}) => {
  page.on('dialog', d => { throw new Error('No browser dialog expected: ' + d.message()); });
  await page.goto(app.url + '/insights/tone');
  await expect(page.locator('[data-tone-warning]')).toContainText('never changes your Letter tone');
  await expect(page.locator('[data-tone-summary]')).toHaveText(/0 applications scored, 1 to confirm, 1 still within 28 days/);
  const row = page.locator('[data-tone-item="old1"]');
  await expect(row.getByLabel('Reply category')).toHaveValue('personal_rejection');
  await row.getByLabel('Reply category').selectOption('automated_rejection');
  await row.getByRole('button', {name: 'Confirm'}).click();
  await expect(page.locator('[data-tone-saved]')).toHaveText('Saved: Automated rejection (no person involved).');
  await expect(page.locator('[data-tone-summary]')).toHaveText(/1 application scored, 0 to confirm/);
  await expect(page.locator('[data-tone-item="old1"]')).toHaveAttribute('data-status', 'confirmed');
  await expect(page.locator('[data-tone-stratum="agency"] [data-family="leadership"] td').nth(1)).toHaveText('1');
  await expect(page.locator('[data-tone-item="old1"]').getByRole('button', {name: 'Change'})).toBeVisible();
  expect(app.store.categories().map(c => c.category)).toEqual(['automated_rejection']);
});
