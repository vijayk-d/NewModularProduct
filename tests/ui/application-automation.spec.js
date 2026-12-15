import {test as base, expect} from '@playwright/test';
import {once} from 'node:events';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {reviewFixture} from '../fixtures/cv-tailoring-fixtures.js';

// Synthetic application only; no provider, LinkedIn or Gmail calls. The run is seeded at a step to test that part.
const test = base.extend({app: async ({}, use) => {
  const server = createLocalServer({applicationReviewStore: reviewFixture(),
    recruiterContactStore: {async listAll() { return []; }, async listByReview() { return []; }}, outreachRepository: {list: () => [], listDraftOperations: () => [], listSendAttempts: () => [], listSentEmails: () => []}});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { await use({url: 'http://127.0.0.1:' + server.address().port}); }
  finally { server.closeAllConnections(); await new Promise(r => server.close(r)); }
}});
const seed = (page, run) => page.addInitScript(r => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('jobapp.automation.run', JSON.stringify({...r, startedAt: Date.now(), updatedAt: Date.now()})); } }, run);
const run = (step, extra = {}) => ({version: 1, status: 'running', step, done: [], warnings: [], jobImportId: 'j1', jobTitle: 'Delivery Manager', maxUsd: 0.1, spentUsd: 0, reviewId: 'r1', message: '', ...extra});

test('Automate sits beside Generate application with its spend limit inline, and will not start without an imported advert', async ({page, app}) => {
  page.on('dialog', d => { throw new Error('No browser dialog expected: ' + d.message()); });
  await page.goto(app.url + '/');
  const box = page.locator('[data-automation-approval]');
  const limit = box.getByLabel('Spend limit (USD):');
  await expect(limit).toBeVisible();
  await expect(limit).toHaveValue('0.10');
  await expect(limit).toHaveAttribute('title', /Nothing is sent/);
  await box.getByRole('button', {name: 'Automate', exact: true}).click();
  await expect(page.locator('[data-automation-start-status]')).toHaveText('Choose an imported advert first, and wait until its details are applied to the form.');
  await expect(page.locator('#automation-panel')).toHaveCount(0);
});

test('a run carries on with Keywords and Save, then stops at the queue when no contact has an email', async ({page, app}) => {
  page.on('dialog', d => { throw new Error('No browser dialog expected: ' + d.message()); });
  await seed(page, run('keywords', {done: ['prepare', 'generate', 'repeat', 'contacts', 'scenarios', 'polish', 'apply']}));
  await page.goto(app.url + '/applications/r1');
  const panel = page.locator('#automation-panel');
  await expect(panel).toContainText('Automation stopped', {timeout: 30000});
  await expect(panel.locator('[data-automation-message]')).toHaveText(/No contact with an email address to queue/);
  await expect(panel.locator('[data-automation-step="keywords"]')).toHaveAttribute('data-state', 'done');
  await expect(panel.locator('[data-automation-step="save"]')).toHaveAttribute('data-state', 'done');
  await expect(panel.locator('[data-automation-step="queue"]')).toHaveAttribute('data-state', 'stopped');
  await expect(panel.locator('[data-automation-warnings]')).toContainText('Keywords list');
  await panel.getByRole('button', {name: 'End automation'}).click();
  await expect(panel).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('jobapp.automation.run'))).toBeNull();
});

test('when no LinkedIn contacts arrived, the queue stop says to look at each LinkedIn tab', async ({page, app}) => {
  await seed(page, run('queue', {warnings: ['No organisation contacts arrived from the LinkedIn tabs within 2 minutes.'], done: ['prepare', 'generate', 'repeat', 'contacts', 'scenarios', 'polish', 'apply', 'keywords', 'save']}));
  await page.goto(app.url + '/applications/r1');
  await expect(page.locator('#automation-panel [data-automation-message]')).toHaveText(/No contact with an email address to queue yet. If the LinkedIn tabs are still open, look at each one/, {timeout: 30000});
});

test('a paid step above the approved amount stops before anything is spent', async ({page, app}) => {
  page.on('dialog', d => { throw new Error('No browser dialog expected: ' + d.message()); });
  const posts = [];
  page.on('request', r => { if (r.method() === 'POST' && new URL(r.url()).pathname === '/cover-letter-refinement') posts.push(r.url()); });
  await seed(page, run('polish', {maxUsd: 0, done: ['prepare', 'generate', 'repeat', 'contacts', 'scenarios']}));
  await page.goto(app.url + '/applications/r1');
  const panel = page.locator('#automation-panel');
  await expect(panel).toContainText('Automation stopped', {timeout: 30000});
  await expect(panel.locator('[data-automation-message]')).toHaveText(/above what is left of your approved \$0\.00, so nothing was spent/);
  await expect(panel.getByRole('button', {name: 'Continue automation'})).toBeVisible();
  expect(posts).toEqual([]);
});

