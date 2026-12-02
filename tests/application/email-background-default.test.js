import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {createDurableReviewStore, createMemoryReviewRepository} from '../../src/application/durable-review-store.js';
import {prepareApplication} from '../../src/application/prepare-application.js';
import {createWorkflowAutomationStore} from '../../src/infrastructure/applications/sqlite-workflow-automation-store.js';
import {startingEmailTheme, emailThemeInfo} from '../../src/application/email-theme.js';

// Synthetic application only. The last background you save becomes the one new applications start with.
async function fixture(t) {
  const cv = {role_code: 'PM', role_name: 'Project Manager', local_path: 'PM/cv.pdf'};
  const store = createDurableReviewStore(createMemoryReviewRepository()), prefs = createWorkflowAutomationStore({filePath: ':memory:'});
  const server = createLocalServer({applicationReviewStore: store,
    emailThemeDefault: {get: () => prefs.preference('emailTheme'), record: id => prefs.setPreference('emailTheme', id)},
    prepareApplication: request => prepareApplication({...request, inventory: {cvs: [cv]}, candidateProfile: {displayName: 'Test Candidate'},
      coverLetterTemplate: 'Dear {{firstname}},\n\nI am applying for the {{role}} opportunity.\n\n{{evidence}}\n\nWarm regards,\n{{recipient}}'})});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(r => { server.closeAllConnections(); server.close(r); }));
  return {url: 'http://127.0.0.1:' + server.address().port, store, prefs};
}
const create = async f => {
  const r = await fetch(f.url + '/applications', {method: 'POST', body: new URLSearchParams({jobTitle: 'Project Manager', jobDescriptionText: 'Lead delivery', jobAdvertLink: 'https://business.test/job', achievementMode: 'selected'})});
  assert.equal(r.status, 200);
  return (await r.text()).match(/name="reviewId"\s+value="([^"]+)"/)[1];
};
const saveTheme = (f, reviewId, themeChoice) => fetch(f.url + '/api/application-reviews/theme', {method: 'POST', headers: {'content-type': 'application/json', origin: f.url},
  body: JSON.stringify({reviewId, expectedThemeVersion: emailThemeInfo(f.store.get(reviewId)).themeVersion, themeChoice})});

test('only a known palette colour can be a starting background', () => {
  assert.deepEqual(startingEmailTheme('mint'), {version: 1, id: 'mint', backgroundColor: '#f1faf4'});
  assert.equal(startingEmailTheme('neon'), undefined);
  assert.equal(startingEmailTheme(null), undefined);
});

test('a new application starts with the background last saved on any application', async t => {
  const f = await fixture(t);
  const first = await create(f);
  assert.equal(emailThemeInfo(f.store.get(first)).emailTheme.id, 'sky', 'nothing saved yet, so Sky blue');
  const saved = await saveTheme(f, first, 'lavender');
  assert.equal(saved.status, 200);
  assert.equal(f.prefs.preference('emailTheme'), 'lavender');
  const second = await create(f);
  assert.equal(emailThemeInfo(f.store.get(second)).emailTheme.id, 'lavender');
  assert.equal(emailThemeInfo(f.store.get(first)).emailTheme.id, 'lavender', 'the first keeps its own saved colour');
});
