import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

// Synthetic queue: rows 0-2 have Gmail drafts, row 3 is new. A fake server answers every request; no Gmail call is made.
const ORIGIN = 'http://127.0.0.1:31298';
function makeItems() {
  return Array.from({ length: 4 }, (_, i) => {
    const drafted = i < 3;
    return { id: 'q' + i, applicationKey: 'app' + i, reviewId: 'r1', contactId: 'c' + i, email: `person${i}@example.test`,
      fullName: 'Person ' + i, role: 'Delivery Manager', status: drafted ? 'drafted' : 'new', draftId: drafted ? 'draft-' + i : null,
      lastOutcome: drafted ? 'draftId: draft-' + i : '', verified: true, editVersion: 'a'.repeat(64), subject: 'Synthetic application', bodyPlainText: 'Synthetic letter.',
      application: { organisationName: 'Example Ltd' }, letterGate: { allowed: true },
      sendAction: { eligible: true, mode: drafted ? 'draft' : 'new', label: drafted ? 'Send draft' : 'Send email' } };
  });
}
async function fixture(page, { outcome = () => ({ outcome: 'deleted', message: 'Gmail draft deleted. Nothing was sent.' }) } = {}) {
  let items = makeItems();
  const deletes = [];
  await page.route(ORIGIN + '/**', async route => {
    const url = new URL(route.request().url()), name = url.pathname.slice(1);
    if (url.pathname === '/outreach-queue') {
      await route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="en"><head><title>Outreach queue</title></head><body><main><h1>Outreach queue</h1></main><script type="module" src="/outreach-queue.js"></script></body></html>' });
      return;
    }
    if (name.endsWith('.js') || name.endsWith('.css')) {
      await route.fulfill({ contentType: name.endsWith('.css') ? 'text/css' : 'text/javascript',
        body: await readFile(name.startsWith('domain/') ? path.resolve('src', name) : path.resolve('src/interfaces/http', name === 'outreach-queue.js' ? 'outreach-queue-browser.js' : name), 'utf8') });
      return;
    }
    let body = { ok: true };
    if (url.pathname === '/api/outreach-queue') body = { ok: true, items, total: items.length, offset: 0, limit: 50, scopeTotal: items.length, statuses: [] };
    else if (url.pathname === '/api/outreach-queue/items') { const ids = new Set(route.request().postDataJSON().ids); body = { ok: true, items: items.filter(i => ids.has(i.id)) }; }
    else if (url.pathname === '/api/outreach-queue/draft-delete') {
      const values = route.request().postDataJSON(); deletes.push(values);
      const results = values.queueIds.map(id => { const item = items.find(i => i.id === id); return { queueId: id, email: item.email, draftId: item.draftId, ...outcome(item) }; });
      for (const r of results) if (['deleted', 'already_gone'].includes(r.outcome)) items = items.map(i => i.id === r.queueId ? { ...i, status: 'new', draftId: null, lastOutcome: r.message, sendAction: { eligible: true, mode: 'new', label: 'Send email' } } : i);
      const count = kind => results.filter(r => r.outcome === kind).length;
      body = { ok: true, sent: false, deleted: count('deleted'), alreadyGone: count('already_gone'), failed: count('failed'), skipped: count('skipped'), results };
    }
    else if (url.pathname === '/api/outreach-queue/gmail-draft-status') body = { ok: true, draftCreationEnabled: true, configurationReady: true, configuredMailbox: 'sender@example.test', blockedReasons: [], environment: [], checks: [] };
    else if (url.pathname === '/api/outreach-queue/gmail-status') body = { ok: true, mailboxCheckEnabled: false, configurationReady: false };
    else if (url.pathname === '/api/outreach-queue/send-status') body = { ok: true, sendingEnabled: true, configuredMailbox: 'sender@example.test', reason: 'Synthetic fixture.', oneClickSendingEnabled: false };
    else if (url.pathname === '/api/outreach-queue/send-run') body = { ok: true, run: null };
    else if (url.pathname === '/api/outreach-queue/send-history') body = { ok: true, items: [], total: 0, page: 1, pages: 1 };
    else if (url.pathname === '/api/outreach-scheduling/status') body = { ok: true, enabled: false };
    else if (url.pathname === '/api/outreach-scheduling/list') body = { ok: true, jobs: [] };
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });
  const dialogs = []; page.on('dialog', dialog => { dialogs.push(dialog.message()); dialog.dismiss(); });
  await page.goto(ORIGIN + '/outreach-queue');
  await expect(page.locator('.outreach-queue-body tr')).toHaveCount(4);
  return { deletes, dialogs };
}
const status = page => page.locator('.outreach-queue-status');
const confirmPanel = page => page.locator('[data-draft-delete-confirm]');