test('Polish waits for the page cost check, and moves on only once the page has really started polishing', async ({page, app}) => {
  test.setTimeout(60000);
  page.on('dialog', d => { throw new Error('No browser dialog expected: ' + d.message()); });
  const posts = [];
  // A slow cost check: the page's own check on load is still running when the step begins.
  await page.route('**/cover-letter-refinement/estimate', async route => { await new Promise(r => setTimeout(r, 2500)); await route.continue(); });
  await page.route('**/cover-letter-refinement', route => { if (route.request().method() !== 'POST') return route.continue(); posts.push(1); return route.fulfill({contentType: 'text/html', body: '<!doctype html><title>Polished</title><p>Polished (test)</p>'}); });
  await seed(page, run('polish', {maxUsd: 5, done: ['prepare', 'generate', 'repeat', 'contacts', 'scenarios']}));
  await page.goto(app.url + '/applications/r1');
  await expect(page.locator('body')).toContainText('Polished (test)', {timeout: 40000});
  expect(posts).toHaveLength(1);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('jobapp.automation.run')));
  expect(saved.step).toBe('apply');
  expect(saved.done).toContain('polish');
});

test('Queue refreshes contacts, links the ticked new contacts and adds them to the queue', async ({page, app}) => {
  test.setTimeout(60000);
  page.on('dialog', d => { throw new Error('No browser dialog expected: ' + d.message()); });
  const contact = {id: 'c1', fullName: 'Sam Recruiter', firstName: 'Sam', lastName: 'Recruiter', role: 'Talent Acquisition Partner', selectedEmail: 'sam@example.test', emailCandidates: ['sam@example.test'], verified: true};
  await page.route('**/api/recruiter-contacts/linking**', route => route.fulfill({json: {ok: true, linked: [], unlinked: [contact]}}));
  const linkPosts = [];
  await page.route('**/api/outreach-queue/link-and-add', route => { linkPosts.push(route.request().postDataJSON()); return route.fulfill({json: {ok: true, added: 1, items: []}}); });
  await seed(page, run('queue', {done: ['prepare', 'generate', 'repeat', 'contacts', 'scenarios', 'polish', 'apply', 'keywords', 'save']}));
  await page.goto(app.url + '/applications/r1');
  await expect.poll(() => linkPosts.length, {timeout: 40000}).toBe(1);
  expect(linkPosts[0].rows.map(r => r.email)).toEqual(['sam@example.test']);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('jobapp.automation.run')).log.map(e => e.text).join(' | ')), {timeout: 20000}).toContain('Link and add selected to queue');
});

test('a possible repeat stops the run until you choose to continue', async ({page, app}) => {
  await page.goto(app.url + '/applications/r1');
  await page.evaluate(() => fetch('/api/reviews/r1/repeats').then(r => r.json()));
  await seed(page, run('repeat', {done: ['prepare', 'generate']}));
  await page.route('**/api/reviews/r1/repeats', route => route.fulfill({json: {ok: true, repeats: [{id: 'r0', jobTitle: 'Delivery Manager', organisationName: 'Example', reasons: ['same organisation', 'same job title']}]}}));
  await page.route('**/api/recruiter-contacts/linking**', route => route.fulfill({json: {ok: true, linked: [], unlinked: []}}));
  await page.reload();
  const panel = page.locator('#automation-panel');
  await expect(panel.locator('[data-automation-message]')).toHaveText(/Your decision is needed: this looks like a role you saved before/, {timeout: 15000});
  await expect(panel.locator('[data-automation-step="repeat"]')).toHaveAttribute('data-state', 'stopped');
});

test('a role title choice stops the run, opens and highlights the choice, and asks for your decision', async ({page, app}) => {
  page.on('dialog', d => { throw new Error('No browser dialog expected: ' + d.message()); });
  await page.route('**/applications/r1', async route => {
    const response = await route.fetch(), html = await response.text();
    await route.fulfill({response, body: html.replace('</body>', '<details class="application-role-title-review"><summary>Application role title — confirmation required</summary><form method="post" action="/review-role-title"><button type="submit" data-role-title-confirm disabled>Confirm application role</button></form></details></body>')});
  });
  await page.route('**/api/reviews/r1/repeats', route => route.fulfill({json: {ok: true, repeats: []}}));
  await seed(page, run('repeat', {done: ['prepare', 'generate']}));
  await page.goto(app.url + '/applications/r1');
  const panel = page.locator('#automation-panel');
  await expect(panel.locator('[data-automation-message]')).toHaveText(/^Your decision is needed: the saved job title and the advert title differ\. .*Then click Continue automation\.$/, {timeout: 15000});
  await expect(panel.locator('[data-automation-step="repeat"]')).toHaveAttribute('data-state', 'stopped');
  await expect(panel.getByRole('button', {name: 'Continue automation'})).toBeVisible();
  await expect(page.locator('details.application-role-title-review').last()).toHaveAttribute('open', '');
});

test('after contacts the run carries on in place, even when the letter has unsaved changes, with no Leave site question', async ({page, app}) => {
  test.setTimeout(90000);
  const dialogs = [];
  page.on('dialog', d => { dialogs.push(d.type()); d.dismiss(); });
  let calls = 0; // the bridge imports one contact after the first check, then the count holds
  await page.route('**/api/recruiter-contacts/linking**', route => route.fulfill({json: {ok: true, linked: calls++ ? [{id: 1}] : [], unlinked: []}}));
  // What the bridge sent matches what the application shows (one receipt per opened tab), so the contact check passes.
  await page.route('**/api/recruiter-contacts/import-check**', route => route.fulfill({json: {ok: true, expectedDomain: 'example.test', shown: 1, receipts: ['a', 'b', 'c', 'd'].map((t, i) => ({sourceUrl: t, emailDomain: 'example.test', sent: i ? 0 : 1, total: i ? 0 : 1}))}}));
  await seed(page, run('contacts', {maxUsd: 0, acknowledged: 'contacts', done: ['prepare', 'generate', 'repeat']}));
  await page.goto(app.url + '/applications/r1');
  // Another page feature touching the letter makes it count as unsaved, as it did in the live run.
  await page.locator('#cover-letter-draft').evaluate(e => e.append(' '));
  const panel = page.locator('#automation-panel');
  await expect(panel.locator('[data-automation-step="scenarios"]')).toHaveAttribute('data-state', 'done', {timeout: 60000});
  await expect(panel.locator('[data-automation-message]')).toHaveText(/above what is left of your approved \$0\.00/, {timeout: 30000});
  await expect(panel).toContainText('last update');
  expect(dialogs).toEqual([]);
});

