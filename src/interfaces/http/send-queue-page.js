// The Sending page. Three parts keep it short however long the queue's history gets:
// - Needs you or still to send: held, not sent, check Gmail Sent, waiting and sending, by application (always open);
// - Sent today: one folded line per application;
// - Earlier: one folded line per day; a day's emails load when you open it, 50 at a time.
// It refreshes every 2 seconds while emails are going out, every 30 seconds otherwise, and not while the tab is hidden.
const LABELS = {waiting: 'Waiting', sending: 'Sending', sent: 'Sent', drafting: 'Drafting', drafted: 'Draft made', held: 'Held for re-approval', failed: 'Not sent', uncertain: 'Check Gmail Sent'};
// Same wording as labelFor in send-queue-rules.js: a draft item that failed or is unknown says so in draft terms.
const label = i => i.kind === 'draft' && i.state === 'failed' ? 'Draft not made' : i.kind === 'draft' && i.state === 'uncertain' ? 'Check Gmail Drafts' : (LABELS[i.state] || i.state);
const NEEDS_YOU = ['held', 'failed', 'uncertain'];
export const ACTIVE_POLL_MS = 2000, IDLE_POLL_MS = 30000;
const $ = s => document.querySelector(s);
const when = ms => ms ? new Date(ms).toLocaleString('en-GB', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}) : '';
const dayName = day => new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', {weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC'});
const title = i => [i.organisation, i.jobTitle].filter(Boolean).join(' – ') || 'Application';
const openKeys = new Set(), days = new Map();
let last = '', timer = null;

export function pollDelay(data) {
  return data?.enabled && (data.summary?.waiting || data.summary?.sending) ? ACTIVE_POLL_MS : IDLE_POLL_MS;
}

async function api(path, body) {
  const response = await fetch(path, body ? {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)} : {cache: 'no-store'});
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(data.error || `The send queue did not answer (HTTP ${response.status}).`);
  return data;
}

const showError = e => { $('[data-send-queue-error]').textContent = e.message; };
function el(tag, props = {}, ...children) { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n; }
function cell(tr, content) { const td = tr.insertCell(); if (content instanceof Node) td.append(content); else td.textContent = content ?? ''; return td; }

function button(label, action, help = '') {
  const b = el('button', {type: 'button', className: 'nmp-button', textContent: label, title: help});
  b.addEventListener('click', async () => { b.disabled = true; try { render(await action(), true); } catch (e) { showError(e); } finally { b.disabled = false; } });
  return b;
}

function table(items, {withApplication = false} = {}) {
  // Page kit table: scrolls inside its card; on a phone each row shows as a small card with labels.
  const t = el('table', {className: 'nmp-table nmp-table--stack'}), head = t.createTHead().insertRow();
  const headings = [...(withApplication ? ['Application'] : []), 'Recipient', 'Subject', 'State', 'Details', 'Time', ''];
  for (const h of headings) head.append(el('th', {textContent: h, scope: 'col'}));
  const body = t.createTBody();
  for (const i of items) {
    const tr = body.insertRow(); tr.dataset.sendQueueItem = i.id; tr.dataset.state = i.state;
    if (withApplication) cell(tr, title(i));
    cell(tr, [i.fullName, i.email].filter(Boolean).join(' · '));
    cell(tr, i.subject);
    cell(tr, el('span', {className: 'state s-' + i.state, textContent: (i.kind === 'draft' && i.state === 'waiting' ? 'Draft waiting' : label(i))}));
    cell(tr, i.message);
    cell(tr, when(i.sentAt || i.updatedAt));
    const actions = cell(tr, '');
    if (i.state === 'held') actions.append(button('Approve again', () => api('/api/send-queue/reapprove', {id: i.id, confirmed: true}), 'Send it as it is now'), ' ');
    if (i.state === 'failed') actions.append(button('Try again', () => api('/api/send-queue/try-again', {id: i.id, confirmed: true}), 'Put it back to Waiting; press Resume to send it. Fix the reason shown first.'), ' ');
    if (!['sending', 'sent', 'drafted'].includes(i.state)) actions.append(button('Remove', () => api('/api/send-queue/remove', {id: i.id}), 'Take it off the send queue; the Outreach queue row stays'));
    if (i.goneFromGmail) actions.append(button('Remove from list', () => api('/api/send-queue/remove-gone-draft', {id: i.id}), 'You deleted this draft in Gmail: record it as gone. Nothing in Gmail changes.'));
    [...tr.cells].forEach((td, n) => { td.dataset.label = headings[n]; });
  }
  return el('div', {className: 'nmp-table-wrap'}, t);
}

