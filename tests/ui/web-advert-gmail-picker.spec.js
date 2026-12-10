// "Add an advert from any job site": the tidied section and the read-only Gmail picker for recruiter emails.
// A fake Gmail reader only: nothing is spawned, no network is used and nothing is ever sent.
import {test as base, expect} from '@playwright/test';
import {once} from 'node:events';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {createDurableReviewStore, createMemoryReviewRepository} from '../../src/application/durable-review-store.js';
import {createSqliteJobImportStore} from '../../src/infrastructure/applications/sqlite-job-import-store.js';

const ME = 'me@example.test';
const TEXT = ['Hi Vijay,', '', 'I am recruiting for a Delivery Lead on behalf of Northwind Insurance, a contract role.', '', 'Role: Delivery Lead', 'Location: London',
  'Rate: £600 per day', 'Ref: JN-123456', '', 'The role leads three agile teams delivering a claims platform with product owners and architects. Outside IR35.',
  '', 'Kind regards,', 'Sam Recruiter'].join('\n');
const THREADS = [
  {threadId: 't1', subject: 'Contract opportunity - Delivery Lead - London', fromName: 'Sam Recruiter | Example Talent', fromAddress: 'sam@example-talent.co.uk', date: '', latestDate: Date.parse('2026-12-07T09:00:00Z'), messageCount: 1, snippet: 'I am recruiting for a Delivery Lead'},
  {threadId: 't2', subject: 'Your weekly newsletter', fromName: 'News', fromAddress: 'news@example.test', date: '', latestDate: Date.parse('2026-12-06T09:00:00Z'), messageCount: 1, snippet: ''},
  {threadId: 't3', subject: 'Following up', fromName: 'Sam Recruiter | Example Talent', fromAddress: 'sam@example-talent.co.uk', date: '', latestDate: Date.parse('2026-12-05T09:00:00Z'), messageCount: 2, snippet: 'Just checking in'}
];
const SAM = 'sam@example-talent.co.uk';

// Like Gmail's from:<address> search: only that sender's threads come back.
function fakeReader(calls) {
  return {mailbox: ME,
    listThreads: async a => { calls.push(['list', a]); return {ok: true, mailbox: ME, threads: THREADS.filter(t => t.fromAddress === a.fromAddress)}; },
    readThread: async a => { calls.push(['read', a]); return {ok: true, mailbox: ME, messages: [{...THREADS[0], messageId: 'm1', rfcMessageId: '<m1@example-talent.co.uk>', references: '', replyTo: '', text: TEXT}]}; }};
}

async function startApp(gmailAdvertReader) {
  const dir = mkdtempSync(path.join(tmpdir(), 'gmail-picker-ui-'));
  const imports = createSqliteJobImportStore({filePath: path.join(dir, 'imports.db')});
  const server = createLocalServer({applicationReviewStore: createDurableReviewStore(createMemoryReviewRepository()), jobImportService: imports, gmailAdvertReader,
    recruiterContactStore: {async listAll() { return []; }, async listByReview() { return []; }, async updateLinkedEmailCandidates() { return []; }},
    outreachRepository: {list: () => [], listDraftOperations: () => [], listSendAttempts: () => [], listSentEmails: () => []}});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  return {url: 'http://127.0.0.1:' + server.address().port,
    async close() { server.closeAllConnections(); await new Promise(r => server.close(r)); imports.close?.(); rmSync(dir, {recursive: true, force: true}); }};
}

const test = base.extend({calls: async ({}, use) => use([]), app: async ({calls}, use) => {
  const app = await startApp(fakeReader(calls));
  try { await use(app); } finally { await app.close(); }
}});