test('the contact check stops the run when the bridge filed contacts under another email domain, and says how to fix it', async ({page, app}) => {
  test.setTimeout(90000);
  let calls = 0;
  await page.route('**/api/recruiter-contacts/linking**', route => route.fulfill({json: {ok: true, linked: calls++ ? [{id: 1}] : [], unlinked: []}}));
  await page.route('**/api/recruiter-contacts/import-check**', route => route.fulfill({json: {ok: true, expectedDomain: 'example.test', shown: 1, receipts: ['a', 'b', 'c', 'd'].map(t => ({sourceUrl: t, emailDomain: 'old-employer.test', sent: 6, total: 6}))}}));
  await seed(page, run('contacts', {maxUsd: 0, acknowledged: 'contacts', done: ['prepare', 'generate', 'repeat']}));
  await page.goto(app.url + '/applications/r1');
  const panel = page.locator('#automation-panel');
  await expect(panel.locator('[data-automation-message]')).toHaveText(/contacts look incomplete\. 24 contact\(s\) were imported under the email domain old-employer\.test, not this application's example\.test/, {timeout: 60000});
  await expect(panel.locator('[data-automation-step="contacts"]')).toHaveAttribute('data-state', 'stopped');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('jobapp.automation.run')).contactGapAsked)).toBe(true);
});

test('when no contacts arrive because the bridge filed them under another email domain, the run stops and says so', async ({page, app}) => {
  test.setTimeout(90000);
  await page.route('**/api/recruiter-contacts/linking**', route => route.fulfill({json: {ok: true, linked: [], unlinked: []}}));
  await page.route('**/api/recruiter-contacts/import-check**', route => route.fulfill({json: {ok: true, expectedDomain: 'example.test', shown: 0, receipts: [{sourceUrl: 'a', emailDomain: 'old-employer.test', sent: 5, total: 5}]}}));
  await seed(page, run('contacts', {maxUsd: 0, acknowledged: 'contacts', startedAt: Date.now(), done: ['prepare', 'generate', 'repeat']}));
  await page.addInitScript(() => { const real = Date.now; let shift = 0; Date.now = () => real() + shift; setTimeout(() => { shift = 3 * 60 * 1000; }, 1500); });
  await page.goto(app.url + '/applications/r1');
  const panel = page.locator('#automation-panel');
  await expect(panel.locator('[data-automation-message]')).toHaveText(/contacts look incomplete\..* 5 contact\(s\) were imported under the email domain old-employer\.test/, {timeout: 60000});
  await expect(panel.locator('[data-automation-step="contacts"]')).toHaveAttribute('data-state', 'stopped');
});

test('Continue automation restarts a stopped step straight away', async ({page, app}) => {
  page.on('dialog', d => { throw new Error('No browser dialog expected: ' + d.message()); });
  await seed(page, run('keywords', {status: 'stopped', message: 'Stopped by you.', done: ['prepare', 'generate', 'repeat', 'contacts', 'scenarios', 'polish', 'apply']}));
  await page.goto(app.url + '/applications/r1');
  const panel = page.locator('#automation-panel');
  await expect(panel).toContainText('Automation stopped');
  await panel.getByRole('button', {name: 'Continue automation'}).click();
  await expect(panel.locator('[data-automation-step="keywords"]')).toHaveAttribute('data-state', 'done', {timeout: 30000});
  await expect(panel.locator('[data-automation-message]')).toHaveText(/No contact with an email address to queue/, {timeout: 30000});
});

test('the run keeps a diagnostics log: failed requests and stops are recorded and can be copied', async ({page, app}) => {
  await page.addInitScript(() => { window.__copied = ''; Object.defineProperty(navigator, 'clipboard', {value: {writeText: async t => { window.__copied = t; }}}); });
  await page.route('**/api/reviews/r1/repeats', route => route.fulfill({status: 500, json: {ok: false, error: 'Repeat check failed; nothing was changed.'}}));
  await seed(page, run('repeat', {done: ['prepare', 'generate']}));
  await page.goto(app.url + '/applications/r1');
  const panel = page.locator('#automation-panel');
  await expect(panel).toContainText('Automation stopped', {timeout: 15000});
  await panel.locator('[data-automation-log] summary').click();
  await expect(panel.locator('[data-automation-log]')).toContainText('GET /api/reviews/r1/repeats → 500 Repeat check failed');
  await panel.getByRole('button', {name: 'Copy diagnostics'}).click();
  await expect(panel.getByRole('button', {name: 'Diagnostics copied'})).toBeVisible();
  const report = await page.evaluate(() => window.__copied);
  expect(report).toContain('JobApp automation diagnostics');
  expect(report).toContain('[repeat] start: Check for a repeat application');
  expect(report).toContain('[repeat] stop: Repeat check failed');
});

