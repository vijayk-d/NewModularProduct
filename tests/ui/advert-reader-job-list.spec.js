// LinkedIn advert reader v0.5.4: the Extract button also works on the Jobs search and collection lists, and reads only the
// job shown beside the list. Runs the real userscript on local stand-in pages with stubbed GM_* functions; nothing reaches LinkedIn.
import {test as base, expect} from '@playwright/test';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';

const SCRIPT = readFileSync(new URL('../../tampermonkey/LinkedIn-Job-Advert-Reader-v0.5.4-dual-port.user.js', import.meta.url), 'utf8');
// Two jobs in the list on the left; the first card is NOT the job shown, so it must never be read as this job.
const listCard = (id, company, title) => `<li><a href="/jobs/view/${id}/">${title}</a><div>${company}</div><div>London, United Kingdom · 1 day ago · 12 applicants</div></li>`;
const LIST = `<ul class="jobs-list">${listCard(111, 'Wrong Company Ltd', 'Wrong Title')}${listCard(222, 'Example Insurance Group', 'Delivery Lead')}</ul>`;
const detail = cls => `<div${cls ? ` class="${cls}"` : ''}><div><a href="/company/example-insurance/">Example Insurance Group</a></div>
  <h1><a href="/jobs/view/222/">Delivery Lead</a></h1><div>London Area, United Kingdom · 2 days ago · 30 applicants</div>
  <section><h2>About the job</h2><p>Lead delivery for a claims platform. Hybrid, two days in the office.</p></section>
  <section><h2>About the company</h2><p>Example Insurance Group</p><p>A UK insurer.</p></section></div>`;
const PAGES = {
  '/jobs/search/': `<main>${LIST}${detail('jobs-search__job-details--container')}</main>`,
  '/jobs/collections/recommended/': `<main><div>${LIST}</div><div>${detail('')}</div></main>`,
  '/jobs/view/222/': `<main>${detail('')}</main>`,
  '/jobs/search-results/': `<main><div>${LIST}<div><h2>About the job</h2><p>Text with no link to its job.</p></div></div></main>`
};

const test = base.extend({site: async ({}, use) => {
  const server = createServer((req, res) => { res.writeHead(200, {'content-type': 'text/html; charset=utf-8'}); res.end(`<!doctype html><html><body>${PAGES[new URL(req.url, 'http://x').pathname] || '<main>Home</main>'}</body></html>`); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { await use('http://127.0.0.1:' + server.address().port); } finally { await new Promise(r => server.close(r)); }
}});

async function load(page, url) {
  await page.addInitScript(() => {
    window.__gm = {}; window.__alerts = [];
    window.GM_getValue = (k, d) => (k in window.__gm ? window.__gm[k] : d);
    window.GM_setValue = (k, v) => { window.__gm[k] = v; };
    window.GM_setClipboard = () => {}; window.GM_xmlhttpRequest = () => ({abort() {}});
    window.alert = message => { window.__alerts.push(String(message)); };
  });
  await page.goto(url);
  await page.addScriptTag({content: SCRIPT});
}
const extractButton = page => page.getByRole('button', {name: 'Extract LinkedIn job'});
const panelText = page => page.locator('#ljr-review-panel textarea').inputValue();

test('on the Jobs search list the reader reads the job shown beside the list, not the first job in the list', async ({page, site}) => {
  await load(page, site + '/jobs/search/?keywords=delivery&currentJobId=222');
  await extractButton(page).click();
  await expect(page.locator('#ljr-review-panel')).toBeVisible();
  const shown = await panelText(page);
  expect(shown).toContain('JOB ID: 222');
  expect(shown).toContain('URL: https://www.linkedin.com/jobs/view/222/');
  expect(shown).toContain('JOB TITLE: Delivery Lead');
  expect(shown).toContain('ADVERTISING COMPANY / AGENCY: Example Insurance Group');
  expect(shown).toContain('Lead delivery for a claims platform');
  expect(shown).not.toContain('Wrong Company Ltd');
  expect(shown).not.toContain('Wrong Title');
});

test('a collection list without a known panel class still finds the job beside the list', async ({page, site}) => {
  await load(page, site + '/jobs/collections/recommended/?currentJobId=222');
  await extractButton(page).click();
  const shown = await panelText(page);
  expect(shown).toContain('JOB TITLE: Delivery Lead');
  expect(shown).not.toContain('Wrong Company Ltd');
});

test('the job page itself still works as before', async ({page, site}) => {
  await load(page, site + '/jobs/view/222/');
  await extractButton(page).click();
  const shown = await panelText(page);
  expect(shown).toContain('JOB ID: 222');
  expect(shown).toContain('JOB TITLE: Delivery Lead');
});

test('no button on a list with no job chosen, and the button follows the chosen job without a reload', async ({page, site}) => {
  await load(page, site + '/jobs/search/?keywords=delivery');
  await expect(extractButton(page)).toHaveCount(0);
  await page.evaluate(() => history.pushState({}, '', '/jobs/search/?keywords=delivery&currentJobId=222'));
  await expect(extractButton(page)).toBeVisible({timeout: 3000});
});

test('when the job details beside the list cannot be found, it says how to fix it and reads nothing', async ({page, site}) => {
  await load(page, site + '/jobs/search-results/?currentJobId=222');
  await extractButton(page).click();
  await expect.poll(() => page.evaluate(() => window.__alerts.length)).toBe(1);
  expect((await page.evaluate(() => window.__alerts))[0]).toContain('Click the job title to open it on its own page');
  await expect(page.locator('#ljr-review-panel')).toHaveCount(0);
});
