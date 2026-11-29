// Dashboard accuracy fixes (2026-11-29 audit), server-side pagination, link-click totals and chart series.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {buildHistoryDashboard} from '../../src/application/history-dashboard.js';
import {readHistorySnapshot} from '../../src/infrastructure/applications/history-dashboard-reader.js';
import {createHistoryDashboardHandler} from '../../src/interfaces/http/history-dashboard-http.js';
import {dashboardPage, parseDashboardPageQuery, activityByMonth, clickOverview, vacancyRows} from '../../src/application/dashboard-view.js';
import {createLinkClickService} from '../../src/application/link-click-tracking.js';
import {createMemoryLinkClicksStore} from '../../src/infrastructure/link-clicks-file.js';

const form = (id = '123', title = 'Delivery Lead') => ({organisationName: 'Example', organisationUrl: 'https://example.test', jobTitle: title, jobAdvertLink: 'https://www.linkedin.com/jobs/view/' + id + '/'});
const empty = {jobTitle: null, organisationName: null, organisationUrl: null, jobAdvertLink: null, jobReference: null, jobLocation: null};
const coverage = {reviews: {status: 'available', complete: true}, outreach: {status: 'available', complete: true}, intelligence: {status: 'available', complete: true}};
const snapshot = (extra = {}) => ({source: 'development', capturedAt: '2026-11-29T12:00:00Z', coverage, databaseBytes: 1, reviews: [], queue: [], sent: [], sendAttempts: [], draftOperations: [], submissions: [], issues: [], ...extra});
const NOW = Date.parse('2026-11-29T12:00:00Z');

test('a Gmail draft takes its vacancy from its queue row instead of counting as unidentified', () => {
  // As read from SQLite: the projected application is always an object, with nulls when the payload has none.
  const d = buildHistoryDashboard(snapshot({
    reviews: [{id: 'r1', formData: form()}],
    queue: [{id: 'q1', reviewId: 'r1', applicationKey: 'k1', status: 'drafted', application: form()}],
    draftOperations: [{id: 'd1', queueId: 'q1', status: 'drafted', application: empty, formData: empty}]
  }));
  assert.equal(d.metrics.unidentifiedActivity, 0);
  assert.equal(d.rows.length, 1);
  assert.ok(d.rows[0].kinds.includes('drafted'));
  assert.equal(d.metrics.distinctIdentifiedVacancies, 1);
});

test('a saved application and its queue rows form one vacancy group even without an advert link', () => {
  const noLink = {organisationName: 'Acme', jobTitle: 'Programme Manager'};
  const d = buildHistoryDashboard(snapshot({
    reviews: [{id: 'r9', formData: noLink, createdAt: '2026-10-01T09:00:00Z'}],
    queue: [{id: 'q9', reviewId: 'r9', applicationKey: 'legacy-key', status: 'new', application: noLink}]
  }));
  assert.equal(d.rows.length, 1);
  assert.deepEqual(d.rows[0].kinds.sort(), ['prepared', 'queued']);
});

test('an uncertain letter update is counted even though its draft operation finished', () => {
  const d = buildHistoryDashboard(snapshot({
    queue: [{id: 'q1', status: 'draft_unknown', draftOperationId: 'd1', letterUpdateId: 'u1', application: form()},
      {id: 'q2', status: 'send_unknown', sendAttemptId: 'a2', application: form('456')}],
    draftOperations: [{id: 'd1', queueId: 'q1', status: 'drafted'}],
    sendAttempts: [{id: 'a2', queueId: 'q2', status: 'unknown', snapshot: {application: form('456')}}]
  }));
  // q1 (letter update) once, plus the q2/a2 pair once.
  assert.equal(d.metrics.uncertainOperations, 2);
});

test('follow-ups count from the last outreach, not from later edits to the saved application', () => {
  const d = buildHistoryDashboard(snapshot({
    reviews: [{id: 'r1', formData: form(), createdAt: '2026-11-01T09:00:00Z', updatedAt: '2026-11-28T09:00:00Z'}],
    sent: [{id: 's1', reviewId: 'r1', sendingAccount: 'me@example.test', messageId: 'abc', email: 'ada@example.test', status: 'sent', sentAt: '2026-11-10T10:00:00Z', application: form()}]
  }), {now: NOW});
  assert.equal(d.rows[0].lastActivity, '2026-11-28T09:00:00.000Z', 'the table shows the latest activity of any kind');
  assert.equal(d.followUps.length, 1);
  assert.equal(d.followUps[0].daysSince, 19);
});