test('choosing the CV works when the form already shows it: the evidence is loaded and the run moves on', async ({page, app}) => {
  test.setTimeout(60000);
  const roles = [{roleCode: 'PM', roleName: 'Project Manager', hasDocument: true}, {roleCode: 'SM', roleName: 'Scrum Master', hasDocument: true}];
  await page.route('**/api/preparation/options', route => route.fulfill({json: {ok: true, roles}}));
  await page.route('**/api/preparation/achievements', async route => {
    const {roleCode} = route.request().postDataJSON();
    route.fulfill({json: {ok: true, catalogue: {roleCode, sourceHash: 'hash-' + roleCode, omittedCount: 0, candidates: [
      {id: roleCode + '-1', text: 'Led agile delivery for five squads.', relevance: roleCode === 'SM' ? 6 : 2, signals: {method: true, measurement: false, timeframe: false}, attribution: 'Synthetic CV', context: 'Synthetic'}]}}});
  });
  await seed(page, run('prepare', {status: 'stopped', message: 'Seeded.', reviewId: '', autoCv: true}));
  await page.goto(app.url + '/');
  await page.locator('[name="jobDescriptionText"]').fill('Scrum master for agile delivery squads.');
  // The form remembers the last CV: it already shows SM, but its statements are not loaded.
  await expect(page.locator('#achievement-cv option[value="SM"]')).toHaveCount(1);
  await page.locator('#achievement-cv').evaluate(s => { s.value = 'SM'; });
  const panel = page.locator('#automation-panel');
  await panel.getByRole('button', {name: 'Continue automation'}).click();
  await expect(panel.locator('[data-automation-step="prepare"]')).toHaveAttribute('data-state', 'done', {timeout: 30000});
  await expect(page.locator('[name="achievementCvRoleCode"]')).toHaveValue('SM');
  await expect(page.locator('#preferred-role-list input[value="SM"]')).toBeChecked();
  await expect(page.locator('#preferred-role-list input[value="PM"]')).not.toBeChecked();
  const log = await page.evaluate(() => JSON.parse(localStorage.getItem('jobapp.automation.run')).log.map(e => e.text).join('\n'));
  expect(log).toContain('Evidence CV already chosen; loading its statements');
  expect(log).toContain('Chosen: evidence CV SM; role codes SM');
});

test('the evidence CV is the highest ATS-scored CV, even when another CV has stronger statements', async ({page, app}) => {
  test.setTimeout(60000);
  const roles = [{roleCode: 'PM', roleName: 'Project Manager', hasDocument: true}, {roleCode: 'SM', roleName: 'Scrum Master', hasDocument: true}];
  await page.route('**/api/preparation/options', route => route.fulfill({json: {ok: true, roles}}));
  await page.route('**/api/preparation/cv-ranking', route => route.fulfill({json: {ok: true, ranked: [{roleCode: 'PM', roleName: 'Project Manager', score: 84, hasDocument: true}, {roleCode: 'SM', roleName: 'Scrum Master', score: 52, hasDocument: true}]}}));
  await page.route('**/api/preparation/achievements', async route => {
    const {roleCode} = route.request().postDataJSON();
    route.fulfill({json: {ok: true, catalogue: {roleCode, sourceHash: 'hash-' + roleCode, omittedCount: 0, candidates: [
      {id: roleCode + '-1', text: 'Led agile delivery for five squads.', relevance: roleCode === 'SM' ? 6 : 2, signals: {method: true, measurement: false, timeframe: false}, attribution: 'Synthetic CV', context: 'Synthetic'}]}}});
  });
  await seed(page, run('prepare', {status: 'stopped', message: 'Seeded.', reviewId: '', autoCv: true}));
  await page.goto(app.url + '/');
  await page.locator('[name="jobDescriptionText"]').fill('Project manager for agile delivery squads.');
  const panel = page.locator('#automation-panel');
  await panel.getByRole('button', {name: 'Continue automation'}).click();
  await expect(panel.locator('[data-automation-step="prepare"]')).toHaveAttribute('data-state', 'done', {timeout: 30000});
  await expect(page.locator('[name="achievementCvRoleCode"]')).toHaveValue('PM');
  await expect(page.locator('#preferred-role-list input[value="PM"]')).toBeChecked();
  const log = await page.evaluate(() => JSON.parse(localStorage.getItem('jobapp.automation.run')).log.map(e => e.text).join('\n'));
  expect(log).toContain('ATS ranking: PM=84, SM=52');
  expect(log).toContain('Chosen: evidence CV PM; role codes PM');
  expect(log).toContain('chosen by highest ATS score (84)');
});