function byApplication(items) {
  const groups = new Map();
  for (const i of items) { if (!groups.has(i.reviewId)) groups.set(i.reviewId, []); groups.get(i.reviewId).push(i); }
  return groups;
}

// A folded group that stays open across refreshes once you open it.
function folded(key, summary, fill) {
  const d = el('details', {className: 'group'}, el('summary', {textContent: summary}));
  d.dataset.key = key;
  const body = el('div'); d.append(body);
  const show = () => { if (!body.childElementCount) fill(body); };
  if (openKeys.has(key)) { d.open = true; show(); }
  d.addEventListener('toggle', () => { if (d.open) { openKeys.add(key); show(); } else openKeys.delete(key); });
  return d;
}

function appLink(reviewId, text) { return el('a', {href: '/applications/' + encodeURIComponent(reviewId), textContent: text}); }

function renderOpen(items) {
  const host = $('[data-send-queue-open]');
  if (!items.length) { host.replaceChildren(el('p', {className: 'muted', textContent: 'Nothing is waiting and nothing needs you.'})); return; }
  const rank = i => NEEDS_YOU.includes(i.state) ? 0 : ['sending', 'drafting'].includes(i.state) ? 1 : 2;
  const sorted = [...items].sort((a, b) => rank(a) - rank(b));
  host.replaceChildren(...[...byApplication(sorted)].map(([reviewId, list]) => {
    const wrap = el('div'); wrap.dataset.sendQueueGroup = reviewId;
    wrap.append(el('h3', {}, appLink(reviewId, title(list[0]))), table(list));
    return wrap;
  }));
}

// Applications whose drafts are all made: check them in Gmail, then Approve sending opens the application's Approve list.
function renderReady(groups) {
  const host = $('[data-send-queue-ready]'), section = $('[data-send-queue-ready-section]');
  if (!host) return;
  section.hidden = !groups.length;
  host.replaceChildren(...groups.map(g => {
    const row = el('div'); row.dataset.sendQueueReady = g.reviewId;
    const link = el('a', {href: '/applications/' + encodeURIComponent(g.reviewId) + '?approve=sending', textContent: 'Approve sending', className: 'more'});
    link.title = 'Opens the application with its Approve list, where you check and queue the emails for sending';
    // Each draft of the application, folded like Sent today: who it is for, its subject and when it was made.
    const list = g.items || [];
    const next = g.applicationDeleted
      ? el('span', {textContent: 'The saved application was deleted, so sending cannot be approved here. The drafts are still in Gmail: send or delete them there.'})
      : link;
    if (g.applicationDeleted) row.dataset.applicationDeleted = '';
    const check = button('Check Gmail', () => api('/api/send-queue/check-drafts', {reviewId: g.reviewId}), 'Read-only: finds out whether you sent or deleted these drafts in Gmail yourself. Nothing is sent.');
    check.dataset.sendQueueCheckReview = g.reviewId;
    row.append(el('p', {}, el('strong', {textContent: title(g)}), `: ${g.count} draft(s) made. `, next, ' ', check),
      folded('ready:' + g.reviewId, `Show the ${list.length} draft(s)`, body => body.append(table(list))));
    return row;
  }));
}

function renderToday(items) {
  const host = $('[data-send-queue-today]');
  if (!items.length) { host.replaceChildren(el('p', {className: 'muted', textContent: 'Nothing sent today yet.'})); return; }
  host.replaceChildren(...[...byApplication(items)].map(([reviewId, list]) => {
    const g = folded('today:' + reviewId, `${title(list[0])}: ${list.length} sent`, body => body.append(el('p', {}, appLink(reviewId, 'Open the application')), table(list)));
    g.dataset.sendQueueGroup = reviewId;
    return g;
  }));
}