test('the reader takes saved application dates from their columns and links ledger rows to the queue', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'dash-acc-')); t.after(() => rmSync(folder, {recursive: true, force: true}));
  let db = new DatabaseSync(path.join(folder, 'application-reviews-v1.db'));
  db.exec('CREATE TABLE application_reviews(review_id TEXT,created_at TEXT,updated_at TEXT,payload TEXT)');
  db.prepare('INSERT INTO application_reviews VALUES(?,?,?,?)').run('r1', '2026-10-02T08:00:00Z', '2026-10-05T08:00:00Z', JSON.stringify({formData: form()}));
  db.close();
  db = new DatabaseSync(path.join(folder, 'outreach.db'));
  db.exec('CREATE TABLE outreach_sent_emails(sending_account TEXT,message_id TEXT,payload TEXT);CREATE TABLE outreach_queue(payload TEXT);CREATE TABLE outreach_gmail_send_attempts(payload TEXT);CREATE TABLE outreach_gmail_draft_operations(payload TEXT)');
  db.prepare('INSERT INTO outreach_queue VALUES(?)').run(JSON.stringify({id: 'q1', reviewId: 'r1', applicationKey: 'k', status: 'drafted', application: form()}));
  db.prepare('INSERT INTO outreach_gmail_draft_operations VALUES(?)').run(JSON.stringify({id: 'd1', queueId: 'q1', status: 'drafted'}));
  db.prepare('INSERT INTO outreach_gmail_send_attempts VALUES(?)').run(JSON.stringify({id: 'a1', queueId: 'q1', status: 'failed', snapshot: {reviewId: 'r1', application: form()}}));
  db.close();
  const data = await readHistorySnapshot(folder);
  assert.equal(data.reviews[0].createdAt, '2026-10-02T08:00:00Z');
  assert.equal(data.reviews[0].updatedAt, '2026-10-05T08:00:00Z');
  assert.equal(data.draftOperations[0].queueId, 'q1');
  assert.equal(data.sendAttempts[0].reviewId, 'r1');
  const d = buildHistoryDashboard(data);
  assert.equal(d.rows.length, 1);
  assert.equal(d.rows[0].lastActivity, '2026-10-05T08:00:00.000Z');
});

test('activity by month counts each review in the month first saved and each confirmed email once', () => {
  const d = buildHistoryDashboard(snapshot({
    reviews: [{id: 'r1', formData: form(), createdAt: '2026-10-02T08:00:00Z', updatedAt: '2026-11-20T08:00:00Z'}],
    sent: [{id: 's1', sendingAccount: 'me@example.test', messageId: 'm1', email: 'a@example.test', status: 'sent', sentAt: '2026-11-03T10:00:00Z', application: form()}],
    sendAttempts: [{id: 'a1', sendingAccount: 'me@example.test', messageId: 'm1', email: 'a@example.test', status: 'sent', sentAt: '2026-11-03T10:00:00Z', snapshot: {application: form()}}],
    submissions: [{id: 'x1', occurredOn: '2026-11-04', application: form()}]
  }), {now: NOW});
  const months = activityByMonth(d.events, {now: NOW});
  assert.equal(months.length, 12);
  assert.equal(months.at(-1).month, '2026-11');
  assert.deepEqual(months.at(-1), {month: '2026-11', prepared: 0, emails: 1, submissions: 1});
  assert.deepEqual(months.at(-2), {month: '2026-10', prepared: 1, emails: 0, submissions: 0});
});

test('dashboard pages show Page X of Y and an offset past the end shows the last page', () => {
  const items = Array.from({length: 120}, (_, i) => i);
  assert.deepEqual({...dashboardPage(items), items: undefined}, {items: undefined, total: 120, offset: 0, limit: 50, page: 1, pages: 3});
  const last = dashboardPage(items, {offset: 500, limit: 50});
  assert.equal(last.page, 3); assert.equal(last.items.length, 20); assert.equal(last.offset, 100);
  assert.equal(dashboardPage([], {}).pages, 1);
  assert.throws(() => parseDashboardPageQuery(new URLSearchParams('limit=0')), /limit/);
  assert.throws(() => parseDashboardPageQuery(new URLSearchParams('offset=-1')), /offset/);
  assert.throws(() => parseDashboardPageQuery(new URLSearchParams('list=everything'), {requireList: true}), /Unknown/);
  assert.equal(parseDashboardPageQuery(new URLSearchParams('list=vacancies&q=ACME')).q, 'acme');
});

test('vacancy filter matches organisation, role and activity labels', () => {
  const rows = [{organisation: 'Acme', role: 'Coach', kinds: ['email_sent'], eventCount: 1}, {organisation: 'Beta', role: 'Lead', kinds: ['prepared'], eventCount: 1}];
  assert.deepEqual(vacancyRows(rows, 'confirmed outreach').map(r => r.organisation), ['Acme']);
  assert.deepEqual(vacancyRows(rows, 'beta').map(r => r.organisation), ['Beta']);
  assert.equal(vacancyRows(rows).length, 2);
});