test('by default the run uses the CV and role codes you chose on the form and does not rank CVs', async ({page, app}) => {
  test.setTimeout(60000);
  const roles = [{roleCode: 'PM', roleName: 'Project Manager', hasDocument: true}, {roleCode: 'SM', roleName: 'Scrum Master', hasDocument: true}];
  await page.route('**/api/preparation/options', route => route.fulfill({json: {ok: true, roles}}));
  await page.route('**/api/preparation/cv-ranking', route => route.fulfill({json: {ok: true, ranked: [{roleCode: 'SM', roleName: 'Scrum Master', score: 90, hasDocument: true}]}}));
  await page.route('**/api/preparation/achievements', async route => {
    const {roleCode} = route.request().postDataJSON();
    route.fulfill({json: {ok: true, catalogue: {roleCode, sourceHash: 'hash-' + roleCode, omittedCount: 0, candidates: [
      {id: roleCode + '-1', text: 'Led agile delivery for five squads.', relevance: roleCode === 'SM' ? 6 : 2, signals: {method: true, measurement: false, timeframe: false}, attribution: 'Synthetic CV', context: 'Synthetic'}]}}});
  });
  await page.goto(app.url + '/');
  const autoCv = page.locator('[data-automation-approval]').getByLabel('Choose CVs automatically');
  await expect(autoCv).toBeVisible();
  await expect(autoCv).not.toBeChecked();
  await seed(page, run('prepare', {status: 'stopped', message: 'Seeded.', reviewId: ''}));
  await page.goto(app.url + '/');
  await page.locator('[name="jobDescriptionText"]').fill('Scrum master for agile delivery squads.');
  await expect(page.locator('#achievement-cv option[value="PM"]')).toHaveCount(1);
  await page.locator('#achievement-cv').selectOption('PM');
  await page.locator('#preferred-role-list input[value="PM"]').check();
  const panel = page.locator('#automation-panel');
  await panel.getByRole('button', {name: 'Continue automation'}).click();
  await expect(panel.locator('[data-automation-step="prepare"]')).toHaveAttribute('data-state', 'done', {timeout: 30000});
  await expect(page.locator('[name="achievementCvRoleCode"]')).toHaveValue('PM');
  await expect(page.locator('#preferred-role-list input[value="PM"]')).toBeChecked();
  await expect(page.locator('#preferred-role-list input[value="SM"]')).not.toBeChecked();
  const log = await page.evaluate(() => JSON.parse(localStorage.getItem('jobapp.automation.run')).log.map(e => e.text).join('\n'));
  expect(log).toContain('Your choice: evidence CV PM; role codes PM');
  expect(log).not.toContain('Chosen: evidence CV');
});

test('by default the run asks you to choose the CV when none is chosen on the form', async ({page, app}) => {
  const roles = [{roleCode: 'PM', roleName: 'Project Manager', hasDocument: true}];
  await page.route('**/api/preparation/options', route => route.fulfill({json: {ok: true, roles}}));
  await seed(page, run('prepare', {status: 'stopped', message: 'Seeded.', reviewId: ''}));
  await page.goto(app.url + '/');
  await page.locator('#achievement-cv').evaluate(s => { s.value = ''; });
  const panel = page.locator('#automation-panel');
  await panel.getByRole('button', {name: 'Continue automation'}).click();
  await expect(panel.locator('[data-automation-message]')).toHaveText(/Your decision is needed: choose the CV for evidence and attachment/, {timeout: 30000});
  await expect(panel.locator('[data-automation-step="prepare"]')).toHaveAttribute('data-state', 'stopped');
});

test('completed steps chime, a stop needing you sounds, and "Chime and voice" also speaks', async ({page, app}) => {
  // Records tones and speech instead of playing them.
  await page.addInitScript(() => {
    window.__tones = []; window.__spoken = [];
    window.AudioContext = class { constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; }
      createOscillator() { return {frequency: {}, connect() {}, start: () => window.__tones.push(this.currentTime), stop() {}}; }
      createGain() { return {gain: {setValueAtTime() {}, exponentialRampToValueAtTime() {}}, connect() {}}; } };
    window.speechSynthesis.speak = u => window.__spoken.push(u.text);
    localStorage.setItem('jobapp.automation.sound', 'voice');
  });
  await seed(page, run('keywords', {done: ['prepare', 'generate', 'repeat', 'contacts', 'scenarios', 'polish', 'apply']}));
  await page.goto(app.url + '/applications/r1');
  const panel = page.locator('#automation-panel');
  await expect(panel).toContainText('Automation stopped', {timeout: 30000});
  const spoken = await page.evaluate(() => window.__spoken);
  expect(spoken).toEqual(expect.arrayContaining(['Keywords checked.', 'Letter saved.', 'Automation stopped. It needs you.']));
  expect(await page.evaluate(() => window.__tones.length)).toBeGreaterThanOrEqual(3);
  const sound = panel.getByRole('combobox', {name: 'Sound when a step completes'});
  await expect(sound).toHaveValue('voice');
  await sound.selectOption('off');
  expect(await page.evaluate(() => localStorage.getItem('jobapp.automation.sound'))).toBe('off');
});

test('after you send the drafts of a finished run, it announces the result and the automation ends', async ({page, app}) => {
  await page.addInitScript(() => {
    window.__spoken = [];
    window.AudioContext = class { constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; }
      createOscillator() { return {frequency: {}, connect() {}, start() {}, stop() {}}; }
      createGain() { return {gain: {setValueAtTime() {}, exponentialRampToValueAtTime() {}}, connect() {}}; } };
    window.speechSynthesis.speak = u => window.__spoken.push(u.text);
  });
  await seed(page, run('review', {status: 'finished', done: ['prepare', 'generate', 'repeat', 'contacts', 'scenarios', 'polish', 'apply', 'keywords', 'save', 'queue', 'draft']}));
  await page.goto(app.url + '/applications/r1');
  const panel = page.locator('#automation-panel');
  await expect(panel).toContainText('Automation complete: every email is a Gmail draft');
  // The outreach queue raises this event when its Send batch ends; no email is sent in this test.
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('nmp-emails-sent', {detail: {sent: 2, uncertain: 0, notSent: 0}})));
  await expect(panel).toHaveCount(0);
  expect(await page.evaluate(() => window.__spoken)).toEqual(['Sending finished. 2 emails sent. Automation complete.']);
  expect(await page.evaluate(() => localStorage.getItem('jobapp.automation.run'))).toBeNull();
});

