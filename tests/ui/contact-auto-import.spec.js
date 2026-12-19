// Tampermonkey contact bridge v0.9.7: automatic import only for tabs the app opened, when the app's tick box is ticked.
// Runs the real userscript on local stand-in pages with stubbed GM_* functions; nothing reaches LinkedIn.
import {test as base, expect} from '@playwright/test';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';

const SCRIPT = readFileSync(new URL('../../tampermonkey/Clean-LinkedIn-Contact-Bridge-v0.9.7-dual-port.user.js', import.meta.url), 'utf8');
const card = (name, role) => `<li><a href="https://www.linkedin.com/in/${name.toLowerCase().replace(/\s+/g, '-')}/" aria-label="View ${name} profile"><span>${name}</span></a><div>${role}</div><div>London, United Kingdom</div></li>`;
const PEOPLE = `<!doctype html><html><body><main><ul>${card('Alex Morgan', 'Head of Talent Acquisition at Acme')}${card('Sam Patel', 'Engineering Director at Acme')}</ul></main></body></html>`;
// A People page that shows two people, then two more each time Show more results is pressed (three loads in all).
const MORE = '<!doctype html><html><body><main><ul id="people">' + card('Alex Morgan', 'Head of Talent Acquisition at Acme') + card('Sam Patel', 'Engineering Director at Acme') + '</ul><button type="button" id="more">Show more results</button></main><script>' + "let n=0;const names=[['Jo Reed','Delivery Lead at Acme'],['Kim Lowe','Programme Manager at Acme'],['Lee Hart','Head of PMO at Acme'],['Max Ford','CTO at Acme'],['Ned Cole','COO at Acme'],['Oli Webb','Product Director at Acme']];document.getElementById('more').addEventListener('click',()=>{setTimeout(()=>{for(const [name,role] of names.slice(n,n+2))document.getElementById('people').insertAdjacentHTML('beforeend','<li><a href=\"https://www.linkedin.com/in/'+name.toLowerCase().replace(/ /g,'-')+'/\" aria-label=\"View '+name+' profile\"><span>'+name+'</span></a><div>'+role+'</div><div>London</div></li>');n+=2;if(n>=names.length)document.getElementById('more').remove();},50);});" + '</scr' + 'ipt></body></html>';
const APP = `<!doctype html><html><body><nav><label><input type="checkbox" data-auto-import-tabs checked> Import contacts automatically from these tabs</label><label><input type="checkbox" data-close-import-tabs checked> Close these tabs</label><button type="button" data-open-search-tabs='["https://www.linkedin.com/company/acme/people/?keywords=talent","https://www.linkedin.com/search/results/people/?keywords=director&currentCompany=%5B%22123%22%5D"]'>Open tabs</button></nav></body></html>`;

