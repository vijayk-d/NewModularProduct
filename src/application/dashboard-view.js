// Dashboard lists, link-click totals and chart series. Pure functions over data the app already holds:
// the history dashboard rows and events, and the clicks the link tracker already counted. Nothing is fetched here.
import {pageQueueItems} from './outreach-queue-page.js';

export const DASHBOARD_PAGE_SIZE = 50;
export const DASHBOARD_MAX_PAGE_SIZE = 200;
export const DASHBOARD_LISTS = Object.freeze(['vacancies', 'follow-ups', 'click-applications']);

export const ACTIVITY_LABELS = Object.freeze({
  prepared: 'Prepared review', email_sent: 'Confirmed outreach', submitted_external: 'User-recorded submission',
  queued: 'Queue record', drafted: 'Recorded Gmail draft', queue_drafted_marker: 'Queue draft marker',
  queue_sent_marker: 'Queue sent marker (not a receipt)', pending_send: 'Reserved send—do not retry',
  pending_draft: 'Reserved draft—do not retry', uncertain_send: 'Uncertain send', uncertain_draft: 'Uncertain draft',
  uncertain_queue: 'Uncertain queue record', scheduled_queue: 'Scheduled queue record', failed_send: 'Failed send',
  failed_draft: 'Failed draft'
});

const bad = message => Object.assign(new Error(message), {statusCode: 400});
function whole(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : NaN;
}

// offset/limit/q from URL search params, for any dashboard list. list is checked only when required.
export function parseDashboardPageQuery(searchParams, {requireList = false} = {}) {
  const list = String(searchParams.get('list') || '');
  if (requireList && !DASHBOARD_LISTS.includes(list)) throw bad('Unknown dashboard list.');
  const limit = whole(searchParams.get('limit'), DASHBOARD_PAGE_SIZE), offset = whole(searchParams.get('offset'), 0);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > DASHBOARD_MAX_PAGE_SIZE) throw bad(`limit must be a whole number from 1 to ${DASHBOARD_MAX_PAGE_SIZE}.`);
  if (!Number.isSafeInteger(offset) || offset < 0) throw bad('offset must be a whole number of 0 or more.');
  return {list, limit, offset, q: String(searchParams.get('q') || '').trim().toLowerCase().slice(0, 200)};
}

// One page with "Page X of Y" numbers. Reuses the outreach queue's cut: an offset past the end shows the last page.
export function dashboardPage(items, {limit = DASHBOARD_PAGE_SIZE, offset = 0} = {}) {
  const cut = pageQueueItems(items, {limit, offset});
  return {items: cut.items, total: cut.total, offset: cut.offset, limit, page: Math.floor(cut.offset / limit) + 1, pages: Math.max(1, Math.ceil(cut.total / limit))};
}

const activityText = kinds => kinds.map(k => ACTIVITY_LABELS[k] || k).join(', ');

// Vacancy rows for display: the filter matches organisation, role and activity, as the old in-browser filter did.
export function vacancyRows(rows, q = '') {
  return rows.map(r => ({organisation: r.organisation || '', role: r.role || '', activity: activityText(r.kinds || []), kinds: r.kinds || [],
    eventCount: r.eventCount, lastActivity: r.lastActivity, outcome: r.outcome || null}))
    .filter(r => !q || [r.organisation, r.role, r.activity, ...r.kinds].join(' ').toLowerCase().includes(q));
}

const DAY = 864e5;
const monthKey = iso => iso.slice(0, 7);
// Monday of the UTC week holding t, as YYYY-MM-DD.
const weekStart = t => { const d = new Date(t); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };

// Monthly counts for the last `months` calendar months (oldest first): reviews saved, confirmed emails, recorded submissions.
// Each review counts in the month it was first saved; each confirmed email once (receipts are already de-duplicated).
export function activityByMonth(events = [], {now = Date.now(), months = 12} = {}) {
  const end = new Date(now), keys = [];
  for (let i = months - 1; i >= 0; i--) keys.push(new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  const series = new Map(keys.map(k => [k, {month: k, prepared: 0, emails: 0, submissions: 0}]));
  const field = {prepared: 'prepared', email_sent: 'emails', submitted_external: 'submissions'};
  for (const e of events) {
    const f = field[e.kind], at = e.startedOn || e.date;
    if (!f || !at) continue;
    const bucket = series.get(monthKey(at));
    if (bucket) bucket[f]++;
  }
  return keys.map(k => series.get(k));
}

// Link clicks for the dashboard. counted: the clicks the link-click service already counts (scanners, clicks within a
// minute of sending and opted-out people are left out there). reviews: saved applications for names.
// Recipient addresses never leave this function: only how many different people clicked.
export function clickOverview(counted, reviews = [], {now = Date.now(), weeks = 12} = {}) {
  const clicks = Array.isArray(counted?.clicks) ? counted.clicks : [];
  const names = new Map(reviews.map(r => [String(r.id), {organisation: r.formData?.organisationName || '', role: r.formData?.jobTitle || ''}]));
  const since = days => clicks.filter(c => Date.parse(c.at) >= now - days * DAY).length;
  const byReview = new Map();
  for (const c of clicks) {
    const key = c.reviewId || '';
    const a = byReview.get(key) || {reviewId: key, total: 0, advert: 0, profile: 0, people: new Set(), lastAt: ''};
    a.total++; if (c.kind === 'advert') a.advert++; if (c.kind === 'profile') a.profile++;
    a.people.add(String(c.email || '').toLowerCase()); if (c.at > a.lastAt) a.lastAt = c.at;
    byReview.set(key, a);
  }
  const applications = [...byReview.values()].map(({people, ...a}) => ({...a, recipients: people.size,
    organisation: names.get(a.reviewId)?.organisation || '', role: names.get(a.reviewId)?.role || '', saved: names.has(a.reviewId)}))
    .sort((a, b) => (a.lastAt < b.lastAt ? 1 : a.lastAt > b.lastAt ? -1 : 0));
  const firstWeek = Date.parse(weekStart(now)) - (weeks - 1) * 7 * DAY;
  const byWeek = Array.from({length: weeks}, (_, i) => ({week: new Date(firstWeek + i * 7 * DAY).toISOString().slice(0, 10), advert: 0, profile: 0}));
  const weekIndex = new Map(byWeek.map((w, i) => [w.week, i]));
  for (const c of clicks) { const i = weekIndex.get(weekStart(Date.parse(c.at))); if (i !== undefined && (c.kind === 'advert' || c.kind === 'profile')) byWeek[i][c.kind]++; }
  return {
    available: Boolean(counted?.available), checkedAt: counted?.checkedAt || '',
    totals: {clicks: clicks.length, advert: clicks.filter(c => c.kind === 'advert').length, profile: clicks.filter(c => c.kind === 'profile').length,
      applications: applications.length, recipients: new Set(clicks.map(c => (c.reviewId || '') + '|' + String(c.email || '').toLowerCase())).size,
      last7Days: since(7), last30Days: since(30), lastAt: clicks.length ? clicks.reduce((m, c) => (c.at > m ? c.at : m), '') : ''},
    byWeek, applications
  };
}