test('Pause during a step lets that step finish, then the run waits until you Continue automation', async ({page, app}) => {
  test.setTimeout(60000);
  page.on('dialog', d => { throw new Error('No browser dialog expected: ' + d.message()); });
  // The Keywords check is held for a moment so Pause lands while the step is working.
  await page.route('**/api/reviews/*/keywords', async route => { await new Promise(r => setTimeout(r, 2500)); await route.continue(); });
  await seed(page, run('keywords', {done: ['prepare', 'generate', 'repeat', 'contacts', 'scenarios', 'polish', 'apply']}));
  await page.goto(app.url + '/applications/r1');
  const panel = page.locator('#automation-panel');
  await panel.getByRole('button', {name: 'Pause'}).click();
  await expect(panel.locator('strong').first()).toHaveText(/Pausing: finishing Keywords|Automation paused/);
  await expect(panel.locator('strong').first()).toHaveText('Automation paused', {timeout: 30000});
  await expect(panel.locator('[data-automation-message]')).toHaveText(/^Paused by you after .*Keywords.*Make your changes, then Continue automation\.$/);
  await expect(panel.locator('[data-automation-step="keywords"]')).toHaveAttribute('data-state', 'done');
  await expect(panel.locator('[data-automation-step="save"]')).toHaveAttribute('data-state', 'stopped');
  await page.waitForTimeout(1500);
  await expect(panel.locator('[data-automation-step="save"]')).toHaveAttribute('data-state', 'stopped');
  await panel.getByRole('button', {name: 'Continue automation'}).click();
  await expect(panel.locator('[data-automation-message]')).toHaveText(/No contact with an email address to queue/, {timeout: 30000});
});

test('the panel minimises to one line, fades when see-through, moves by dragging, and remembers all three', async ({page, app}) => {
  await seed(page, run('keywords', {status: 'stopped', pausedByYou: true, message: 'Paused by you.', done: ['prepare', 'generate', 'repeat', 'contacts', 'scenarios', 'polish', 'apply']}));
  await page.goto(app.url + '/applications/r1');
  const panel = page.locator('#automation-panel');
  await expect(panel.locator('[data-automation-step]')).toHaveCount(12);

  await panel.getByRole('button', {name: 'Minimise the automation panel'}).click();
  await expect(panel.locator('[data-automation-step]')).toHaveCount(0);
  await expect(panel.locator('[data-automation-summary]')).toHaveText('Step 8 of 12: Keywords check');
  const small = await panel.boundingBox();
  expect(small.height).toBeLessThan(80);

  await panel.getByRole('button', {name: /See-through/}).click();
  await page.mouse.move(5, 5);
  await expect(panel).toHaveCSS('opacity', '0.35');
  await panel.hover();
  await expect(panel).toHaveCSS('opacity', '1');

  const bar = panel.locator('[data-automation-bar]');
  const box = await bar.boundingBox(), before = await panel.boundingBox(), target = 120 - (box.x + 10 - before.x);
  await page.mouse.move(box.x + 10, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(120, 140, {steps: 5});
  await page.mouse.up();
  const moved = await panel.boundingBox();
  expect(Math.abs(moved.x - target)).toBeLessThan(4);

  await page.reload();
  await expect(panel.locator('[data-automation-summary]')).toBeVisible();
  expect(Math.abs((await panel.boundingBox()).x - target)).toBeLessThan(4);
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem('jobapp.automation.panel')))).toMatchObject({minimised: true, seeThrough: true});

  await panel.getByRole('button', {name: 'Expand the automation panel'}).click();
  await expect(panel.locator('[data-automation-step]')).toHaveCount(12);
  await panel.locator('[data-automation-bar] strong').dblclick();
  const docked = await panel.boundingBox(), size = page.viewportSize();
  expect(Math.abs(docked.x + docked.width - (size.width - 16))).toBeLessThan(4);
});

// The fixture advert is short, so the advisor suggests the default; the page is rewritten to suggest Warm.
const suggestWarm = page => page.route('**/applications/r1', async route => {
  const res = await route.fetch(), body = (await res.text()).replace('data-tone-advice-primary="professional"', 'data-tone-advice-primary="warm"');
  await route.fulfill({response: res, body});
});
const polishPosts = page => { const posts = []; page.route('**/cover-letter-refinement', route => { if (route.request().method() !== 'POST') return route.continue(); posts.push(new URLSearchParams(route.request().postData() || '')); return route.fulfill({contentType: 'text/html', body: '<!doctype html><title>Polished</title><p>Polished (test)</p>'}); }); return posts; };

test('Polish sets the suggested Letter tone and marks it as chosen by automation', async ({page, app}) => {
  test.setTimeout(60000);
  page.on('dialog', d => { throw new Error('No browser dialog expected: ' + d.message()); });
  await suggestWarm(page);
  const posts = polishPosts(page);
  await seed(page, run('polish', {maxUsd: 5, done: ['prepare', 'generate', 'repeat', 'contacts', 'scenarios']}));
  await page.goto(app.url + '/applications/r1');
  await expect(page.locator('body')).toContainText('Polished (test)', {timeout: 40000});
  expect(posts).toHaveLength(1);
  expect(posts[0].get('letterTone')).toBe('warm');
  expect(posts[0].get('toneSetBy')).toBe('automation');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('jobapp.automation.run')));
  expect(saved.log.map(e => e.text).join('\n')).toContain('Letter tone set to Warm and conversational (suggested,');
});

