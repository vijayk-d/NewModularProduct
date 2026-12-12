// The Sending page: every approved email by application, its state, and Pause / Resume / Stop / Remove / Approve again.
const LABELS = {waiting: 'Waiting', sending: 'Sending', sent: 'Sent', held: 'Held for re-approval', failed: 'Not sent', uncertain: 'Check Gmail Sent'};
const $ = s => document.querySelector(s);
const when = ms => ms ? new Date(ms).toLocaleString('en-GB', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}) : '';

async function api(path, body) {
  const response = await fetch(path, body ? {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)} : {cache: 'no-store'});
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(data.error || `The send queue did not answer (HTTP ${response.status}).`);
  return data;
}

function cell(tr, content) { const td = tr.insertCell(); if (content instanceof Node) td.append(content); else td.textContent = content ?? ''; return td; }

function button(label, action, title = '') {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = label; if (title) b.title = title;
  b.addEventListener('click', async () => { b.disabled = true; try { render(await action()); } catch (e) { $('[data-send-queue-error]').textContent = e.message; } finally { b.disabled = false; } });
  return b;
}

export function render(data) {
  $('[data-send-queue-error]').textContent = '';
  const line = $('[data-send-queue-line]');
  if (!data.enabled) { line.textContent = 'The background send queue is switched off. Switch on "Background send queue" on the Feature toggles page.'; }
  else line.textContent = data.summary.line;
  for (const b of document.querySelectorAll('[data-send-queue-action]')) b.disabled = !data.enabled;
  const groups = new Map();
  for (const item of [...data.items].reverse()) {
    const key = item.reviewId;
    if (!groups.has(key)) groups.set(key, {title: [item.organisation, item.jobTitle].filter(Boolean).join(' – ') || 'Application', reviewId: key, items: []});
    groups.get(key).items.push(item);
  }
  const host = $('[data-send-queue-groups]');
  host.replaceChildren();
  if (!groups.size) { const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'No emails have been approved for sending yet. Use "Approve and queue for sending" in an application\'s Outreach queue.'; host.append(p); }
  for (const g of groups.values()) {
    const section = document.createElement('section'); section.dataset.sendQueueGroup = g.reviewId;
    const h = document.createElement('h2'); const a = document.createElement('a'); a.href = '/applications/' + encodeURIComponent(g.reviewId); a.textContent = g.title; h.append(a);
    const counts = Object.entries(LABELS).map(([s, l]) => [l, g.items.filter(i => i.state === s).length]).filter(([, n]) => n).map(([l, n]) => `${n} ${l.toLowerCase()}`).join(', ');
    const note = document.createElement('p'); note.className = 'muted'; note.textContent = counts;
    const table = document.createElement('table'); const head = table.createTHead().insertRow();
    for (const t of ['Recipient', 'Subject', 'State', 'Details', 'Time', '']) { const th = document.createElement('th'); th.textContent = t; head.append(th); }
    const body = table.createTBody();
    for (const i of g.items) {
      const tr = body.insertRow(); tr.dataset.sendQueueItem = i.id; tr.dataset.state = i.state;
      cell(tr, [i.fullName, i.email].filter(Boolean).join(' · '));
      cell(tr, i.subject);
      const s = document.createElement('span'); s.className = 'state s-' + i.state; s.textContent = LABELS[i.state] || i.state; cell(tr, s);
      cell(tr, i.message);
      cell(tr, when(i.sentAt || i.updatedAt));
      const actions = cell(tr, '');
      if (i.state === 'held') actions.append(button('Approve again', () => api('/api/send-queue/reapprove', {id: i.id, confirmed: true}), 'Send it as it is now'), ' ');
      if (i.state !== 'sending' && i.state !== 'sent') actions.append(button('Remove', () => api('/api/send-queue/remove', {id: i.id}), 'Take it off the send queue; the Outreach queue row stays'));
    }
    section.append(h, note, table);
    host.append(section);
  }
  const events = $('[data-send-queue-events]');
  events.replaceChildren(...(data.events || []).map(e => { const li = document.createElement('li'); li.textContent = `${when(e.at)}: ${e.text}`; return li; }));
}

async function refresh() {
  try { render(await api('/api/send-queue')); } catch (e) { $('[data-send-queue-error]').textContent = e.message; }
}

if (document.querySelector('[data-send-queue-groups]')) {
  for (const b of document.querySelectorAll('[data-send-queue-action]')) {
    const action = b.dataset.sendQueueAction;
    b.addEventListener('click', async () => {
      if (action === 'stop' && !window.confirm('Stop sending and take every waiting email off the send queue? The Outreach queue rows stay, and emails already sent are not affected.')) return;
      b.disabled = true;
      try { render(await api('/api/send-queue/' + action, {})); } catch (e) { $('[data-send-queue-error]').textContent = e.message; } finally { b.disabled = false; }
    });
  }
  refresh();
  setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 2000);
}