test('each drafted row has a Delete draft button beside Draft and Send; a new row has none', async ({ page }) => {
  await fixture(page);
  await expect(page.getByRole('button', { name: 'Delete draft for Person 0' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Delete draft for Person 2' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Delete draft for Person 3' })).toHaveCount(0);
  await expect(page.locator('.outreach-queue-body tr').first().locator('td').last().locator('button')).toHaveText(['Draft', 'Send draft', 'Delete draft']);
});

test('per row: an inline confirmation, then the draft is deleted and the row is back to new', async ({ page }) => {
  const f = await fixture(page);
  await page.getByRole('button', { name: 'Delete draft for Person 1' }).click();
  await expect(confirmPanel(page)).toContainText('Delete 1 Gmail draft? It will be removed from Gmail Drafts');
  await expect(confirmPanel(page)).toContainText('Nothing will be sent.');
  expect(f.deletes).toHaveLength(0);
  await confirmPanel(page).getByRole('button', { name: 'Delete draft' }).click();
  await expect(status(page)).toHaveText('1 draft deleted. Nothing was sent.');
  expect(f.deletes).toEqual([{ queueIds: ['q1'], confirmed: true }]);
  await expect(page.getByRole('button', { name: 'Delete draft for Person 1' })).toHaveCount(0);
  await expect(page.locator('.outreach-queue-body tr').nth(1)).toContainText('new');
  await expect(page.getByRole('button', { name: 'Draft for Person 1', exact: true })).toBeEnabled();
  expect(f.dialogs).toEqual([]);
});

test('cancelling the confirmation deletes nothing', async ({ page }) => {
  const f = await fixture(page);
  await page.getByRole('button', { name: 'Delete draft for Person 0' }).click();
  await confirmPanel(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(confirmPanel(page)).toHaveCount(0);
  await expect(status(page)).toHaveText('Delete drafts cancelled. Nothing was changed.');
  expect(f.deletes).toHaveLength(0);
});

test('bulk: Delete drafts (N) counts ticked rows with drafts and deletes them after one confirmation', async ({ page }) => {
  const f = await fixture(page);
  const bulk = page.locator('[data-queue-action="delete-drafts"]');
  await expect(bulk).toHaveText('Delete drafts (0)'); await expect(bulk).toBeDisabled();
  for (const n of [0, 2, 3]) await page.getByRole('checkbox', { name: 'Select queued recipient Person ' + n }).check();
  await expect(bulk).toHaveText('Delete drafts (2)'); await expect(bulk).toBeEnabled();
  await bulk.click();
  await expect(confirmPanel(page)).toContainText('Delete 2 Gmail drafts? They will be removed from Gmail Drafts');
  await confirmPanel(page).getByRole('button', { name: 'Delete 2 drafts' }).click();
  await expect(status(page)).toHaveText('2 drafts deleted. Nothing was sent.');
  expect(f.deletes).toEqual([{ queueIds: ['q0', 'q2'], confirmed: true }]);
  await expect(page.locator('.outreach-bulk-results')).toContainText('Batch results (2)');
  await expect(bulk).toHaveText('Delete drafts (0)');
  expect(f.dialogs).toEqual([]);
});

test('a failure shows its real reason and that nothing was sent; a 404 is shown as already gone', async ({ page }) => {
  const f = await fixture(page, { outcome: item => item.id === 'q0' ? { outcome: 'already_gone', message: 'The Gmail draft was already gone; recorded as deleted. Nothing was sent.' }
    : { outcome: 'failed', message: 'The Gmail draft could not be deleted: invalid_grant. Nothing was sent; no automatic retry.' } });
  for (const n of [0, 1]) await page.getByRole('checkbox', { name: 'Select queued recipient Person ' + n }).check();
  await page.locator('[data-queue-action="delete-drafts"]').click();
  await confirmPanel(page).getByRole('button', { name: 'Delete 2 drafts' }).click();
  await expect(status(page)).toContainText('0 drafts deleted · 1 already gone in Gmail (recorded as deleted) · 1 failed. Nothing was sent.');
  await expect(status(page)).toContainText('person1@example.test: The Gmail draft could not be deleted: invalid_grant. Nothing was sent; no automatic retry.');
  expect(f.deletes).toHaveLength(1);
  await expect(page.getByRole('button', { name: 'Delete draft for Person 1' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Delete draft for Person 0' })).toHaveCount(0);
});
