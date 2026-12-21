import {test as base, expect} from '@playwright/test';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {attachShell} from '../../src/interfaces/http/app-shell.js';
import {once} from 'node:events';
import {createOutreachRepository} from '../../src/infrastructure/outreach/sqlite-outreach-repository.js';
import {createSendQueueStore} from '../../src/infrastructure/send-queue/sqlite-send-queue-store.js';
import {createOutreachHttpHandler} from '../../src/interfaces/http/outreach-queue-http.js';
import {messageEditVersion} from '../../src/application/queue-message-editor.js';

// A fake Gmail sender: nothing leaves the machine. "Sent" rows become repeat sends, like the real ledger.
function fakeSender(repository) {
  const sent = new Set(), commits = [], failNext = new Set();
  let gate = null;
  return {commits, sent, failNext, hold() { let open; gate = new Promise(r => { open = r; }); return () => { gate = null; open(); }; },
    getStatus: () => ({configuredMailbox: 'me@example.test', sendingEnabled: true, reason: ''}),
    eligibility: item => ({eligible: true, mode: sent.has(item.id) ? 'repeat' : 'new', label: 'Send email'}),
    async prepare({queueId}) { if (failNext.delete(queueId)) throw new Error('Preparation failed; nothing sent: Gmail could not be reached.'); const item = repository.getById(queueId); return {ticket: 't:' + queueId, mode: sent.has(queueId) ? 'repeat' : 'new', recipient: item.email}; },
    cancel: () => ({cancelled: true}),
    async commit({ticket}) { const id = ticket.slice(2); if (gate) await gate; commits.push(id); sent.add(id); return {sent: true, persistenceConfirmed: true, messageId: 'm-' + id}; }};
}

const row = (reviewId, n, org) => ({applicationKey: reviewId, reviewId, contactId: reviewId + n, email: `person${n}@${org.toLowerCase()}.test`, fullName: `Person ${n}`, firstname: `Person${n}`,
  role: 'Head of Delivery', subject: `Delivery Manager application – ${org}`, bodyPlainText: `Dear Person${n},\n\nSynthetic letter.\n\nVijay`, application: {organisationName: org}});

const test = base.extend({app: async ({}, use) => {
  const repository = createOutreachRepository({filePath: ':memory:'});
  repository.addMany([row('rA', 1, 'Alpha'), row('rA', 2, 'Alpha'), row('rB', 3, 'Beta')]);
  const reviews = {rA: {refinementHistory: [{appliedAt: '2026-12-01T10:00:00Z'}], formData: {jobTitle: 'Delivery Manager', organisationName: 'Alpha'}},
    rB: {refinementHistory: [{appliedAt: '2026-12-01T10:00:00Z'}], formData: {jobTitle: 'Programme Manager', organisationName: 'Beta'}}};
  // A fake Gmail draft maker: nothing reaches Gmail. A drafted row reads as status 'drafted', as the real ledger does.
  const drafted = new Set(), base = repository;
  const withStatus = r => r && drafted.has(r.id) ? {...r, status: 'drafted', draftId: 'd-' + r.id, draftOperationId: 'op-' + r.id} : r;
  // Check Gmail records through these; the fake drafts have no ledger entry, so they are recorded here.
  const checkRecords = {sent: [], gone: []};
  const repo = {...base, getById: id => withStatus(base.getById(id)), list: () => base.list().map(withStatus),
    getDraftOperationById: () => ({createdAt: '2026-12-15T19:40:00.000Z'}),
    recordConfirmedSend(v) { checkRecords.sent.push(v); drafted.delete(v.queueId); },
    recordDraftDeletion(v) { checkRecords.gone.push(v); drafted.delete(v.operationId.slice(3)); }};
  const draftChecks = [];
  const gmailDraftChecker = async args => { draftChecks.push(args); return {ok: true, mailbox: 'me@example.test',
    results: args.drafts.map((d, n) => n === 0 ? {key: d.key, status: 'sent', messageId: 'g' + n, threadId: 't' + n, sentAt: Date.parse('2026-12-16T09:00:00Z')} : {key: d.key, status: 'gone'})}; };
  const drafts = {made: [], getStatus: () => ({draftCreationEnabled: true, configuredMailbox: 'me@example.test'}),
    async draftOne({queueId}) { drafts.made.push(queueId); drafted.add(queueId); return {created: true, sent: false, draftId: 'd-' + queueId}; }};
  const sender = fakeSender(repo);
  const sendQueueStore = createSendQueueStore({filePath: ':memory:'});
  const handler = createOutreachHttpHandler({repository: repo, contactStore: {}, getReview: id => reviews[id], gmailSendPort: sender, gmailDraftCreationPort: drafts,
    sendQueueStore, sendQueueEnabled: () => true, sendQueueOptions: {gapMs: 0}, gmailDraftChecker, draftCheckMailbox: 'me@example.test'});
  // The shared shell and its stylesheet (with the page kit), as the real server adds them to every page.
  const shellCss = ['app-shell.css', 'page-kit.css'].map(f => readFileSync(new URL('../../src/interfaces/http/' + f, import.meta.url), 'utf8')).join('\n');
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/app-shell.css') { res.writeHead(200, {'content-type': 'text/css'}); res.end(shellCss); return; }
    attachShell(res, url.pathname, {NMP_ENV: 'verification'});
    handler(req, res, url).then(done => { if (!done) { res.writeHead(404); res.end(); } });
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { await use({url: 'http://127.0.0.1:' + server.address().port, repository, sender, drafts, reviews, draftChecks, checkRecords}); }
  finally { server.closeAllConnections(); await new Promise(r => server.close(r)); sendQueueStore.close(); repository.close(); }
}});

