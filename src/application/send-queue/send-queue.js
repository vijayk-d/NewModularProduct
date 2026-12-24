// Background send queue. You approve an application's emails once; JobApp sends them one at a time, in order, while you
// work on the next application. Each email goes through the same prepare + commit as a single Send (sender check, polish
// gate, duplicate ledger, Sent-in-Gmail check). No retries: a failed or uncertain email pauses the queue. An email whose
// content, recipient, sender or mode changed after approval is held for re-approval and never sent as changed.
// The same queue makes Gmail drafts in the background (kind 'draft', docs/drafting-queue-design.md) through the same
// draftOne as Draft selected. A draft item never sends; sending a drafted row is a separate approval by you.
import {nextItem, canSend, approvalMismatch, outcomeOf, draftMismatch, draftOutcomeOf, recoverAfterRestart, summary, localDay, kindOf,
  ACTIVE, DONE, DEFAULT_DAILY_LIMIT, DEFAULT_GAP_MS, SENT_KEEP_DAYS, DAY_PAGE} from '../../domain/send-queue/send-queue-rules.js';

const queueError = (message, statusCode = 409, code = 'SEND_QUEUE') => Object.assign(new Error(message), {statusCode, code});
const OFF = 'Switch on "Background send queue" on the Feature toggles page first.';

