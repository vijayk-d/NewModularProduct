// The background send queue on other pages: a small "Sending 12 of 40" note linking to the Sending page, and on an
// application's Outreach queue the "Approve and queue for sending" button. Only when the send queue is switched on.

// Tells an open Sending page (in any tab) to refresh now rather than at its next 30-second check.
export const CHANNEL = 'jobapp-send-queue';
export function announceChange() { try { const c = new BroadcastChannel(CHANNEL); c.postMessage('changed'); c.close(); } catch { /* older browser: the page refreshes on its own */ } }

async function api(path, body) {
  const response = await fetch(path, body ? {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)} : {cache: 'no-store'});
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(data.error || `The send queue did not answer (HTTP ${response.status}).`);
  return data;
}

export function noteText(summary) {
  if (!summary) return '';
  const active = summary.waiting + summary.sending;
  if (summary.paused && active) return `Sending paused: ${active} waiting`;
  if (summary.reason === 'daily-limit' && active) return `Daily limit reached: ${active} waiting`;
  if (active) return `Sending: ${summary.sentToday} sent today, ${active} waiting`;
  if (summary.held || summary.uncertain || summary.failed) return `Sending needs you: ${summary.held + summary.uncertain + summary.failed} email(s)`;
  return '';
}

export function attachSendQueueNote(doc = document) {
  if (doc.getElementById('send-queue-note') || location.pathname === '/sending') return;
  const note = doc.createElement('a'); note.id = 'send-queue-note'; note.href = '/sending'; note.hidden = true; note.setAttribute('role', 'status');
  Object.assign(note.style, {position: 'fixed', left: '16px', bottom: '16px', zIndex: '2147482999', background: '#eef2ff', border: '1px solid #a5b4fc', borderRadius: '999px',
    padding: '4px 12px', font: '12px/1.4 system-ui,sans-serif', color: '#312e81', textDecoration: 'none'});
  doc.body.append(note);
  let stopped = false;
  async function update() {
    if (stopped || doc.visibilityState === 'hidden') return;
    try {
      const data = await api('/api/send-queue');
      if (!data.enabled) { note.hidden = true; stopped = true; return; }
      const text = noteText(data.summary);
      note.textContent = text; note.hidden = !text; note.title = text ? data.summary.line + ' Open the Sending page.' : '';
    } catch { note.hidden = true; }
  }
  update();
  setInterval(update, 5000);
}

// Beside "Send selected" on an application's Outreach queue. Resolves to the button, or null when the queue is off.
export function attachApproveButton(section, reviewId, doc = document) {
  const existing = section?.querySelector('[data-send-queue-approve]');
  if (!reviewId || !section) return Promise.resolve(null);
  if (existing) return Promise.resolve(existing);
  return api('/api/send-queue').then(data => {
    if (!data.enabled) return null;
    if (section.querySelector('[data-send-queue-approve]')) return section.querySelector('[data-send-queue-approve]');
    const anchor = section.querySelector('[data-queue-action="send-selected"]');
    const button = doc.createElement('button'); button.type = 'button'; button.dataset.sendQueueApprove = ''; button.textContent = 'Approve and queue for sending';
    button.title = 'Choose this application\'s emails once; JobApp sends them in the background, one at a time, while you move on. Nothing is sent until you confirm.';
    const panel = doc.createElement('div'); panel.dataset.sendQueuePanel = ''; panel.hidden = true; panel.style.cssText = 'border:1px solid #a5b4fc;background:#f8faff;border-radius:8px;padding:10px 12px;margin:8px 0';
    if (anchor) anchor.after(' ', button); else section.prepend(button);
    (section.querySelector('.outreach-queue-toolbar') || button).after(panel);
    const open = (b, kind) => async () => {
      b.disabled = true; panel.hidden = false; panel.textContent = kind === 'draft' ? 'Checking which rows can have a Gmail draft…' : 'Checking which emails can be queued…';
      try { showChoice(panel, await api(`/api/send-queue/${kind === 'draft' ? 'draft-preview' : 'preview'}?reviewId=` + encodeURIComponent(reviewId)), reviewId, doc, kind); }
      catch (e) { panel.textContent = e.message; }
      finally { b.disabled = false; }
    };
    button.addEventListener('click', open(button, 'send'));
    // Background drafting: make this application's Gmail drafts while you move on. Nothing is sent.
    if (data.drafting) {
      const drafts = doc.createElement('button'); drafts.type = 'button'; drafts.dataset.sendQueueDrafts = ''; drafts.textContent = 'Queue drafts';
      drafts.title = 'Make this application\'s Gmail drafts in the background, one at a time, while you move on. Nothing is sent; you approve sending after checking them.';
      button.after(' ', drafts);
      drafts.addEventListener('click', open(drafts, 'draft'));
    }
    // From "Approve sending" on the Sending page: open the Approve list straight away.
    try { if (new URLSearchParams(doc.defaultView?.location?.search || '').get('approve') === 'sending') { button.click(); setTimeout(() => panel.scrollIntoView?.({block: 'center'}), 300); } } catch { /* optional */ }
    return button;
  }).catch(() => null);
}