test('Polish keeps a Letter tone you chose on this application', async ({page, app}) => {
  test.setTimeout(60000);
  page.on('dialog', d => { throw new Error('No browser dialog expected: ' + d.message()); });
  await suggestWarm(page);
  const posts = polishPosts(page);
  await page.addInitScript(() => localStorage.setItem('workspace-choice-v2:r1:tone', JSON.stringify({base: 'professional', value: 'executive'})));
  await seed(page, run('polish', {maxUsd: 5, done: ['prepare', 'generate', 'repeat', 'contacts', 'scenarios']}));
  await page.goto(app.url + '/applications/r1');
  await expect(page.locator('body')).toContainText('Polished (test)', {timeout: 40000});
  expect(posts[0].get('letterTone')).toBe('executive');
  expect(posts[0].get('toneSetBy')).toBeNull();
});

test('another tab shows only a small link to the run, and its own application page shows the full panel', async ({page, app}) => {
  await seed(page, run('queue', {status: 'stopped', done: ['prepare', 'generate', 'repeat', 'contacts', 'scenarios', 'polish', 'apply', 'keywords', 'save'], message: 'Stopped for you.'}));
  await page.goto(app.url + '/');
  const note = page.locator('#automation-elsewhere');
  await expect(note).toContainText('Automation stopped for Delivery Manager');
  await expect(page.locator('#automation-panel')).toHaveCount(0);
  await note.getByRole('link', {name: 'Open its application'}).click();
  await expect(page).toHaveURL(/\/applications\/r1$/);
  await expect(page.locator('#automation-panel')).toBeVisible();
  await expect(page.locator('#automation-elsewhere')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('jobapp.automation.run')).step)).toBe('queue');
});

test('with the background send queue on, the run ends by opening the Approve list and stops; your Queue for sending completes it', async ({page, app}) => {
  // The send queue is stubbed: nothing is queued or sent. Approve is the only POST, and only after your click.
  const posts = [];
  const summary = {waiting: 0, sending: 0, sentToday: 0, held: 0, failed: 0, uncertain: 0, paused: false, reason: 'empty', line: 'Nothing waiting.'};
  await page.route('**/api/send-queue**', async route => {
    const url = new URL(route.request().url());
    if (route.request().method() === 'POST') { posts.push({path: url.pathname, body: route.request().postDataJSON()}); return route.fulfill({json: {ok: true, added: 2, summary}}); }
    if (url.pathname.endsWith('/preview')) return route.fulfill({json: {ok: true, sendingAccount: 'me@example.test', skipped: [],
      items: [{queueId: 'q1', email: 'ann@example.test', name: 'Ann Poster', mode: 'draft'}, {queueId: 'q2', email: 'bob@example.test', name: 'Bob Lead', mode: 'draft'}]}});
    return route.fulfill({json: {ok: true, enabled: true, summary}});
  });
  await seed(page, run('approve', {sendQueue: true, done: ['prepare', 'generate', 'repeat', 'contacts', 'scenarios', 'polish', 'apply', 'keywords', 'save', 'queue', 'draft']}));
  await page.goto(app.url + '/applications/r1');
  const panel = page.locator('#automation-panel');
  await expect(panel).toContainText('click Queue for sending. Nothing is sent until you do');
  await expect(panel.locator('[data-automation-step="approve"]')).toHaveAttribute('data-state', 'stopped');
  const approve = page.locator('[data-send-queue-panel]');
  await expect(approve.locator('[data-send-queue-choice]:checked')).toHaveCount(2);
  expect(posts).toEqual([]);
  await approve.locator('[data-send-queue-choice][value="q2"]').uncheck();
  await approve.getByRole('button', {name: 'Queue for sending'}).click();
  await expect(panel).toContainText('Automation complete: 2 email(s) queued for sending');
  expect(posts).toEqual([{path: '/api/send-queue/approve', body: {reviewId: 'r1', queueIds: ['q1'], confirmed: true}}]);
});

test('with the queue off, a run is unchanged: no Approve step, complete once every email is a Gmail draft', async ({page, app}) => {
  await seed(page, run('review', {status: 'finished', done: ['prepare', 'generate', 'repeat', 'contacts', 'scenarios', 'polish', 'apply', 'keywords', 'save', 'queue', 'draft']}));
  await page.goto(app.url + '/applications/r1');
  const panel = page.locator('#automation-panel');
  await expect(panel).toContainText('Automation complete: every email is a Gmail draft');
  await expect(panel.locator('[data-automation-step="approve"]')).toHaveCount(0);
  await expect(page.locator('[data-send-queue-approve]')).toHaveCount(0);
});

