import {test as base, expect} from '@playwright/test';
import {once} from 'node:events';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {createApplicationAnswersStore} from '../../src/infrastructure/applications/sqlite-application-answers-store.js';
import {reviewFixture} from '../fixtures/cv-tailoring-fixtures.js';

// Mark as important (docs/mark-as-important-design.md): a checkbox at the end of the cover letter toolbar.
const test = base.extend({app: async ({}, use, testInfo) => {
  const reviews = reviewFixture(), r = reviews.get('r1');
  const relationship = testInfo.title.includes('recruiter') ? 'recruitment-intermediary' : 'direct-employer';
  reviews.set('r1', {...r, formData: {...r.formData, advertiserRelationship: relationship}});
  const enabled = !testInfo.title.includes('switched off');
  const server = createLocalServer({applicationReviewStore: reviews, answersStore: createApplicationAnswersStore({filePath: ':memory:'}), markAsImportantEnabled: () => enabled,
    recruiterContactStore: {async listAll() { return []; }, async listByReview() { return []; }}, outreachRepository: {list: () => [], listDraftOperations: () => [], listSendAttempts: () => [], listSentEmails: () => []}});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { await use({url: 'http://127.0.0.1:' + server.address().port, reviews}); }
  finally { server.closeAllConnections(); await new Promise(res => server.close(res)); }
}});

test('a direct employer starts unticked; ticking saves and is kept after a reload', async ({page, app}) => {
  await page.goto(app.url + '/applications/r1');
  const toolbar = page.getByRole('toolbar', {name: 'Cover letter formatting'});
  const box = toolbar.getByRole('checkbox', {name: /Mark as important/});
  await expect(box).toBeVisible();
  await expect(box).not.toBeChecked();
  await expect(toolbar.locator('[data-mark-important-status]')).toHaveText('(default)');
  await expect(toolbar.locator('[data-mark-important]')).toHaveAttribute('title', /red !.*not for direct employers/);
  await box.check();
  await expect(toolbar.locator('[data-mark-important-status]')).toHaveText('Saved: emails will be marked important.');
  expect(app.reviews.get('r1').formData.markAsImportant).toBe(true);
  await page.reload();
  await expect(page.getByRole('toolbar', {name: 'Cover letter formatting'}).getByRole('checkbox', {name: /Mark as important/})).toBeChecked();
});

test('a recruiter advert starts ticked', async ({page, app}) => {
  await page.goto(app.url + '/applications/r1');
  await expect(page.getByRole('toolbar', {name: 'Cover letter formatting'}).getByRole('checkbox', {name: /Mark as important/})).toBeChecked();
});

test('switched off, the checkbox is not shown', async ({page, app}) => {
  await page.goto(app.url + '/applications/r1');
  await expect(page.getByRole('toolbar', {name: 'Cover letter formatting'}).getByRole('button', {name: 'Keywords'})).toBeVisible();
  await expect(page.locator('[data-mark-important]')).toBeHidden();
});