// Automate's Approve step: opens the same Approve list you use by hand. It never queues anything itself.
export async function openApprovePanel(section, reviewId, doc = document) {
  const button = await attachApproveButton(section, reviewId, doc);
  if (!button) return false;
  const panel = section.querySelector('[data-send-queue-panel]');
  if (panel && !panel.hidden && panel.querySelector('[data-send-queue-confirm]')) return true;
  button.click();
  return true;
}

// Whether the background send queue is on (false when it cannot be read).
export async function sendQueueEnabled() {
  try { return (await api('/api/send-queue')).enabled === true; } catch { return false; }
}

// The Approve list (kind 'send') or the Queue drafts list (kind 'draft'): the same list, the same ticks, one confirmation.
function showChoice(panel, preview, reviewId, doc, kind = 'send') {
  const drafting = kind === 'draft';
  panel.replaceChildren();
  panel.dataset.kind = kind;
  const heading = doc.createElement('p'); heading.style.fontWeight = '600';
  heading.textContent = drafting
    ? (preview.items.length ? `Make Gmail drafts for these ${preview.items.length} email(s) in the background? Nothing is sent.` : 'No row of this application needs a Gmail draft now.')
    : (preview.items.length ? `Send these ${preview.items.length} email(s) from ${preview.sendingAccount} in the background?` : 'No email of this application can be queued now.');
  panel.append(heading);
  const list = doc.createElement('ul'); list.style.listStyle = 'none'; list.style.paddingLeft = '0';
  for (const item of preview.items) {
    const li = doc.createElement('li'), label = doc.createElement('label'), box = doc.createElement('input');
    box.type = 'checkbox'; box.checked = true; box.value = item.queueId; box.dataset.sendQueueChoice = '';
    label.append(box, ` ${item.name ? item.name + ' · ' : ''}${item.email}${!drafting && item.mode === 'draft' ? ' (sends its Gmail draft)' : ''}${item.important ? ' · Marked important' : ''}`);
    li.append(label); list.append(li);
  }
  panel.append(list);
  if (preview.skipped.length) {
    const d = doc.createElement('details'), s = doc.createElement('summary'); s.textContent = `${preview.skipped.length} not included`;
    const ul = doc.createElement('ul'); for (const k of preview.skipped) { const li = doc.createElement('li'); li.textContent = `${k.email}: ${k.reason}`; ul.append(li); }
    d.append(s, ul); panel.append(d);
  }
  const status = doc.createElement('p'); status.setAttribute('role', 'status');
  const confirm = doc.createElement('button'); confirm.type = 'button'; confirm.textContent = drafting ? 'Queue drafts' : 'Queue for sending'; confirm.dataset.sendQueueConfirm = ''; confirm.disabled = !preview.items.length;
  const cancel = doc.createElement('button'); cancel.type = 'button'; cancel.textContent = 'Cancel';
  cancel.addEventListener('click', () => { panel.hidden = true; panel.replaceChildren(); });
  confirm.addEventListener('click', async () => {
    const queueIds = [...panel.querySelectorAll('[data-send-queue-choice]:checked')].map(b => b.value);
    if (!queueIds.length) { status.textContent = 'Tick at least one email.'; return; }
    confirm.disabled = true; status.textContent = 'Queueing…';
    try {
      const r = await api(drafting ? '/api/send-queue/queue-drafts' : '/api/send-queue/approve', {reviewId, queueIds, confirmed: true});
      announceChange();
      // Lets Automate's Approve step on this page know your choice was queued for sending.
      if (!drafting) doc.dispatchEvent(new CustomEvent('nmp-send-queue-approved', {detail: {reviewId, added: r.added}}));
      panel.replaceChildren();
      const done = doc.createElement('p'); done.dataset.sendQueueDone = '';
      done.append(drafting
        ? `${r.added} draft(s) queued. JobApp makes them in the background; nothing is sent. Check them in Gmail, then approve sending. `
        : `${r.added} email(s) queued. JobApp sends them in the background; you can move on to the next application. `);
      const link = doc.createElement('a'); link.href = '/sending'; link.textContent = 'Open the Sending page'; done.append(link);
      panel.append(done);
    } catch (e) { status.textContent = e.message; confirm.disabled = false; }
  });
  panel.append(confirm, ' ', cancel, status);
}