export function createSendQueue({store, sends, drafts = null, getItem, listForReview, assertPolished = () => {}, version, reviewFor = () => null, hasReview = () => true, importanceFor = () => '', enabled = () => true,
  clock = () => Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms)), gapMs = DEFAULT_GAP_MS, dailyLimit = () => DEFAULT_DAILY_LIMIT,
  timeZone = 'Europe/London', later = (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; }, log = () => {}}) {
  let running = null, waitTimer = null, tidiedAt = 0;
  const view = i => ({id: i.id, kind: kindOf(i), queueId: i.queueId, reviewId: i.reviewId, state: i.state, message: i.message, email: i.email, fullName: i.fullName,
    subject: i.subject, jobTitle: i.jobTitle, organisation: i.organisation, approvedAt: i.approvedAt, sentAt: i.sentAt, updatedAt: i.updatedAt,
    goneFromGmail: Boolean(i.approval?.goneFromGmail)});
  const sentDay = i => localDay(i.sentAt || i.updatedAt, timeZone);
  // Sent emails and made drafts older than 30 days leave the queue (at most once an hour); Gmail and the history keep them.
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

  function details(item, reviewId, kind = 'send') {
    const form = reviewFor(reviewId)?.formData || {};
    return {kind, email: item.email, fullName: [item.firstname, item.lastname].filter(Boolean).join(' ') || item.fullName || '', subject: String(item.subject || '').slice(0, 200),
      jobTitle: String(form.jobTitle || '').slice(0, 120), organisation: String(form.organisationName || '').slice(0, 120)};
  }

  function preview(reviewId) {
    if (!enabled()) throw queueError(OFF, 403, 'SEND_QUEUE_OFF');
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
        items.push({queueId: row.id, email: row.email, name, mode: c.mode, subject: String(row.subject || '').slice(0, 200), important: importanceFor(row) === 'high'});
      }
    }
    return {sendingAccount: status.configuredMailbox, items, skipped};
  }

  // The rows of an application that can have a Gmail draft made: new rows, not already queued, with the letter polished.
  function draftPreview(reviewId) {
    if (!enabled()) throw queueError(OFF, 403, 'SEND_QUEUE_OFF');
    if (!drafts) throw queueError('Background drafting is unavailable in this configuration.', 503);
    const status = drafts.getStatus();
    if (!status?.draftCreationEnabled) throw queueError('Gmail draft creation is switched off. Switch it on, then try again.', 403, 'GMAIL_DRAFT_DISABLED');
    const active = store.activeQueueIds(), items = [], skipped = [];
    for (const row of listForReview(reviewId)) {
      const name = [row.firstname, row.lastname].filter(Boolean).join(' ');
      if (active.has(row.id)) skipped.push({queueId: row.id, email: row.email, reason: 'Already in the send queue.'});
      else if (row.status !== 'new') skipped.push({queueId: row.id, email: row.email, reason: row.status === 'drafted' ? 'Already has a Gmail draft.' : row.status === 'sent' ? 'Already sent.' : `The row is ${row.status}.`});
      else {
        try { assertPolished(row.id); } catch (e) { skipped.push({queueId: row.id, email: row.email, reason: e.message}); continue; }
        items.push({queueId: row.id, email: row.email, name, mode: 'draft', subject: String(row.subject || '').slice(0, 200), important: importanceFor(row) === 'high'});
      }
    }
    return {sendingAccount: status.configuredMailbox || '', items, skipped};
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
    catch (e) {
      // You sent the draft from Gmail yourself and it is now recorded as sent: the item is done and the queue carries on.
      // It is marked sentFromGmail so it does not count towards JobApp's daily sending limit.
      if (e?.code === 'SENT_IN_GMAIL' && e.recorded === true) {
        log('[SEND_QUEUE] ' + JSON.stringify({kind: 'send', state: 'sent', sentFromGmail: true, messageId: e.messageId || null}));
        store.update(id, {state: 'sent', message: 'Sent from Gmail by you: recorded as sent, nothing sent again.', messageId: e.messageId || null,
          approval: {...approval, sentFromGmail: true}, sentAt: clock()});
        return 'sent';
      }
      return stop('failed', `Not sent: ${e.message}`);
    }
    if (prepared.mode !== approval.mode || String(prepared.recipient || '').toLowerCase() !== String(approval.recipient).toLowerCase()) {
      try { sends.cancel({ticket: prepared.ticket}); } catch { /* expired already */ }
      return hold('The prepared email no longer matches the approval. Nothing was sent.');
    }
    let result, error;
    try { result = await sends.commit({ticket: prepared.ticket, confirmed: true, repeatApproved: false}); } catch (e) { error = e; }
    const o = outcomeOf(result, error);
    log('[SEND_QUEUE] ' + JSON.stringify({kind: 'send', state: o.state, messageId: o.messageId || null}));
    store.update(id, {state: o.state, message: o.message, messageId: o.messageId || null, sentAt: o.state === 'sent' ? clock() : null});
    if (o.pause) store.setPaused(true, `${approval.recipient}: ${o.message}`);
    return o.state;
  }

  // A draft item: the same draftOne as Draft selected. It never sends.
  async function draftOne(entry) {
    const {id, queueId, approval} = entry;
    store.update(id, {state: 'drafting', message: 'Making the Gmail draft…'});
    const hold = message => { store.update(id, {state: 'held', message}); return 'held'; };
    const stop = (state, message) => { store.update(id, {state, message}); store.setPaused(true, `${approval.recipient}: ${message}`); return state; };
    if (!drafts || !drafts.getStatus()?.draftCreationEnabled) return stop('failed', 'Gmail draft creation is switched off. No draft was made.');
    try { assertPolished(queueId); } catch (e) { return stop('failed', `${e.message} No draft was made.`); }
    const row = getItem(queueId);
    if (row?.status === 'drafted') { store.update(id, {state: 'drafted', message: 'It already had a Gmail draft; no new draft was made.'}); return 'drafted'; }
    const mismatch = draftMismatch(approval, row ? {email: row.email, version: version(row)} : null);
    if (mismatch) return hold(`${mismatch} No draft was made. Approve it again on the Sending page if it is right.`);
    if (row.status !== 'new') return hold(`The row is ${row.status}, so no draft was made.`);
    let result, error;
    try { result = await drafts.draftOne({queueId, confirmed: true}); } catch (e) { error = e; }
    const o = draftOutcomeOf(result, error);
    log('[SEND_QUEUE] ' + JSON.stringify({kind: 'draft', state: o.state, draftId: result?.draftId || null}));
    store.update(id, {state: o.state, message: o.message, sentAt: o.state === 'drafted' ? clock() : null});
    if (o.pause) store.setPaused(true, `${approval.recipient}: ${o.message}`);
    return o.state;
  }

  // One worker at a time, drafts and sends in approval order. It stops when the queue is paused or empty; at the daily
  // sending limit, drafts still go and sends wait (checked again later).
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
          await (kindOf(state.next) === 'draft' ? draftOne(state.next) : sendOne(state.next));
          if (store.paused()) break;
          await sleep(gapMs);
        }
      } catch (e) {
        try { store.setPaused(true, `The send queue stopped unexpectedly (${e?.code || e?.name || 'error'}). Check the Sending page.`); } catch { /* store unavailable */ }
      } finally { running = null; }
    })();
    return running;
  }

  // Start-up: an item left "sending" or "drafting" has an unknown result; everything waiting waits for Resume.
  const recovered = recoverAfterRestart(store.list());
  for (const r of recovered) store.update(r.id, {state: r.state, message: r.message});
  if (recovered.length || (store.list().some(i => i.state === 'waiting') && !store.paused())) store.setPaused(true, recovered.length ? 'JobApp restarted while an email was being sent or drafted. Check it, then Resume.' : 'JobApp restarted. Press Resume to continue.');

  const editable = id => {
    const item = store.get(id);
    if (!item) throw queueError('That email is no longer in the send queue.', 404);
    if (['sending', 'drafting'].includes(item.state)) throw queueError('That email is being worked on now; wait a moment.');
    return item;
  };

  // Applications whose queued drafts are all made and still waiting for your send decision.
  function readyDrafts(items) {
    const active = store.activeQueueIds(), groups = new Map();
    const stillDrafting = new Set(items.filter(i => kindOf(i) === 'draft' && ['waiting', 'drafting'].includes(i.state)).map(i => i.reviewId));
    for (const i of items) {
      if (kindOf(i) !== 'draft' || i.state !== 'drafted' || stillDrafting.has(i.reviewId) || active.has(i.queueId)) continue;
      if (getItem(i.queueId)?.status !== 'drafted') continue; // sent or removed since
      // A deleted application keeps its queue and history, but has no page to approve sending on.
      if (!groups.has(i.reviewId)) groups.set(i.reviewId, {reviewId: i.reviewId, organisation: i.organisation, jobTitle: i.jobTitle, count: 0, items: [],
        applicationDeleted: !hasReview(i.reviewId)});
      const g = groups.get(i.reviewId); g.count++; g.items.push(view(i)); // each draft, for the page's folded list
    }
    return [...groups.values()];
  }

  return {
    preview,
    draftPreview,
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
    // Queue Gmail drafts for the chosen rows. Nothing is sent.
    queueDrafts({reviewId, queueIds, confirmed} = {}) {
      if (confirmed !== true) throw queueError('Confirm the recipients before their drafts are queued.', 400);
      if (!Array.isArray(queueIds) || !queueIds.length) throw queueError('Choose at least one email to draft.', 400);
      const available = new Set(draftPreview(reviewId).items.map(i => i.queueId));
      const chosen = [...new Set(queueIds)].map(id => {
        if (!available.has(id)) throw queueError('A row changed or already has a draft since you opened the list. Nothing was queued; open the list again.');
        const row = getItem(id);
        return {queueId: id, reviewId, approval: {kind: 'draft', version: version(row), recipient: row.email}, details: details(row, reviewId, 'draft')};
      });
      const added = store.add(chosen);
      kick();
      return {added: added.length, status: this.status()};
    },
    // The Sending page: everything not yet done (what needs you first), drafts ready to check, today's sent emails,
    // and a count per earlier day.
    status() {
      tidy();
      const items = store.list(), now = clock(), today = localDay(now, timeZone);
      const sent = items.filter(i => i.state === 'sent'), earlier = new Map();
      for (const i of sent) { const d = sentDay(i); if (d !== today) earlier.set(d, (earlier.get(d) || 0) + 1); }
      return {enabled: Boolean(enabled()), drafting: Boolean(drafts), summary: summary(items, {paused: store.paused(), pauseReason: store.pauseReason(), dailyLimit: dailyLimit(), now, timeZone}),
        open: items.filter(i => !DONE.includes(i.state)).map(view),
        ready: readyDrafts(items),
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
      if (!enabled()) throw queueError(OFF, 403, 'SEND_QUEUE_OFF');
      store.setPaused(false); kick(); return this.status();
    },
    stop() {
      store.setPaused(true, 'Stopped by you; the waiting emails and drafts were taken off the queue.');
      for (const i of store.list()) if (i.state === 'waiting') store.remove(i.id);
      return this.status();
    },
    remove({id} = {}) { editable(id); store.remove(id); return this.status(); },
    // Your click puts a "Not sent" item (nothing reached Gmail) back to Waiting, with the same approval: the send-time
    // checks run again. The queue stays paused until you press Resume. "Check Gmail Sent" items are never tried again.
    tryAgain({id, confirmed} = {}) {
      if (confirmed !== true) throw queueError('Confirm that you want to try again.', 400);
      const item = editable(id);
      if (item.state !== 'failed') throw queueError(item.state === 'uncertain'
        ? 'Its result is unknown, so it cannot be tried again. Check Gmail first.'
        : 'Only an email or draft that was not sent can be tried again.');
      store.update(id, {state: 'waiting', message: 'Waiting to try again. Press Resume to start.'});
      return this.status();
    },
    reapprove({id, confirmed} = {}) {
      if (confirmed !== true) throw queueError('Confirm the re-approval.', 400);
      const item = editable(id);
      if (item.state !== 'held') throw queueError('Only an email held for re-approval can be approved again.');
      if (kindOf(item) === 'draft') {
        const row = getItem(item.queueId);
        if (!row || row.status !== 'new') throw queueError(`No draft can be made for it now: ${row ? `the row is ${row.status}.` : 'the row no longer exists.'}`);
        assertPolished(item.queueId);
        store.update(id, {state: 'waiting', message: 'Approved again.', approval: {kind: 'draft', version: version(row), recipient: row.email}});
      } else {
        const c = current(item.queueId);
        if (!c || !['new', 'draft'].includes(c.mode)) throw queueError(`It cannot be sent from the queue now: ${c?.mode === 'repeat' ? 'it was already sent.' : c?.reason || 'the row no longer exists.'}`);
        assertPolished(item.queueId);
        store.update(id, {state: 'waiting', message: 'Approved again.', approval: {version: c.version, mode: c.mode, account: c.account, recipient: c.email}});
      }
      kick();
      return this.status();
    },
    kick,
    active: () => store.list().filter(i => ACTIVE.includes(i.state)).length
  };
}