test('with the send queue on, the drafts step queues the drafts and the run finishes; nothing is drafted on the page or sent', async ({page, app}) => {
  const calls = [];
  await page.route('**/api/send-queue**', async route => {
    const url = new URL(route.request().url());
    calls.push(route.request().method() + ' ' + url.pathname);
    if (url.pathname.endsWith('/draft-preview')) return route.fulfill({json: {ok: true, sendingAccount: 'me@example.test', skipped: [],
      items: [{queueId: 'q1', email: 'ann@example.test', name: 'Ann Poster', mode: 'draft'}, {queueId: 'q2', email: 'bob@example.test', name: 'Bob Lead', mode: 'draft'}]}});
    if (url.pathname.endsWith('/queue-drafts')) return route.fulfill({json: {ok: true, added: 2}});
    return route.fulfill({json: {ok: true, enabled: true, drafting: true, summary: {waiting: 0, sending: 0, sentToday: 0, held: 0, failed: 0, uncertain: 0, paused: false, reason: 'empty', line: 'Nothing waiting.'}}});
  });
  const drafted = [];
  await page.route('**/api/outreach-queue/draft-one', route => { drafted.push(1); return route.abort(); });
  await seed(page, run('draft', {sendQueue: true, draftQueue: true, done: ['prepare', 'generate', 'repeat', 'contacts', 'scenarios', 'polish', 'apply', 'keywords', 'save', 'queue']}));
  await page.goto(app.url + '/applications/r1');
  const panel = page.locator('#automation-panel');
  await expect(panel).toContainText('Automation complete: 2 Gmail draft(s) queued');
  await expect(panel.locator('[data-automation-step="approve"]')).toHaveCount(0);
  expect(calls.filter(c => c.startsWith('POST'))).toEqual(['POST /api/send-queue/queue-drafts']);
  expect(drafted).toEqual([]);
});

test('a run resuming at the contacts step on page load opens the company People tabs', async ({page, app}) => {
  // Record the tabs instead of opening LinkedIn; a returned object means the browser allowed the pop-up.
  await page.addInitScript(() => { window.__opened = []; window.open = url => { window.__opened.push(String(url)); return {opener: null}; }; });
  await page.route('**/api/recruiter-contacts/linking**', route => route.fulfill({json: {ok: true, linked: [], unlinked: []}}));
  await page.route('**/api/recruiter-contacts/import-check**', route => route.fulfill({json: {ok: true, expectedDomain: 'example.test', shown: 0, receipts: []}}));
  await seed(page, run('contacts', {maxUsd: 0, done: ['prepare', 'generate', 'repeat']}));
  await page.goto(app.url + '/applications/r1');
  // Only the company People tab is opened by Automate (the global people search stays for you to use).
  await expect.poll(() => page.evaluate(() => window.__opened.length), {message: 'the company People tabs should open'}).toBe(4);
  expect(await page.evaluate(() => window.__opened.every(u => /linkedin\.com\/company\/.+\/people/i.test(u)))).toBe(true);
  await expect(page.locator('#automation-panel [data-automation-message]')).toContainText('LinkedIn tabs are open');
});

test('Automate clicked before the page has heard whether the send queue is on still starts a run that queues its drafts', async ({page, app}) => {
  // The answer to "is the send queue on?" arrives late; the click comes first.
  await page.route('**/api/send-queue', async route => { await new Promise(r => setTimeout(r, 1500)); await route.fulfill({json: {ok: true, enabled: true, drafting: true, summary: {}}}); });
  await page.goto(app.url + '/');
  await page.evaluate(() => {
    const f = document.querySelector('[data-automation-start]').closest('form');
    let id = f.elements.namedItem('jobImportId');
    if (!id) { id = Object.assign(document.createElement('input'), {type: 'hidden', name: 'jobImportId'}); f.append(id); }
    id.value = 'j1'; delete f.dataset.pendingReviewedAdvert;
  });
  await page.locator('[data-automation-approval]').getByRole('button', {name: 'Automate', exact: true}).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('jobapp.automation.run') || 'null')), {timeout: 10000}).not.toBeNull();
  const run = await page.evaluate(() => JSON.parse(localStorage.getItem('jobapp.automation.run')));
  expect([run.sendQueue, run.draftQueue]).toEqual([true, true]);
});

test('a slow Generate application (over 15 seconds) is not reported as "did not start"', async ({page, app}) => {
  test.setTimeout(60000);
  const posts = [];
  await page.route('**/applications', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    posts.push(1); await new Promise(r => setTimeout(r, 18000));
    return route.fulfill({contentType: 'text/html', body: '<!doctype html><title>Generated</title><p>Generated</p>'});
  });
  await seed(page, run('generate', {status: 'stopped', reviewId: '', done: ['prepare']}));
  await page.goto(app.url + '/');
  // Fill every required field, then continue the run, as you would after a stop.
  await page.evaluate(() => { for (const e of document.querySelectorAll('#application-form :invalid')) e.value = e.type === 'url' ? 'https://example.test/job' : 'Example'; });
  await page.locator('#automation-panel').getByRole('button', {name: 'Continue automation'}).click();
  await expect.poll(() => posts.length, {timeout: 10000}).toBe(1);
  await page.waitForTimeout(16500); // past the old 15-second check, with the server still working
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('jobapp.automation.run') || '{}'));
  expect(state.status).toBe('running');
  expect(state.message || '').not.toMatch(/did not start/);
  await expect(page).toHaveTitle('Generated', {timeout: 10000});
  expect(posts.length).toBe(1);
});

test('Generate application with an empty required field stops and names the field', async ({page, app}) => {
  await seed(page, run('generate', {reviewId: '', done: ['prepare']}));
  await page.goto(app.url + '/');
  await expect(page.locator('#automation-panel [data-automation-message]')).toHaveText(/did not start: Job title needs attention/, {timeout: 25000});
});