test('pick a recruiter email from Gmail (last 14 days by default), check the filled fields, save and apply it', async ({page, app, calls}) => {
  page.on('dialog', dialog => { throw new Error('No confirmation should be needed on an empty form: ' + dialog.message()); });
  await page.goto(app.url + '/');
  await page.getByText('Add an advert from any job site').click();
  const picker = page.locator('[data-gmail-picker]');
  await expect(picker).toBeHidden();
  await page.getByLabel('A recruiter emailed me').check();
  await expect(picker.getByRole('heading', {name: 'Fill in from Gmail'})).toBeVisible();
  await expect(picker.locator('[data-gmail-status]')).toContainText('Searches your Gmail (' + ME + ')');
  await expect(picker.getByLabel('Recruiter\'s email address to search for')).toHaveValue('');
  await expect(picker.getByLabel('Days back to search')).toHaveValue('14');

  await picker.getByLabel('Recruiter\'s email address to search for').fill(' Sam@Example-Talent.co.uk ');
  await picker.getByRole('button', {name: 'Find their emails'}).click();
  const list = picker.getByRole('list', {name: 'Emails from this address'});
  await expect(list.getByRole('button')).toHaveCount(2);
  await expect(picker.locator('[data-gmail-status]')).toContainText(/2 email thread\(s\) from sam@example-talent\.co\.uk in the last 14 day\(s\), since \d{4}\/\d{2}\/\d{2}/);
  await expect(list).not.toContainText('newsletter');
  expect(calls[0][1].fromAddress).toBe(SAM);

  await list.getByRole('button', {name: /Contract opportunity - Delivery Lead - London/}).click();
  await expect(page.locator('[data-web-advert="recruiterName"]')).toHaveValue('Sam Recruiter');
  await expect(page.locator('[data-web-advert="recruiterEmail"]')).toHaveValue('sam@example-talent.co.uk');
  await expect(page.locator('[data-web-advert="agencyName"]')).toHaveValue('Example Talent');
  await expect(page.locator('[data-web-advert="endClient"]')).toHaveValue('Northwind Insurance');
  await expect(page.locator('[data-web-advert="jobTitle"]')).toHaveValue('Delivery Lead');
  await expect(page.locator('[data-web-advert="location"]')).toHaveValue('London');
  await expect(page.locator('[data-web-advert="payText"]')).toHaveValue('£600 per day, Outside IR35');
  await expect(page.locator('[data-web-advert="jobReference"]')).toHaveValue('JN-123456');
  await expect(page.locator('[data-web-advert="jobDescriptionText"]')).toHaveValue(/three agile teams/);
  await expect(picker.locator('[data-gmail-found]')).toContainText('check each field before saving');
  await expect(picker.locator('[data-gmail-found]')).toContainText('A reply in this Gmail thread, subject "Re: Contract opportunity - Delivery Lead - London"');
  await expect(picker.locator('[data-gmail-status]')).toContainText('Nothing is saved yet');
  expect(calls.map(c => c[0])).toEqual(['list', 'read']);
  expect(calls[1][1]).toEqual({threadId: 't1', fromAddress: SAM, expectedAddress: ME});

  await page.getByRole('button', {name: 'Save advert'}).click();
  await expect(page.locator('[name="jobTitle"]')).toHaveValue('Delivery Lead');
  await expect(page.locator('[name="jobAdvertLink"]')).toHaveValue(/^https:\/\/recruiter-email\.invalid\/advert\/[a-f0-9]{16}$/);
  await expect(page.locator('[name="organisationName"]')).toHaveValue('Example Talent');
  await expect(page.locator('[name="recruiterName"]')).toHaveValue('Sam Recruiter');
  await expect(page.locator('[name="jobReference"]')).toHaveValue('JN-123456');
  await expect(page.locator('form [name="advertiserRelationship"]').first()).toHaveValue('recruitment-intermediary');
  await expect(page.getByText('A reply in their Gmail thread ("Re: Contract opportunity - Delivery Lead - London")')).toBeVisible();
});

test('the picker needs one full recruiter address, says when nothing came from it, and asks before replacing typed details', async ({page, app, calls}) => {
  await page.goto(app.url + '/');
  await page.getByText('Add an advert from any job site').click();
  await page.getByLabel('A recruiter emailed me').check();
  const picker = page.locator('[data-gmail-picker]'), sender = picker.getByLabel('Recruiter\'s email address to search for');
  for (const bad of ['', 'sam', ME]) {
    await sender.fill(bad);
    await picker.getByRole('button', {name: 'Find their emails'}).click();
    await expect(picker.locator('[data-gmail-status]')).toContainText(bad === ME ? 'That is your own address' : 'Enter the recruiter\'s full email address');
  }
  expect(calls).toEqual([]);

  await sender.fill('nobody@example.test');
  await picker.getByRole('button', {name: 'Find their emails'}).click();
  await expect(picker.locator('[data-gmail-status]')).toContainText('No emails from nobody@example.test in the last 14 day(s), since');

  await sender.fill(SAM);
  await picker.getByRole('button', {name: 'Find their emails'}).click();
  await expect(picker.getByRole('list', {name: 'Emails from this address'}).getByRole('button')).toHaveCount(2);
  await page.locator('[data-web-advert="jobTitle"]').fill('Typed by hand');
  page.once('dialog', dialog => dialog.dismiss());
  await picker.getByRole('button', {name: /Contract opportunity/}).click();
  await expect(page.locator('[data-web-advert="jobTitle"]')).toHaveValue('Typed by hand');
  expect(calls.map(c => c[0])).toEqual(['list', 'list']);
});