async function loadDay(day, body, offset = 0) {
  try {
    const page = await api(`/api/send-queue/day?day=${encodeURIComponent(day)}&offset=${offset}`);
    const cached = days.get(day) || {items: []};
    const next = {items: offset ? [...cached.items, ...page.items] : page.items, next: page.next, total: page.total};
    days.set(day, next);
    fillDay(day, body);
  } catch (e) { body.replaceChildren(el('p', {className: 'muted', textContent: e.message})); }
}

function fillDay(day, body) {
  const data = days.get(day);
  if (!data) { body.replaceChildren(el('p', {className: 'muted', textContent: 'Loading…'})); loadDay(day, body); return; }
  body.replaceChildren(table(data.items, {withApplication: true}));
  if (data.next != null) {
    const more = el('button', {type: 'button', className: 'nmp-button more', textContent: `Show more (${data.items.length} of ${data.total})`});
    more.addEventListener('click', () => { more.disabled = true; loadDay(day, body, data.next); });
    body.append(more);
  }
}

function renderEarlier(list, keepDays) {
  const host = $('[data-send-queue-earlier]');
  $('[data-send-queue-keep]').textContent = `Sent emails leave this page after ${keepDays || 30} days. They stay in the outreach history and in Gmail Sent.`;
  for (const day of [...days.keys()]) if (!list.some(d => d.day === day && d.count === days.get(day).total)) days.delete(day);
  if (!list.length) { host.replaceChildren(el('p', {className: 'muted', textContent: 'No earlier days.'})); return; }
  host.replaceChildren(...list.map(({day, count}) => {
    const g = folded('day:' + day, `${dayName(day)}: ${count} sent`, body => fillDay(day, body));
    g.dataset.sendQueueDay = day;
    return g;
  }));
}

// force: redraw even if nothing changed (after a button click).
export function render(data, force = false) {
  $('[data-send-queue-error]').textContent = '';
  const checked = $('[data-send-queue-check]');
  if (checked && data.checked?.text) { checked.textContent = data.checked.text; checked.hidden = false; }
  const line = $('[data-send-queue-line]');
  line.textContent = data.enabled ? data.summary.line : 'The background send queue is switched off. Switch on "Background send queue" on the Feature toggles page.';
  for (const b of document.querySelectorAll('[data-send-queue-action]')) b.disabled = !data.enabled;
  const key = JSON.stringify([data.enabled, data.summary, data.open, data.ready, data.today, data.earlier]);
  if (key !== last || force) {
    last = key;
    renderOpen(data.open || []);
    renderReady(data.ready || []);
    renderToday(data.today || []);
    renderEarlier(data.earlier || [], data.keepDays);
    $('[data-send-queue-events]').replaceChildren(...(data.events || []).map(e => el('li', {textContent: `${when(e.at)}: ${e.text}`})));
  }
  schedule(pollDelay(data));
}

function schedule(ms) { clearTimeout(timer); timer = setTimeout(refresh, ms); }

async function refresh() {
  if (document.visibilityState === 'hidden') { schedule(IDLE_POLL_MS); return; }
  try { render(await api('/api/send-queue')); } catch (e) { showError(e); schedule(IDLE_POLL_MS); }
}

if (document.querySelector('[data-send-queue-open]')) {
  for (const b of document.querySelectorAll('[data-send-queue-action]')) {
    const action = b.dataset.sendQueueAction;
    b.addEventListener('click', async () => {
      if (action === 'stop' && !window.confirm('Stop sending and take every waiting email off the send queue? The Outreach queue rows stay, and emails already sent are not affected.')) return;
      b.disabled = true;
      try { render(await api('/api/send-queue/' + action, {}), true); } catch (e) { showError(e); } finally { b.disabled = false; }
    });
  }
  const checkAll = $('[data-send-queue-check-all]');
  checkAll?.addEventListener('click', async () => {
    checkAll.disabled = true;
    try { render(await api('/api/send-queue/check-drafts', {}), true); } catch (e) { showError(e); } finally { checkAll.disabled = false; }
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
  // Approvals from an application's Outreach queue (another tab) refresh this page at once.
  try { new BroadcastChannel('jobapp-send-queue').onmessage = () => refresh(); } catch { /* falls back to the timed refresh */ }
  refresh();
}