const test = base.extend({site: async ({}, use) => {
  const server = createServer((req, res) => { res.writeHead(200, {'content-type': 'text/html; charset=utf-8'}); res.end(req.url.startsWith('/app') ? APP : req.url.includes('more=1') ? MORE : PEOPLE); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { await use('http://127.0.0.1:' + server.address().port); } finally { await new Promise(r => server.close(r)); }
}});

// GM stubs: storage in window.__gm, requests recorded in window.__requests and answered with a confirmed receipt.
async function load(page, url, {store = {}, hostname = 'www.linkedin.com', importStatus = 200, hidden = false} = {}) {
  await page.addInitScript(({store, hostname, importStatus, hidden}) => {
    if (hidden) Object.defineProperty(document, 'visibilityState', {get: () => 'hidden'});
    window.__gm = store; window.__requests = []; window.__nmpTestHostname = hostname; window.__nmpAutoStepMs = 100; window.__nmpAutoWaitMs = 3000; window.__nmpCloseDelayMs = 50; window.__closed = 0; window.close = () => { window.__closed++; };
    window.GM_getValue = (k, d) => (k in window.__gm ? JSON.parse(JSON.stringify(window.__gm[k])) : d);
    window.GM_setValue = (k, v) => { window.__gm[k] = JSON.parse(JSON.stringify(v)); };
    window.GM_xmlhttpRequest = o => { const body = JSON.parse(o.data); window.__requests.push({url: o.url, count: body.recruiters.length, domain: body.emailDomain});
      setTimeout(() => o.onload({status: importStatus, finalUrl: o.url, responseText: JSON.stringify({ok: true, imported: body.recruiters.length, duplicates: 0})}), 10); return {abort() {}}; };
  }, {store, hostname, importStatus, hidden});
  await page.goto(url);
  await page.addScriptTag({content: SCRIPT});
}
const pending = (url, extra = {}) => ({pendingAutoTabs: {origin: 'http://127.0.0.1:3000', createdAt: Date.now(), entries: [{url, used: false}]}, emailDomain: {domain: 'acme.test', organisation: 'Acme', savedAt: ''}, ...extra});

test('on the app, clicking a search-tab button remembers those tabs for automatic import', async ({page, site}) => {
  await load(page, site + '/app', {hostname: '127.0.0.1'});
  await page.evaluate(() => { window.open = () => null; });
  await page.getByRole('button', {name: 'Open tabs'}).click();
  const stored = await page.evaluate(() => window.__gm.pendingAutoTabs);
  expect(stored.origin).toBe(site);
  expect(stored.entries.map(e => e.url)).toHaveLength(2);
  expect(stored.entries.every(e => e.used === false)).toBe(true);
  expect(stored.auto).toBe(true);
  expect(stored.close).toBe(true);
  await expect(page.locator('#nmp-bridge-toast')).toContainText('the 2 LinkedIn tab(s) just opened will import their contacts into this app');
});

test('a tab opened by the app imports its visible contacts into that app automatically', async ({page, site}) => {
  await load(page, site + '/company/acme/people/?keywords=talent&origin=COMPANY_PAGE', {store: pending('https://www.linkedin.com/company/acme/people/?keywords=talent', {destination: 'both'})});
  const panel = page.getByRole('region', {name: 'LinkedIn contact import review'});
  await expect(panel.getByRole('heading')).toContainText('Automatic import: 2 clean LinkedIn contact(s) to Development (3000)');
  await expect(panel.getByRole('status')).toContainText('Development (3000): CONFIRMED — 2 imported');
  const requests = await page.evaluate(() => window.__requests);
  expect(requests).toEqual([{url: 'http://127.0.0.1:3000/api/recruiters/import', count: 2, domain: 'acme.test'}]);
  const gm = await page.evaluate(() => window.__gm);
  expect(gm.destination).toBe('both');
  expect(gm.pendingAutoTabs.entries[0].used).toBe(true);
});

test('pages not opened by the app, or with automatic import switched off, wait for the Import button', async ({page, site}) => {
  await load(page, site + '/company/acme/people/?keywords=talent', {store: {emailDomain: {domain: 'acme.test'}}});
  await expect(page.getByRole('button', {name: 'Import clean LinkedIn contacts'})).toBeVisible();
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => window.__requests.length)).toBe(0);
  await expect(page.getByRole('region', {name: 'LinkedIn contact import review'})).toHaveCount(0);
});

test('switched off: no automatic import even for a tab the app opened', async ({page, site}) => {
  await load(page, site + '/company/acme/people/?keywords=talent', {store: pending('https://www.linkedin.com/company/acme/people/?keywords=talent', {autoImport: false})});
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => window.__requests.length)).toBe(0);
});

test('without a saved domain, automatic import explains itself and sends nothing', async ({page, site}) => {
  const store = pending('https://www.linkedin.com/company/acme/people/?keywords=talent'); delete store.emailDomain;
  await load(page, site + '/company/acme/people/?keywords=talent', {store});
  await expect(page.getByRole('region', {name: 'LinkedIn contact import review'}).getByRole('status')).toContainText('no business domain is saved');
  expect(await page.evaluate(() => window.__requests.length)).toBe(0);
  await page.locator('[data-nmp-auto-switch]').uncheck();
  expect(await page.evaluate(() => window.__gm.autoImport)).toBe(false);
});