test('click overview gives totals, weekly series and per-application counts without recipient addresses', () => {
  const clicks = [
    {at: '2026-11-28T10:00:00.000Z', kind: 'advert', linkKey: 'a-1', reviewId: 'r1', email: 'Ada@example.test'},
    {at: '2026-11-27T10:00:00.000Z', kind: 'profile', linkKey: 'p', reviewId: 'r1', email: 'ada@example.test'},
    {at: '2026-10-01T10:00:00.000Z', kind: 'advert', linkKey: 'a-2', reviewId: 'gone', email: 'bob@example.test'}
  ];
  const o = clickOverview({available: true, checkedAt: '2026-11-29T08:00:00Z', clicks}, [{id: 'r1', formData: form()}], {now: NOW});
  assert.deepEqual(o.totals, {clicks: 3, advert: 2, profile: 1, applications: 2, recipients: 2, last7Days: 2, last30Days: 2, lastAt: '2026-11-28T10:00:00.000Z'});
  assert.equal(o.byWeek.length, 12);
  assert.equal(o.byWeek.at(-1).week, '2026-11-23');
  assert.deepEqual(o.byWeek.at(-1), {week: '2026-11-23', advert: 1, profile: 1});
  assert.equal(o.applications[0].organisation, 'Example');
  assert.equal(o.applications[0].recipients, 1);
  assert.equal(o.applications[1].saved, false);
  assert.doesNotMatch(JSON.stringify(o), /example\.test/i);
  assert.equal(clickOverview(null).totals.clicks, 0);
});

test('the link-click service overview reads saved clicks only and applies the usual counting rules', async () => {
  const store = createMemoryLinkClicksStore();
  store.write({checkedAt: '2026-11-29T08:00:00Z', clicks: [{id: 'L1', linkKey: 'p', at: '2026-11-20T10:00:00Z', scanner: ''}, {id: 'L1', linkKey: 'p', at: '2026-11-20T11:00:00Z', scanner: 'mimecast'}]});
  let fetched = 0;
  const service = createLinkClickService({store, fetchClicks: async () => { fetched++; return {clicks: []}; }, links: () => [{id: 'L1', linkKey: 'p', reviewId: 'r1', queueId: 'q1', email: 'a@example.test'}], sentEmails: () => []});
  const o = service.overview();
  assert.equal(o.available, true);
  assert.equal(o.clicks.length, 1, 'scanner checks are not counted');
  assert.equal(fetched, 0, 'no tracker request');
});

async function invoke(handler, route) {
  let status, data;
  await handler({method: 'GET', headers: {host: 'localhost'}}, {writeHead(s) { status = s; }, end(x) { data = x; }}, new URL(route, 'http://localhost'));
  return {status, body: JSON.parse(data)};
}

test('dashboard API sends the first 50 rows of each list and pages the rest on request', async () => {
  const reviews = Array.from({length: 130}, (_, i) => ({id: 'r' + i, formData: form(String(1000 + i), 'Role ' + i), createdAt: new Date(NOW - i * 864e5).toISOString()}));
  const clicks = reviews.slice(0, 60).map((r, i) => ({at: new Date(NOW - i * 36e5).toISOString(), kind: 'advert', linkKey: 'a-1', reviewId: r.id, email: 'person' + i + '@example.test'}));
  const h = createHistoryDashboardHandler({now: () => NOW, readSnapshot: async () => snapshot({reviews}), linkClicks: () => ({available: true, checkedAt: '', clicks})});
  const first = await invoke(h, '/api/dashboard');
  assert.equal(first.status, 200);
  assert.equal(first.body.rows, undefined, 'all rows are no longer sent');
  assert.equal(first.body.lists.vacancies.items.length, 50);
  assert.equal(first.body.lists.vacancies.pages, 3);
  assert.equal(first.body.lists.clickApplications.total, 60);
  assert.equal(first.body.clicks.totals.clicks, 60);
  assert.equal(first.body.charts.activityByMonth.length, 12);
  assert.doesNotMatch(JSON.stringify(first.body), /person\d+@example\.test/);
  const third = await invoke(h, '/api/dashboard/list?list=vacancies&offset=100');
  assert.equal(third.body.page, 3); assert.equal(third.body.items.length, 30);
  const filtered = await invoke(h, '/api/dashboard/list?list=vacancies&q=role%2012');
  assert.ok(filtered.body.items.every(r => r.role.toLowerCase().includes('role 12')));
  const clicks2 = await invoke(h, '/api/dashboard/list?list=click-applications&offset=50');
  assert.equal(clicks2.body.items.length, 10); assert.equal(clicks2.body.page, 2);
  assert.equal((await invoke(h, '/api/dashboard/list?list=secrets')).status, 400);
  assert.equal((await invoke(h, '/api/dashboard/list?list=vacancies&limit=9999')).status, 400);
});
