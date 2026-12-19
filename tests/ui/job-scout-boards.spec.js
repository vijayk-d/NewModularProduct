// Job Scout with a second job board (Career Alert): tick the board, run, see its cards, and import one by paste.
// Fixed advert sources and stubbed external pages: nothing reaches Gmail, LinkedIn or Career Alert.
import {test as base, expect} from '@playwright/test';
import {once} from 'node:events';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {createFixedAdvertSource} from '../../src/application/job-scout/advert-sources.js';

const at = new Date().toISOString();
const linkedin = {sourceKey: 'linkedin:501', source: 'linkedin-alert', jobId: '501', link: 'https://www.linkedin.com/jobs/view/501/', title: 'Senior Delivery Manager',
  company: 'Acme Ltd', location: 'London', workPattern: 'hybrid', text: 'Senior Delivery Manager', receivedAt: at};
const career = (id, title, company, o = {}) => ({sourceKey: 'careeralert:' + id, source: 'careeralert-alert', jobId: '', link: 'https://click.careeralert.co.uk/campaign/clicked/' + id,
  title, company, location: 'London', workPattern: 'hybrid', salary: '', text: title, receivedAt: at, ...o});

const test = base.extend({app: async ({context}, use) => {
  await context.route(/^https:\/\/(www\.linkedin\.com|click\.careeralert\.co\.uk)\//, route => route.fulfill({status: 200, contentType: 'text/html', body: '<title>Advert stub</title>'}));
  const server = createLocalServer({
    jobScoutSources: [createFixedAdvertSource([linkedin], {name: 'LinkedIn job alerts (Gmail)'}),
      createFixedAdvertSource([career('c1', 'Senior Delivery Manager', 'Acme'), career('c2', 'Delivery Manager', 'Beta Group', {salary: '£650/day'})], {name: 'Career Alert job alerts (Gmail)', board: 'careeralert'})],
    jobScoutCvs: async () => [{roleCode: 'DM', roleName: 'Delivery Manager', statements: ['Delivered agile delivery for five teams, reducing lead time by 30%']}],
    jobScoutEnabled: () => ({scout: true, daily: false})});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { await use({url: 'http://127.0.0.1:' + server.address().port}); }
  finally { server.closeAllConnections(); await new Promise(r => server.close(r)); }
}});

test('Job Scout reads a second board only once it is ticked, joins the same job across boards, and imports by paste', async ({page, app}) => {
  await page.goto(app.url + '/job-scout');
  await page.getByRole('button', {name: 'Run Job Scout now'}).click();
  await expect(page.locator('[data-last-run]')).toContainText('1 advert(s) found, 1 new');
  await expect(page.locator('[data-candidate^="careeralert:"]')).toHaveCount(0);

  await page.locator('summary', {hasText: 'Preferences'}).click();
  const tick = page.getByRole('checkbox', {name: /Career Alert/});
  await expect(tick).not.toBeChecked();
  await tick.check();
  await page.getByRole('button', {name: 'Save preferences'}).click();
  await expect(page.locator('#scout-status')).toHaveText('Preferences saved. Rescore to apply them now.');

  await page.getByRole('button', {name: 'Run Job Scout now'}).click();
  await expect(page.locator('[data-last-run]')).toContainText('1 new');
  await expect(page.locator('[data-candidate="careeralert:c1"]')).toHaveCount(0);
  await expect(page.locator('[data-candidate="linkedin:501"] [data-source]')).toContainText('Also in a Career Alert email');
  const beta = page.locator('[data-candidate="careeralert:c2"]');
  await expect(beta.locator('[data-source]')).toContainText('From a Career Alert email');
  await expect(beta).toContainText('£650/day');

  const popup = page.waitForEvent('popup');
  await beta.getByRole('link', {name: 'Import'}).click();
  await (await popup).close();
  await expect(page.locator('#scout-status')).toContainText('Add an advert from any job site');

  await page.reload();
  await page.locator('summary', {hasText: 'Preferences'}).click();
  await expect(page.getByRole('checkbox', {name: /Career Alert/})).toBeChecked();
});
