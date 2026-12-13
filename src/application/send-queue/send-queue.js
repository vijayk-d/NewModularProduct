// Background send queue. You approve an application's emails once; JobApp sends them one at a time, in order, while you
// work on the next application. Each email goes through the same prepare + commit as a single Send (sender check, polish
// gate, duplicate ledger, Sent-in-Gmail check). No retries: a failed or uncertain email pauses the queue. An email whose
// content, recipient, sender or mode changed after approval is held for re-approval and never sent as changed.
import {nextItem, canSend, approvalMismatch, outcomeOf, recoverAfterRestart, summary, localDay, ACTIVE, DEFAULT_DAILY_LIMIT, DEFAULT_GAP_MS, SENT_KEEP_DAYS, DAY_PAGE} from '../../domain/send-queue/send-queue-rules.js';

const queueError = (message, statusCode = 409, code = 'SEND_QUEUE') => Object.assign(new Error(message), {statusCode, code});

export function createSendQueue({store, sends, getItem, listForReview, assertPolished = () => {}, version, reviewFor = () => null, enabled = () => true,
  clock = () => Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms)), gapMs = DEFAULT_GAP_MS, dailyLimit = () => DEFAULT_DAILY_LIMIT,
  timeZone = 'Europe/London', later = (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; }, log = () => {}}) {
  let running = null, waitTimer = null, tidiedAt = 0;
  const view = i => ({id: i.id, queueId: i.queueId, reviewId: i.reviewId, state: i.state, message: i.message, email: i.email, fullName: i.fullName,
    subject: i.subject, jobTitle: i.jobTitle, organisation: i.organisation, approvedAt: i.approvedAt, sentAt: i.sentAt, updatedAt: i.updatedAt});
  const sentDay = i => localDay(i.sentAt || i.updatedAt, timeZone);
  // Sent emails older than 30 days leave the queue (at most once an hour); the outreach history and Gmail keep them.
  function tidy() {
    const now = clock();
    if (now - tidiedAt < 3600e3) return;
    tidiedAt = now;
    try { store.clearSentBefore(now - SENT_KEEP_DAYS * 86400e3); } catch { /* tidy-up is best effort; nothing is sent or lost */ }
  }

  // What the email looks like now, in the terms the approval was given.
  function current(queueId) {
    const item = getItem(queueId);
    if (!item) return null;
    const account = String(sends.getStatus()?.configuredMailbox || '');
    const e = sends.eligibility(item, account);
    return {item, email: item.email, version: version(item), mode: e?.eligible ? e.mode : 'ineligible', reason: e?.eligible ? '' : e?.reason || 'Not eligible for sending.', account};
  }

  function details(item, reviewId) {
    const form = reviewFor(reviewId)?.formData || {};
    return {email: item.email, fullName: [item.firstname, item.lastname].filter(Boolean).join(' ') || item.fullName || '', subject: String(item.subject || '').slice(0, 200),
      jobTitle: String(form.jobTitle || '').slice(0, 120), organisation: String(form.organisationName || '').slice(0, 120)};
  }

  function preview(reviewId) {
    if (!enabled()) throw queueError('Switch on "Background send queue" on the Feature toggles page first.', 403, 'SEND_QUEUE_OFF');
    const status = sends.getStatus();
    if (!status?.sendingEnabled) throw queueError(status?.reason || 'Sending is switched off.', 403, 'SEND_DISABLED');
    const active = store.activeQueueIds(), items = [], skipped = [];
    for (const row of listForReview(reviewId)) {
      const c = current(row.id);
      const name = [row.firstname, row.lastname].filter(Boolean).join(' ');
      if (active.has(row.id)) skipped.push({queueId: row.id, email: row.email, reason: 'Already in the send queue.'});
      else if (!c || !['new', 'draft'].includes(c.mode)) skipped.push({queueId: row.id, email: row.email, reason: c?.mode === 'repeat' ? 'Already sent; use Send again on the row if you mean it.' : c?.reason || 'Not eligible.'});
      else {
        try { assertPolished(row.id); } catch (e) { skipped.push({queueId: row.id, email: row.email, reason: e.message}); continue; }
        items.push({queueId: row.id, email: row.email, name, mode: c.mode, subject: String(row.subject || '').slice(0, 200)});
      }
    }
    return {sendingAccount: status.configuredMailbox, items, skipped};
  }

  async function sendOne(entry) {
    const {id, queueId, approval} = entry;
    store.update(id, {state: 'sending', message: 'Sending…'});
    const hold = message => { store.update(id, {state: 'held', message}); return 'held'; };
    const stop = (state, message) => { store.update(id, {state, message}); store.setPaused(true, `${approval.recipient}: ${message}`); return state; };
    if (!sends.getStatus()?.sendingEnabled) return stop('failed', 'Sending is switched off. Nothing was sent.');
    try { assertPolished(queueId); } catch (e) { return stop('failed', `${e.message} Nothing was sent.`); }
    const mismatch = approvalMismatch(approval, current(queueId));
    if (mismatch) return hold(`${mismatch} Nothing was sent. Approve it again on the Sending page if it is right.`);
    let prepared;
    try { prepared = await sends.prepare({queueId}); }
    catch (e) { return stop('failed', `Not sent: ${e.message}`); }
    if (prepared.mode !== approval.mode || String(prepared.recipient || '').toLowerCase() !== String(approval.recipient).toLowerCase()) {
      try { sends.cancel({ticket: prepared.ticket}); } catch { /* expired already */ }
      return hold('The prepared email no longer matches the approval. Nothing was sent.');
    }
    let result, error;
    try { result = await sends.commit({ticket: prepared.ticket, confirmed: true, repeatApproved: false}); } catch (e) { error = e; }
    const o = outcomeOf(result, error);
    log('[SEND_QUEUE] ' + JSON.stringify({state: o.state, messageId: o.messageId || null}));
    store.update(id, {state: o.state, message: o.message, messageId: o.messageId || null, sentAt: o.state === 'sent' ? clock() : null});
    if (o.pause) store.setPaused(true, `${approval.recipient}: ${o.message}`);
    return o.state;
  }

  // One worker at a time. It stops when the queue is paused, empty, or at the daily limit (then checks again later).
  function kick() {
    if (running) return running;
    running = (async () => {
      await null; // let `running` be set before the loop can finish (a paused queue ends at once)
      try {
        for (;;) {
          const state = canSend({items: store.list(), paused: store.paused() || !enabled(), dailyLimit: dailyLimit(), now: clock(), timeZone});
          if (!state.ok) {
            if (state.reason === 'daily-limit' && !waitTimer) waitTimer = later(() => { waitTimer = null; kick(); }, 15 * 60 * 1000);
            break;
          }
          await sendOne(nextItem(store.list()));
          if (store.paused()) break;
          await sleep(gapMs);
        }
      } catch (e) {
        try { store.setPaused(true, `The send queue stopped unexpectedly (${e?.code || e?.name || 'error'}). Check the Sending page.`); } catch { /* store unavailable */ }
      } finally { running = null; }
    })();
    return running;
  }

  // Start-up: an email left "sending" has an unknown result; everything waiting waits for Resume.
  const recovered = recoverAfterRestart(store.list());
  for (const r of recovered) store.update(r.id, {state: r.state, message: r.message});
  if (recovered.length || (store.list().some(i => i.state === 'waiting') && !store.paused())) store.setPaused(true, recovered.length ? 'JobApp restarted while an email was being sent. Check it, then Resume.' : 'JobApp restarted. Press Resume to continue sending.');

  const editable = id => {
    const item = store.get(id);
    if (!item) throw queueError('That email is no longer in the send queue.', 404);
    if (item.state === 'sending') throw queueError('That email is being sent now; wait a moment.');
    return item;
  };

  return {
    preview,
    approve({reviewId, queueIds, confirmed} = {}) {
      if (confirmed !== true) throw queueError('Confirm the recipients before they are queued for sending.', 400);
      if (!Array.isArray(queueIds) || !queueIds.length) throw queueError('Choose at least one email to queue.', 400);
      const available = new Map(preview(reviewId).items.map(i => [i.queueId, i]));
      const chosen = [...new Set(queueIds)].map(id => {
        if (!available.has(id)) throw queueError('An email changed or became ineligible after you opened the list. Nothing was queued; open the list again.');
        const c = current(id);
        return {queueId: id, reviewId, approval: {version: c.version, mode: c.mode, account: c.account, recipient: c.email}, details: details(c.item, reviewId)};
      });
      const added = store.add(chosen);
      kick();
      return {added: added.length, status: this.status()};
    },
    // The Sending page: everything not yet sent (with what needs you first), today's sent emails, and a count per earlier day.
    status() {
      tidy();
      const items = store.list(), now = clock(), today = localDay(now, timeZone);
      const sent = items.filter(i => i.state === 'sent'), earlier = new Map();
      for (const i of sent) { const d = sentDay(i); if (d !== today) earlier.set(d, (earlier.get(d) || 0) + 1); }
      return {enabled: Boolean(enabled()), summary: summary(items, {paused: store.paused(), pauseReason: store.pauseReason(), dailyLimit: dailyLimit(), now, timeZone}),
        open: items.filter(i => i.state !== 'sent').map(view),
        today: sent.filter(i => sentDay(i) === today).map(view),
        earlier: [...earlier].sort((a, b) => b[0].localeCompare(a[0])).map(([day, count]) => ({day, count})),
        keepDays: SENT_KEEP_DAYS, events: store.events(30)};
    },
    // One earlier day's sent emails, 50 at a time, newest first.
    day({day, offset = 0} = {}) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || ''))) throw queueError('Choose a day as YYYY-MM-DD.', 400);
      const start = Math.max(0, Math.floor(Number(offset) || 0));
      const list = store.list().filter(i => i.state === 'sent' && sentDay(i) === day).sort((a, b) => (b.sentAt || 0) - (a.sentAt || 0));
      return {day, total: list.length, items: list.slice(start, start + DAY_PAGE).map(view), next: start + DAY_PAGE < list.length ? start + DAY_PAGE : null};
    },
    pause() { store.setPaused(true, 'Paused by you.'); return this.status(); },
    resume() {
      if (!enabled()) throw queueError('Switch on "Background send queue" on the Feature toggles page first.', 403, 'SEND_QUEUE_OFF');
      store.setPaused(false); kick(); return this.status();
    },
    stop() {
      store.setPaused(true, 'Stopped by you; the waiting emails were taken off the send queue.');
      for (const i of store.list()) if (i.state === 'waiting') store.remove(i.id);
      return this.status();
    },
    remove({id} = {}) { editable(id); store.remove(id); return this.status(); },
    reapprove({id, confirmed} = {}) {
      if (confirmed !== true) throw queueError('Confirm the re-approval.', 400);
      const item = editable(id);
      if (item.state !== 'held') throw queueError('Only an email held for re-approval can be approved again.');
      const c = current(item.queueId);
      if (!c || !['new', 'draft'].includes(c.mode)) throw queueError(`It cannot be sent from the queue now: ${c?.mode === 'repeat' ? 'it was already sent.' : c?.reason || 'the row no longer exists.'}`);
      assertPolished(item.queueId);
      store.update(id, {state: 'waiting', message: 'Approved again.', approval: {version: c.version, mode: c.mode, account: c.account, recipient: c.email}});
      kick();
      return this.status();
    },
    kick,
    active: () => store.list().filter(i => ACTIVE.includes(i.state)).length
  };
}