async function approve(page, reviewId) {
  return page.evaluate(async reviewId => {
    const preview = await (await fetch('/api/send-queue/preview?reviewId=' + reviewId)).json();
    const r = await fetch('/api/send-queue/approve', {method: 'POST', headers: {'content-type': 'application/json'},
      body: JSON.stringify({reviewId, queueIds: preview.items.map(i => i.queueId), confirmed: true})});
    new BroadcastChannel('jobapp-send-queue').postMessage('changed'); // as the Approve panel does
    return r.json();
  }, reviewId);
}

test('Sending page: two applications queued, an email edited after approval is held, pause and resume', async ({page, app}) => {
  const ids = Object.fromEntries(app.repository.list().map(i => [i.email, i.id]));
  await page.goto(app.url + '/sending');
  await expect(page.getByRole('heading', {name: 'Sending', level: 1})).toBeVisible();
  await expect(page.locator('[data-send-queue-line]')).toHaveText(/Nothing waiting/);

  // Pause first, approve both applications, then edit one email after its approval.
  await page.getByRole('button', {name: 'Pause'}).click();
  await expect(page.locator('[data-send-queue-line]')).toHaveText(/Paused/);
  expect((await approve(page, 'rA')).added).toBe(2);
  expect((await approve(page, 'rB')).added).toBe(1);
  await expect(page.locator('[data-send-queue-line]')).toHaveText(/Paused.*3 waiting/);
  await expect(page.locator('[data-send-queue-open] [data-send-queue-group]')).toHaveCount(2);
  await expect(page.locator('[data-send-queue-today]')).toHaveText('Nothing sent today yet.');
  // On a phone the queued emails show as labelled cards; the page never scrolls sideways.
  await page.setViewportSize({width: 390, height: 844});
  await expect(page.locator('[data-send-queue-item] td[data-label="Recipient"]').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await page.setViewportSize({width: 1280, height: 900});
  const edited = app.repository.getById(ids['person2@alpha.test']);
  app.repository.updatePendingMessage({queueId: edited.id, expectedVersion: messageEditVersion(edited), bodyPlainText: edited.bodyPlainText + '\nP.S. edited', bodyHtml: '<p>Synthetic letter, edited.</p>'});
  expect(app.sender.commits).toEqual([]);

  await page.getByRole('button', {name: 'Resume'}).click();
  const heldRow = page.locator(`[data-send-queue-item][data-state="held"]`);
  await expect(heldRow).toHaveCount(1);
  await expect(heldRow).toContainText('person2@alpha.test');
  await expect(heldRow).toContainText('Held for re-approval');
  // Sent emails are folded per application under Sent today; opening a group shows its rows.
  await expect(page.locator('[data-send-queue-today] details')).toHaveCount(2);
  expect(app.sender.commits).toEqual([ids['person1@alpha.test'], ids['person3@beta.test']]);
  await expect(page.locator('[data-send-queue-today] [data-send-queue-group="rA"] summary')).toHaveText('Alpha – Delivery Manager: 1 sent');
  await expect(page.locator('[data-send-queue-open] [data-send-queue-group="rA"] h3')).toHaveText('Alpha – Delivery Manager');
  await page.locator('[data-send-queue-today] [data-send-queue-group="rB"] summary').click();
  await expect(page.locator('[data-send-queue-today] [data-send-queue-group="rB"] [data-send-queue-item][data-state="sent"]')).toContainText('person3@beta.test');

  // Approve again sends it as it is now.
  await heldRow.getByRole('button', {name: 'Approve again'}).click();
  await expect(page.locator('[data-send-queue-today] [data-send-queue-group="rA"] summary')).toHaveText('Alpha – Delivery Manager: 2 sent');
  await expect(page.locator('[data-send-queue-open]')).toHaveText('Nothing is waiting and nothing needs you.');
  await expect(page.locator('[data-send-queue-today] [data-send-queue-group="rB"]')).toHaveAttribute('open', '', {timeout: 1000});
  expect(app.sender.commits).toEqual([ids['person1@alpha.test'], ids['person3@beta.test'], ids['person2@alpha.test']]);
  await expect(page.locator('[data-send-queue-line]')).toHaveText(/Nothing waiting\. 3 sent today\./);
});

test('Sending page: Try again puts a Not sent email back to Waiting; it is sent only after Resume', async ({page, app}) => {
  const id = app.repository.list().find(i => i.email === 'person3@beta.test').id;
  app.sender.failNext.add(id);
  await page.goto(app.url + '/sending');
  expect((await approve(page, 'rB')).added).toBe(1);
  const failedRow = page.locator('[data-send-queue-item][data-state="failed"]');
  await expect(failedRow).toContainText('Not sent');
  await expect(failedRow).toContainText('Gmail could not be reached');
  await expect(page.locator('[data-send-queue-item][data-state="uncertain"]')).toHaveCount(0);
  expect(app.sender.commits).toEqual([]);

  await failedRow.getByRole('button', {name: 'Try again'}).click();
  const waitingRow = page.locator('[data-send-queue-item][data-state="waiting"]');
  await expect(waitingRow).toContainText('Waiting to try again');
  await expect(page.locator('[data-send-queue-line]')).toHaveText(/Paused/);
  expect(app.sender.commits).toEqual([], 'nothing is sent before Resume');

  await page.getByRole('button', {name: 'Resume'}).click();
  await expect(page.locator('[data-send-queue-line]')).toHaveText(/Nothing waiting\. 1 sent today\./);
  expect(app.sender.commits).toEqual([id]);
});

test('Sending page: Stop takes waiting emails off; changes from another site are refused', async ({page, app}) => {
  await page.goto(app.url + '/sending');
  await page.getByRole('button', {name: 'Pause'}).click();
  await approve(page, 'rA');
  await expect(page.locator('[data-send-queue-item][data-state="waiting"]')).toHaveCount(2);
  page.once('dialog', d => d.accept());
  await page.getByRole('button', {name: 'Stop'}).click();
  await expect(page.locator('[data-send-queue-item]')).toHaveCount(0);
  expect(app.sender.commits).toEqual([]);
  expect(app.repository.list()).toHaveLength(3);

  const refused = await page.request.post(app.url + '/api/send-queue/resume', {headers: {origin: 'https://evil.example', 'content-type': 'application/json'}, data: {}});
  expect(refused.status()).toBe(403);
});

test('Sending and drafting: queued drafts are made in the background, nothing is sent, and the application shows Drafts ready to check', async ({page, app}) => {
  const ids = Object.fromEntries(app.repository.list().map(i => [i.email, i.id]));
  await page.goto(app.url + '/sending');
  await expect(page.getByRole('heading', {name: 'Sending and drafting', level: 1})).toBeVisible();
  await expect(page.locator('[data-send-queue-ready-section]')).toBeHidden();
  const queued = await page.evaluate(async () => {
    const preview = await (await fetch('/api/send-queue/draft-preview?reviewId=rA')).json();
    const r = await fetch('/api/send-queue/queue-drafts', {method: 'POST', headers: {'content-type': 'application/json'},
      body: JSON.stringify({reviewId: 'rA', queueIds: preview.items.map(i => i.queueId), confirmed: true})});
    new BroadcastChannel('jobapp-send-queue').postMessage('changed');
    return r.json();
  });
  expect(queued.added).toBe(2);
  const ready = page.locator('[data-send-queue-ready="rA"]');
  await expect(ready).toContainText('Alpha – Delivery Manager: 2 draft(s) made.');
  await expect(ready.getByRole('link', {name: 'Approve sending'})).toHaveAttribute('href', '/applications/rA?approve=sending');
  // The drafts themselves are listed under the application, folded until you open them; a made draft has no Remove.
  await ready.getByText('Show the 2 draft(s)').click();
  await expect(ready.locator('tbody tr')).toHaveCount(2);
  await expect(ready.locator('tbody')).toContainText('person1@alpha.test');
  await expect(ready.locator('tbody')).toContainText('Draft made');
  await expect(ready.getByRole('button', {name: 'Remove'})).toHaveCount(0);
  expect(app.drafts.made.sort()).toEqual([ids['person1@alpha.test'], ids['person2@alpha.test']].sort());
  expect(app.sender.commits).toEqual([]);
  await expect(page.locator('[data-send-queue-line]')).toHaveText(/Nothing waiting\. 0 sent today\./);
  // The application is deleted later: its drafts stay listed without the link, and the old link shows a page, not JSON.
  delete app.reviews.rA;
  await page.evaluate(() => new BroadcastChannel('jobapp-send-queue').postMessage('changed'));
  await expect(page.locator('[data-send-queue-ready="rA"]')).toContainText('The saved application was deleted');
  await expect(page.locator('[data-send-queue-ready="rA"]').getByRole('link', {name: 'Approve sending'})).toHaveCount(0);

  // You sent one draft from Gmail and deleted the other: Check Gmail finds out, read-only, and nothing is sent.
  await page.locator('[data-send-queue-ready="rA"]').getByRole('button', {name: 'Check Gmail'}).click();
  await expect(page.locator('[data-send-queue-check]')).toHaveText('2 checked: 1 sent from Gmail (recorded), 0 still drafts, 1 gone from Gmail. Nothing was sent.');
  expect(app.draftChecks).toHaveLength(1);
  expect(app.draftChecks[0].drafts.map(d => d.recipient).sort()).toEqual(['person1@alpha.test', 'person2@alpha.test']);
  expect(app.checkRecords.sent.map(v => v.messageId)).toEqual(['g0']);
  const gone = page.locator('[data-send-queue-ready="rA"]');
  await expect(gone).toContainText('1 draft(s) made.');
  // The folded list stays open from earlier in this test.
  await expect(gone.locator('tbody')).toContainText('Gone from Gmail; not found in Sent.');
  await gone.getByRole('button', {name: 'Remove from list'}).click();
  await expect(page.locator('[data-send-queue-ready-section]')).toBeHidden();
  expect(app.checkRecords.gone.map(v => v.outcome)).toEqual(['already_gone']);
  expect(app.sender.commits).toEqual([]);
});
