import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import { createLocalServer } from '../../src/interfaces/http/create-local-server.js';
import { createAfterActionPages, isBrowserNavigation, markAfterAction, applicationAddress } from '../../src/interfaces/http/after-action-pages.js';

const body = 'Dear {{firstname}},\n\nI led delivery at ACME LIMITED.\n\nWarm regards,\nTest Person';
const cv = { role_code: 'PM', role_name: 'Project Manager' };
const prepared = { jobDescription: { role: 'Delivery Manager', location: 'London' }, coverLetter: { subject: 'Application', plainText: body }, recommendation: { bestCv: cv, ats: { score: 70 } }, rankedCvs: [{ cv, ats: { score: 70, matchedKeywords: [], missingKeywords: [] } }] };
const NAVIGATE = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' };

async function start() {
  const store = new Map([['app-1', { formData: { jobTitle: 'Delivery Manager', jobDescriptionText: 'Lead delivery', organisationName: 'Fixture Organisation', advertiserRelationship: 'unknown', jobAdvertLink: 'https://example.test/job' }, prepared, currentDraftPlainText: body, currentDraftSubject: 'Application', selectedCvRoleCode: 'PM' }]]);
  let refines = 0;
  const server = createLocalServer({
    applicationReviewStore: store,
    cvEvidenceLoader: async () => ({ selectedCvText: 'Employer: Acme Limited. Documented delivery.', candidateDisplayName: 'Test Person' }),
    coverLetterRefinementPort: { async refine() { refines += 1; return { proposedDraft: body, warnings: [], highlightPhrases: [] }; } }
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  return { url, store, refines: () => refines, close: async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); } };
}
const polishForm = () => new URLSearchParams({ reviewId: 'app-1', advertiserRelationship: 'unknown' });
// fetch() sets its own Sec-Fetch headers, so a browser form submit is imitated with node:http.
function browserPost(url, form) {
  return new Promise((resolve, reject) => {
    const data = String(form);
    const req = http.request(url, { method: 'POST', headers: { ...NAVIGATE, 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(data) } }, res => { res.resume(); res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location || '' })); });
    req.on('error', reject); req.end(data);
  });
}

test('one-off pages are served once, only for their own application, and expire', () => {
  let t = 0, n = 0;
  const pages = createAfterActionPages({ ttlMs: 1000, maxPages: 2, now: () => t, newToken: () => 'tok' + (++n) });
  const a = pages.keep('app-1', '/cover-letter-refinement', '<html>A');
  assert.equal(pages.take('app-2', a), null, 'another application cannot take it');
  assert.deepEqual(pages.take('app-1', a), { route: '/cover-letter-refinement', html: '<html>A' });
  assert.equal(pages.take('app-1', a), null, 'served once');
  const b = pages.keep('app-1', '/cover-letter-refinement/apply', 'B'); t = 1000;
  assert.equal(pages.take('app-1', b), null, 'expired');
  assert.equal(pages.keep('../x', '/cover-letter-refinement', 'C'), '', 'unsafe ids are refused');
  assert.equal(pages.keep('app-1', '/review-subject-save', 'C'), '', 'only application page actions');
  pages.keep('app-1', '/cover-letter-refinement', '1'); pages.keep('app-1', '/cover-letter-refinement', '2'); pages.keep('app-1', '/cover-letter-refinement', '3');
  assert.equal(pages.size, 2, 'bounded');
});

test('helpers recognise browser navigations and mark the finished action', () => {
  assert.equal(isBrowserNavigation({ headers: NAVIGATE }), true);
  assert.equal(isBrowserNavigation({ headers: { 'sec-fetch-mode': 'cors' } }), false);
  assert.equal(isBrowserNavigation({ headers: {} }), false);
  assert.equal(markAfterAction('<!doctype html><html lang="en">', '/cover-letter-refinement'), '<!doctype html><html data-after-action="/cover-letter-refinement" lang="en">');
  assert.equal(applicationAddress('a b', 't'), '/applications/a%20b?view=t');
});

test('a browser Polish redirects to /applications/<id>, shows the result once, then the saved application', async () => {
  const app = await start();
  try {
    const posted = await browserPost(app.url + '/cover-letter-refinement', polishForm());
    assert.equal(posted.status, 303);
    const location = posted.location;
    assert.match(location, /^\/applications\/app-1\?view=[\w-]+$/);
    assert.equal(app.refines(), 1);

    const shown = await fetch(app.url + location);
    assert.equal(shown.status, 200);
    const html = await shown.text();
    assert.match(html, /<html[^>]*data-after-action="\/cover-letter-refinement"/);
    assert.match(html, /id="proposed-cover-letter" data-focus-after-polish="true"/);
    assert.doesNotMatch(html, /__SCRIPT_NONCE__/);

    const again = await (await fetch(app.url + location)).text();
    assert.doesNotMatch(again, /data-after-action=/, 'the one-off page is not served twice');
    assert.match(again, /refinement-proposal/, 'the saved proposal is still shown');
    assert.equal(app.refines(), 1, 'nothing was polished again');
  } finally { await app.close(); }
});

test('a browser Apply redirects to the application too', async () => {
  const app = await start();
  try {
    await fetch(app.url + '/cover-letter-refinement', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: polishForm() });
    const page = await (await fetch(app.url + '/applications/app-1')).text();
    const form = page.match(/<form id="apply-refinement-form"[\s\S]*?<\/form>/)[0];
    const fields = new URLSearchParams();
    for (const m of form.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g)) fields.append(m[1], m[2].replaceAll('&amp;', '&').replaceAll('&quot;', '"'));
    const applied = await browserPost(app.url + '/cover-letter-refinement/apply', fields);
    assert.equal(applied.status, 303);
    const html = await (await fetch(app.url + applied.location)).text();
    assert.match(html, /<html[^>]*data-after-action="\/cover-letter-refinement\/apply"/);
  } finally { await app.close(); }
});

test('posts from scripts and tests still get the page directly, and unknown applications are not redirected', async () => {
  const app = await start();
  try {
    const direct = await fetch(app.url + '/cover-letter-refinement', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: polishForm() });
    assert.equal(direct.status, 200);
    assert.match(await direct.text(), /refinement-proposal/);
    const missing = await browserPost(app.url + '/cover-letter-refinement', new URLSearchParams({ reviewId: 'gone' }));
    assert.equal(missing.status, 410);
    const stale = await fetch(app.url + '/applications/app-1?view=not-a-token');
    assert.equal(stale.status, 200, 'an old link shows the saved application');
  } finally { await app.close(); }
});

test('research, CV choice and contact linking from the browser also return to /applications/<id>', async () => {
  const app = await start();
  try {
    for (const [route, form] of [
      ['/organisation-research', { reviewId: 'app-1' }],
      ['/review-cv-selection', { reviewId: 'app-1', selectedCvRoleCode: 'PM' }],
      ['/recruiter-contacts/link', { reviewId: 'app-1' }]
    ]) {
      const posted = await browserPost(app.url + route, new URLSearchParams(form));
      assert.equal(posted.status, 303, route);
      assert.match(posted.location, /^\/applications\/app-1\?view=/, route);
      const html = await (await fetch(app.url + posted.location)).text();
      assert.match(html, new RegExp('<html[^>]*data-after-action="' + route.replaceAll('/', '\\/') + '"'), route);
    }
    const subject = await browserPost(app.url + '/review-subject-save', new URLSearchParams({ reviewId: 'app-1' }));
    assert.notEqual(subject.status, 303, 'the subject editor saves with fetch and is left alone');
  } finally { await app.close(); }
});
