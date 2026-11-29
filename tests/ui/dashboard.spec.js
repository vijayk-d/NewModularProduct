import {test as base, expect} from '@playwright/test';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createHistoryDashboardHandler} from '../../src/interfaces/http/history-dashboard-http.js';

// Synthetic history only: 130 saved applications, 70 confirmed emails due a follow-up and 60 counted clicks.
// The real dashboard handler runs with a fake snapshot reader, so no database, file or network is touched.
const NOW = Date.parse('2026-11-29T12:00:00Z');
const day = 864e5;
const form = i => ({organisationName: 'Org ' + String(i).padStart(3, '0'), organisationUrl: 'https://org' + i + '.example.test', jobTitle: 'Role ' + i, jobAdvertLink: 'https://www.linkedin.com/jobs/view/' + (5000 + i) + '/'});
function syntheticSnapshot() {
  const reviews = Array.from({length: 130}, (_, i) => ({id: 'r' + i, formData: form(i), createdAt: new Date(NOW - (i * 2 + 60) * day).toISOString()}));
  const sent = Array.from({length: 70}, (_, i) => ({id: 's' + i, reviewId: 'r' + i, sendingAccount: 'me@example.test', messageId: 'msg' + i, email: 'person' + i + '@example.test', status: 'sent', sentAt: new Date(NOW - (10 + (i % 40)) * day).toISOString(), application: form(i)}));
  return {source: 'development', capturedAt: new Date(NOW).toISOString(), databaseBytes: 2048, issues: [], queue: [], sendAttempts: [], draftOperations: [], submissions: [], reviews, sent,
    coverage: {reviews: {status: 'available', complete: true}, outreach: {status: 'available', complete: true}, intelligence: {status: 'available', complete: true}}};
}
const clicks = Array.from({length: 60}, (_, i) => ({at: new Date(NOW - i * 12 * 36e5).toISOString(), kind: i % 3 ? 'advert' : 'profile', linkKey: i % 3 ? 'a-1' : 'p', reviewId: 'r' + i, email: 'person' + i + '@example.test'}));

const test = base.extend({app: async ({}, use) => {
  const handler = createHistoryDashboardHandler({now: () => NOW, readSnapshot: async () => syntheticSnapshot(), linkClicks: () => ({available: true, checkedAt: new Date(NOW).toISOString(), clicks})});
  const server = createServer(async (req, res) => { if (!(await handler(req, res, new URL(req.url, 'http://' + req.headers.host)))) { res.writeHead(404); res.end(); } });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { await use({url: 'http://127.0.0.1:' + server.address().port}); }
  finally { server.closeAllConnections(); await new Promise(r => server.close(r)); }
}});

test('totals, link clicks and both charts come from the stored history', async ({page, app}) => {
  await page.goto(app.url + '/dashboard');
  await expect(page.locator('#status')).toContainText('Dashboard refreshed');
  await expect(page.locator('#cards .card').filter({hasText: 'Saved application records'})).toContainText('130');
  await expect(page.locator('#cards .card').filter({hasText: 'Confirmed outreach emails'})).toContainText('70');
  const clickCards = page.locator('#click-cards .card');
  await expect(clickCards.filter({hasText: 'Counted clicks'})).toContainText('60');
  await expect(clickCards.filter({hasText: 'Profile link clicks'})).toContainText('20');
  await expect(clickCards.filter({hasText: 'Advert link clicks'})).toContainText('40');
  await expect(page.locator('#activity-chart svg[role="img"]')).toHaveAttribute('aria-label', /Saved applications 130, Confirmed emails 70, Recorded submissions 0/);
  await expect(page.locator('#clicks-chart svg[role="img"]')).toHaveAttribute('aria-label', /Advert link 40, Profile link 20/);
  await expect(page.locator('#clicks-chart rect').first()).toBeVisible();
  await expect(page.locator('body')).not.toContainText('person1@example.test');
});

test('vacancy activity pages on the server, 50 rows at a time, and the filter starts at page 1', async ({page, app}) => {
  const requests = [];
  page.on('request', r => { if (r.url().includes('/api/dashboard/list')) requests.push(new URL(r.url()).searchParams.toString()); });
  await page.goto(app.url + '/dashboard');
  const section = page.locator('#vacancies-section'), label = section.locator('[data-page-label]');
  await expect(label).toHaveText('Page 1 of 3');
  await expect(section.locator('tbody tr')).toHaveCount(50);
  await expect(section.getByRole('button', {name: 'Previous page'})).toBeDisabled();
  await section.getByRole('button', {name: 'Next page'}).click();
  await expect(label).toHaveText('Page 2 of 3');
  await section.getByRole('button', {name: 'Next page'}).click();
  await expect(label).toHaveText('Page 3 of 3');
  await expect(section.locator('tbody tr')).toHaveCount(30);
  await expect(section.getByRole('button', {name: 'Next page'})).toBeDisabled();
  await expect(page.locator('#row-count')).toContainText('Showing 101–130 of 130');
  await section.getByRole('button', {name: 'Previous page'}).click();
  await expect(label).toHaveText('Page 2 of 3');
  await page.locator('#filter').fill('Role 12');
  await expect(label).toHaveText('Page 1 of 1');
  await expect(section.locator('tbody tr')).toHaveCount(11);
  expect(requests.some(q => q.includes('offset=100'))).toBe(true);
  expect(requests.some(q => q.includes('q=Role+12') && q.includes('offset=0'))).toBe(true);
});

test('follow-ups and clicks by application have their own pagers', async ({page, app}) => {
  await page.goto(app.url + '/dashboard');
  const followUps = page.locator('#follow-ups-section');
  await expect(followUps.locator('[data-page-label]')).toHaveText('Page 1 of 2');
  await expect(page.locator('#follow-up-note')).toContainText('70 application(s)');
  await followUps.getByRole('button', {name: 'Next page'}).click();
  await expect(followUps.locator('[data-page-label]')).toHaveText('Page 2 of 2');
  await expect(followUps.locator('tbody tr')).toHaveCount(20);
  const clicksSection = page.locator('#clicks-section');
  await expect(clicksSection.locator('[data-page-label]')).toHaveText('Page 1 of 2');
  await expect(clicksSection.locator('tbody tr').first()).toContainText('Org 000');
  await clicksSection.getByRole('button', {name: 'Next page'}).click();
  await expect(clicksSection.locator('[data-page-label]')).toHaveText('Page 2 of 2');
  await expect(clicksSection.locator('tbody tr')).toHaveCount(10);
  await expect(page.locator('#vacancies-section [data-page-label]')).toHaveText('Page 1 of 3');
});