test('the tidied section: job-site fields for a link, recruiter fields and Gmail for an email, required fields marked', async ({page, app}) => {
  await page.setViewportSize({width: 1280, height: 900});
  await page.goto(app.url + '/');
  await page.getByText('Add an advert from any job site').click();
  const section = page.locator('.web-advert-paste');
  await expect(section.locator('[data-web-advert="jobAdvertLink"]')).toBeVisible();
  await expect(section.locator('[data-web-advert="recruiterName"]')).toBeHidden();
  await expect(section.locator('[data-web-advert="payText"]')).toBeHidden();
  await expect(section.getByText('* needed to save')).toBeVisible();
  for (const name of ['jobAdvertLink', 'jobTitle', 'jobDescriptionText']) await expect(section.locator(`[data-web-advert="${name}"]`)).toHaveAttribute('aria-required', 'true');
  // Short fields sit side by side on a wide screen; the advert text spans the full width.
  const title = await section.locator('[data-web-advert="jobTitle"]').boundingBox(), advertiser = await section.locator('[data-web-advert="advertiserName"]').boundingBox();
  expect(Math.abs(title.y - advertiser.y)).toBeLessThan(4);
  const text = await section.locator('[data-web-advert="jobDescriptionText"]').boundingBox();
  expect(text.width).toBeGreaterThan(title.width * 1.5);
  await page.getByLabel('A recruiter emailed me').check();
  await expect(section.locator('[data-web-advert="jobAdvertLink"]')).toBeHidden();
  await expect(section.locator('[data-web-advert="payText"]')).toBeVisible();
  await expect(section.locator('[data-web-advert="jobReference"]')).toBeVisible();
  await expect(section.locator('[data-gmail-picker]')).toBeVisible();
});

test('without Gmail reading the picker says so and pasting still works', async ({page}) => {
  const app = await startApp(null);
  try {
    await page.goto(app.url + '/');
    await page.getByText('Add an advert from any job site').click();
    await page.getByLabel('A recruiter emailed me').check();
    const picker = page.locator('[data-gmail-picker]');
    await expect(picker.locator('[data-gmail-status]')).toContainText('Reading Gmail is switched off here');
    await expect(picker.getByRole('button', {name: 'Find their emails'})).toBeDisabled();
    await expect(page.locator('[data-web-advert="jobDescriptionText"]')).toBeEditable();
  } finally { await app.close(); }
});

test('you choose how many days back to search; the choice is checked and remembered', async ({page, app, calls}) => {
  await page.goto(app.url + '/');
  await page.getByText('Add an advert from any job site').click();
  await page.getByLabel('A recruiter emailed me').check();
  const picker = page.locator('[data-gmail-picker]'), days = picker.getByLabel('Days back to search');
  await picker.getByLabel('Recruiter\'s email address to search for').fill(SAM);
  for (const bad of ['0', '91', '2.5']) {
    await days.fill(bad);
    await picker.getByRole('button', {name: 'Find their emails'}).click();
    await expect(picker.locator('[data-gmail-status]')).toContainText('a whole number from 1 to 90');
  }
  expect(calls).toEqual([]);
  await days.fill('30');
  await days.dispatchEvent('change');
  await picker.getByRole('button', {name: 'Find their emails'}).click();
  await expect(picker.locator('[data-gmail-status]')).toContainText('in the last 30 day(s), since');
  const after = new Date(Date.now() - 30 * 86400000), expected = after.getUTCFullYear() + '/' + String(after.getUTCMonth() + 1).padStart(2, '0') + '/' + String(after.getUTCDate()).padStart(2, '0');
  expect(calls[0][1].after).toBe(expected);
  await page.reload();
  await page.getByText('Add an advert from any job site').click();
  await page.getByLabel('A recruiter emailed me').check();
  await expect(page.locator('[data-gmail-picker]').getByLabel('Days back to search')).toHaveValue('30');
});
