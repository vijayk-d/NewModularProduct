import {test as base, expect} from '@playwright/test';
import {once} from 'node:events';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {createSqliteToneDecisionStore} from '../../src/infrastructure/tone-advisor/sqlite-tone-decision-store.js';

const filler = n => Array.from({length: n}, (_, i) => 'word' + i).join(' ');
const advert = 'Work with engineers on AWS cloud infrastructure, CI/CD pipelines, APIs and microservices, tracked in Jira. ' + filler(100);

const test = base.extend({app: async ({}, use) => {
  const store = createSqliteToneDecisionStore({filePath: ':memory:'});
  const review = {formData: {jobTitle: 'Delivery Manager', jobDescriptionText: advert, jobAdvertLink: 'https://www.linkedin.com/jobs/view/1/', advertiserRelationship: 'recruitment-intermediary', organisationName: 'Example'},
    prepared: {jobDescription: {role: 'Delivery Manager'}, coverLetter: {subject: 'Application', plainText: 'Dear x'}, recommendation: {bestCv: {role_code: 'PM'}, ats: {score: 70}}, rankedCvs: []},
    currentDraftPlainText: 'Dear x', currentDraftHtml: '<p>Dear x</p>', currentDraftSubject: 'Application', letterTone: 'professional'};
  const reviews = new Map([['r', review]]);
  const rows = Array.from({length: 8}, (_, i) => ({reviewId: 'a' + i, advertiserRelationship: 'recruitment-intermediary'}));
  rows.forEach((r, i) => store.record({reviewId: r.reviewId, advisorVersion: 'tone-advisor-v1', suggestedPrimary: 'technical', confidence: 'high', chosenTone: i < 7 ? 'concise' : 'technical', followed: i >= 7, signals: []}));
  const server = createLocalServer({applicationReviewStore: reviews, toneDecisionStore: store, insightsSnapshot: {read: () => ({rows, builtAt: Date.now()}), schedule() {}, status: () => ({})},
    toneCoinTossEnabled: () => true, toneRandom: () => 0.2});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { await use({url: 'http://127.0.0.1:' + server.address().port, store, reviews}); }
  finally { server.closeAllConnections(); await new Promise(r => server.close(r)); store.close(); }
}});

test('approve a proposed tone adjustment on Tone tuning, then retire it', async ({page, app}) => {
  page.on('dialog', d => { throw new Error('No browser dialog expected: ' + d.message()); });
  await page.goto(app.url + '/insights/tone/tuning');
  await expect(page.locator('[data-tuning-note]')).toContainText('your Letter tone is never set for you');
  const proposal = page.locator('[data-tuning-proposal="technical|agency|concise"]');
  await expect(proposal).toContainText('7 of 8');
  await proposal.getByRole('button', {name: 'Approve'}).click();
  await expect(page.locator('[data-tuning-done]')).toHaveText('Approved. The suggestion now includes this adjustment.');
  await expect(page.locator('[data-tuning-proposal]')).toHaveCount(0);
  await page.locator('[data-tuning-active="1"]').getByRole('button', {name: 'Retire'}).click();
  await expect(page.locator('[data-tuning-done]')).toHaveText('Retired. The suggestion no longer uses it.');
  await expect(page.locator('[data-tuning-active]')).toHaveCount(0);
});

test('toss a coin between two tones on the review page; the draw is shown and the Letter tone is unchanged', async ({page, app}) => {
  page.on('dialog', d => { throw new Error('No browser dialog expected: ' + d.message()); });
  await page.goto(app.url + '/applications/r');
  const toss = page.locator('[data-tone-toss]');
  await toss.locator('summary').click();
  await toss.getByLabel('First tone').selectOption('warm');
  await toss.getByLabel('Second tone').selectOption('concise');
  await toss.getByRole('button', {name: 'Toss the coin'}).click();
  await expect(toss.locator('[data-tone-toss-status]')).toContainText('Confirm that this role is not a priority');
  await toss.getByLabel('This role is not a priority and both tones are fine').check();
  await toss.getByRole('button', {name: 'Toss the coin'}).click();
  const result = page.locator('[data-tone-toss-result]');
  await expect(result).toContainText('Coin toss between Concise and understated and Warm and conversational: Concise and understated.');
  await expect(result).toHaveAttribute('data-tone-toss-drawn', 'concise');
  expect(app.reviews.get('r').letterTone).toBe('professional');
  await page.reload();
  await expect(page.locator('[data-tone-toss-result]')).toHaveAttribute('data-tone-toss-drawn', 'concise');
  await expect(page.locator('[data-tone-toss-button]')).toHaveCount(0);
});

test('Tone tuning shows whether "adverts like this one" is on and how much data it has', async ({page, app}) => {
  await page.goto(app.url + '/insights/tone/tuning');
  const section = page.getByRole('region', {name: 'Adverts like this one'});
  await expect(section.locator('[data-similarity-state]')).toHaveAttribute('data-similarity-state', 'off');
  await expect(section).toContainText('Needs at least 21 earlier applications');
  await expect(section).toContainText('no download, no provider call');
});
