import {test, expect} from '@playwright/test';
import {once} from 'node:events';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {createAssignmentEvidenceStore} from '../../src/infrastructure/applications/sqlite-assignment-evidence.js';

// Synthetic evidence in an in-memory library; nothing touches a real library.
let server, store, url;
const ADVERT = ['Requirements:', 'Manage relationships with third-party vendors and suppliers, ensuring adherence to contractual obligations and SLAs.', 'Strong project management skills in planning, RAID and budget control.', 'Must hold or be capable of obtaining Full UK SC clearance.'].join('\n');
test.beforeAll(async () => {
  store = createAssignmentEvidenceStore({filePath: ':memory:'});
  store.save({kind: 'assignment', id: 'a1', expectedRevision: 0, data: {title: 'Example Bank — Delivery Lead'}});
  store.save({kind: 'scenario', id: 's1', assignmentId: 'a1', expectedRevision: 0, expectedAssignmentRevision: 1,
    data: {title: 'Portfolio on budget', evidenceState: 'user-confirmed', confirmation: 'Mine', approved: true, approvedWording: 'I delivered a £2M portfolio on time and on budget through structured RAID management.'}});
  server = createLocalServer({assignmentEvidenceStore: store});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  url = 'http://127.0.0.1:' + server.address().port;
});
test.afterAll(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); store.close(); });

test('tagging themes keeps approval, and ranking shows advert themes with no evidence', async ({page}) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.goto(url + '/evidence-library');
  await expect(page.locator('#status')).toContainText('loaded');
  await page.locator('#assignments').selectOption('a1');
  await expect(page.locator('#status')).toContainText('opened');
  await page.locator('#scenarios').selectOption('s1');
  await expect(page.locator('#approve')).toBeChecked();
  await expect(page.locator('#theme-hint')).toContainText('Suggested from the wording for letters: RAID and risk, Budget and cost control');
  await page.getByRole('button', {name: 'Add suggested themes', exact: true}).click();
  await expect(page.locator('#scenario-themes')).toHaveValue('RAID and risk, Budget and cost control');
  await expect(page.locator('#approve')).toBeChecked();
  await page.getByRole('button', {name: 'Save and use in letters', exact: true}).click();
  await expect(page.locator('#status')).toContainText('saved');

  await page.getByRole('textbox', {name: 'Role and job description'}).fill(ADVERT);
  await page.getByRole('button', {name: 'Draft requirements locally', exact: true}).click();
  await page.getByRole('button', {name: 'Reload saved evidence and rank', exact: true}).click();
  const results = page.locator('#evidence-ranking-workspace');
  await expect(results).toContainText('Advert themes:');
  await expect(results).toContainText('No evidence: Supplier and contract management (essential)');
  await expect(results).toContainText('Covered: RAID and risk');
  await expect(results).toContainText('Themes: RAID and risk, Budget and cost control');
  await expect(results).toContainText('UK security clearance');
  expect(errors).toEqual([]);
});