test('unticking the app box makes the opened tabs wait for the Import button', async ({page, site}) => {
  await load(page, site + '/app', {hostname: '127.0.0.1'});
  await page.evaluate(() => { window.open = () => null; });
  await page.locator('[data-auto-import-tabs]').uncheck();
  await page.getByRole('button', {name: 'Open tabs'}).click();
  expect(await page.evaluate(() => window.__gm.pendingAutoTabs.auto)).toBe(false);
  await expect(page.locator('#nmp-bridge-toast')).toContainText('automatic import is unticked on this page');
});

test('a tab opened while the app box was unticked does not import', async ({page, site}) => {
  const store = pending('https://www.linkedin.com/company/acme/people/?keywords=talent'); store.pendingAutoTabs.auto = false;
  await load(page, site + '/company/acme/people/?keywords=talent', {store});
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => window.__requests.length)).toBe(0);
  await expect(page.getByRole('button', {name: 'Import clean LinkedIn contacts'})).toBeVisible();
});


test('with "Close these tabs" ticked, the tab stays open after the import and closes when Gmail drafting starts', async ({page, site}) => {
  const store = pending('https://www.linkedin.com/company/acme/people/?keywords=talent'); store.pendingAutoTabs.close = true;
  await load(page, site + '/company/acme/people/?keywords=talent', {store});
  await expect(page.locator('#nmp-bridge-toast')).toContainText('2 contact(s) imported into Development (3000). This tab closes when Gmail drafting starts');
  await page.waitForTimeout(2500);
  expect(await page.evaluate(() => window.__closed)).toBe(0);
  // Drafting started in the other app: nothing closes.
  await page.evaluate(() => { window.__gm.closeSearchTabs = {at: Date.now() + 1, port: '3100'}; });
  await page.waitForTimeout(2500);
  expect(await page.evaluate(() => window.__closed)).toBe(0);
  await page.evaluate(() => { window.__gm.closeSearchTabs = {at: Date.now() + 2, port: '3000'}; });
  await expect.poll(() => page.evaluate(() => window.__closed), {timeout: 6000}).toBe(1);
});

test('on the app, Gmail drafting starting tells the LinkedIn tabs to close', async ({page, site}) => {
  await load(page, site + '/app', {hostname: '127.0.0.1'});
  const port = new URL(site).port;
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('nmp-close-search-tabs')));
  const signal = await page.evaluate(() => window.__gm.closeSearchTabs);
  expect(signal.port).toBe(port);
  expect(signal.at).toBeGreaterThan(Date.now() - 10000);
});

test('the tab stays open when the box was unticked, or when the import is not confirmed', async ({page, site}) => {
  await load(page, site + '/company/acme/people/?keywords=talent', {store: pending('https://www.linkedin.com/company/acme/people/?keywords=talent')});
  await expect(page.getByRole('region', {name: 'LinkedIn contact import review'}).getByRole('status')).toContainText('CONFIRMED');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__closed)).toBe(0);

  const store = pending('https://www.linkedin.com/company/acme/people/?keywords=talent'); store.pendingAutoTabs.close = true;
  await load(page, site + '/company/acme/people/?keywords=talent', {store, importStatus: 500});
  await expect(page.getByRole('region', {name: 'LinkedIn contact import review'}).getByRole('status')).not.toContainText('Waiting for import receipt', {timeout: 5000});
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__closed)).toBe(0);
});

test('unticking "Close these tabs" in the app keeps the opened tabs open', async ({page, site}) => {
  await load(page, site + '/app', {hostname: '127.0.0.1'});
  await page.evaluate(() => { window.open = () => null; });
  await page.locator('[data-close-import-tabs]').uncheck();
  await page.getByRole('button', {name: 'Open tabs'}).click();
  expect(await page.evaluate(() => window.__gm.pendingAutoTabs.close)).toBe(false);
});

