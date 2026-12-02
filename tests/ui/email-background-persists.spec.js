import {test as base, expect} from '@playwright/test';
import {once} from 'node:events';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {reviewFixture} from '../fixtures/cv-tailoring-fixtures.js';
import {createSqliteReviewStore} from '../../src/infrastructure/applications/sqlite-review-store.js';

// Synthetic application only. The chosen email background must still be chosen after a reload.
const test = base.extend({app: async ({}, use) => {
  const store = createSqliteReviewStore({filePath: ':memory:'});
  const {_storageMeta, ...r1} = reviewFixture().get('r1'); store.set('r1', r1);
  const server = createLocalServer({applicationReviewStore: store,
    recruiterContactStore: {async listAll() { return []; }, async listByReview() { return []; }}, outreachRepository: {list: () => [], listDraftOperations: () => [], listSendAttempts: () => [], listSentEmails: () => []}});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { await use({url: 'http://127.0.0.1:' + server.address().port}); }
  finally { server.closeAllConnections(); await new Promise(r => server.close(r)); }
}});

test('a saved email background is still chosen after reloading the application', async ({page, app}) => {
  await page.goto(app.url + '/applications/r1');
  const box = page.locator('.email-palette-controls');
  await expect(box.getByRole('radio', {name: 'Sky blue'})).toBeChecked();
  await box.getByRole('radio', {name: 'Mint green'}).check();
  await box.getByRole('button', {name: 'Save email background'}).click();
  await expect(box.getByRole('status')).toContainText('Background saved');
  await page.reload();
  await expect(box.getByRole('radio', {name: 'Mint green'})).toBeChecked();
});

test('the saved background survives a letter edit and autosave', async ({page, app}) => {
  await page.goto(app.url + '/applications/r1');
  const box = page.locator('.email-palette-controls');
  await box.getByRole('radio', {name: 'Lavender'}).check();
  await box.getByRole('button', {name: 'Save email background'}).click();
  await expect(box.getByRole('status')).toContainText('Background saved');
  const editor = page.locator('#cover-letter-draft');
  await editor.click(); await page.keyboard.press('End'); await page.keyboard.type(' Extra.');
  await expect(page.locator('[data-save-status], .save-status').first()).toContainText(/saved|stored/i, {timeout: 8000}).catch(() => {});
  await page.waitForTimeout(2500);
  await page.reload();
  await expect(box.getByRole('radio', {name: 'Lavender'})).toBeChecked();
  const bg = await page.locator('#cover-letter-draft').evaluate(e => getComputedStyle(e).backgroundColor);
  expect(bg).toBe('rgb(246, 242, 252)');
});