test('the bridge loads the rest of the People results (Show more results) before importing, then stops when no one new appears', async ({page, site}) => {
  await load(page, site + '/company/acme/people/?keywords=talent&more=1', {store: pending('https://www.linkedin.com/company/acme/people/?keywords=talent&more=1')});
  const panel = page.getByRole('region', {name: 'LinkedIn contact import review'});
  await expect(panel.getByRole('heading')).toContainText('Automatic import: 8 clean LinkedIn contact(s)', {timeout: 15000});
  await expect(panel.getByRole('status')).toContainText('CONFIRMED');
  expect(await page.evaluate(() => window.__requests.map(r => r.count))).toEqual([8]);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('the Import button also loads the rest of the results before the review', async ({page, site}) => {
  await load(page, site + '/company/acme/people/?more=1', {store: {emailDomain: {domain: 'acme.test'}}});
  await page.getByRole('button', {name: 'Import clean LinkedIn contacts'}).click();
  await expect(page.getByRole('region', {name: 'LinkedIn contact import review'})).toContainText('8 clean LinkedIn contact', {timeout: 15000});
});

test('a background tab (never looked at) still imports the contacts it has, instead of waiting to be viewed', async ({page, site}) => {
  await load(page, site + '/company/acme/people/?keywords=talent', {store: pending('https://www.linkedin.com/company/acme/people/?keywords=talent'), hidden: true});
  const panel = page.getByRole('region', {name: 'LinkedIn contact import review'});
  await expect(panel.getByRole('status')).toContainText('CONFIRMED', {timeout: 15000});
  expect(await page.evaluate(() => window.__requests.map(r => r.count))).toEqual([2]);
});

test('loading more people stops at the per-tab limit, so a few tabs cannot send hundreds of contacts', async ({page, site}) => {
  await page.addInitScript(() => { window.__nmpMaxContacts = 5; });
  await load(page, site + '/company/acme/people/?keywords=talent&more=1', {store: pending('https://www.linkedin.com/company/acme/people/?keywords=talent&more=1')});
  const panel = page.getByRole('region', {name: 'LinkedIn contact import review'});
  await expect(panel.getByRole('status')).toContainText('CONFIRMED', {timeout: 15000});
  expect(await page.evaluate(() => window.__requests.map(r => r.count))).toEqual([5]);
});

test('a confirmed import is recorded for the JobApp page, and the page side passes it on as an event', async ({page, site}) => {
  await load(page, site + '/company/acme/people/?keywords=talent', {store: pending('https://www.linkedin.com/company/acme/people/?keywords=talent')});
  await expect(page.getByRole('region', {name: 'LinkedIn contact import review'}).getByRole('status')).toContainText('CONFIRMED');
  const last = await page.evaluate(() => window.__gm.lastImport);
  expect(last).toMatchObject({port: '3000', kind: 'confirmed', imported: 2, duplicates: 0, count: 2, emailDomain: 'acme.test'});

  const app = await page.context().newPage();
  await load(app, site + '/app', {hostname: '127.0.0.1', store: {}});
  await app.evaluate(() => { window.__events = []; document.addEventListener('nmp-contacts-imported', e => window.__events.push(JSON.parse(e.detail))); });
  const port = new URL(site).port;
  await app.evaluate(p => { window.__gm.lastImport = {at: Date.now(), port: p, kind: 'confirmed', imported: 3, duplicates: 1, emailDomain: 'acme.test'}; }, port);
  await expect.poll(() => app.evaluate(() => window.__events.length), {timeout: 6000}).toBe(1);
  await app.evaluate(() => { window.__gm.lastImport = {at: Date.now() + 1, port: '1', kind: 'confirmed'}; });
  await app.waitForTimeout(2500);
  expect(await app.evaluate(() => window.__events.length)).toBe(1);
});

test('the script matches every LinkedIn page, and the button appears when the People tab is reached without a reload', async ({page, site}) => {
  expect(SCRIPT).toContain('// @match        https://www.linkedin.com/*');
  expect(SCRIPT).not.toContain('@match        https://www.linkedin.com/company/*/people/*');
  await load(page, site + '/company/acme/');
  const button = page.getByRole('button', {name: 'Import clean LinkedIn contacts'});
  await expect(button).toHaveCount(0);
  await page.evaluate(() => history.pushState({}, '', '/company/acme/people?keywords=head'));
  await expect(button).toBeVisible({timeout: 3000});
  await page.evaluate(() => history.pushState({}, '', '/company/acme/about/'));
  await expect(button).toHaveCount(0, {timeout: 3000});
});
