// Automate with the background send queue on. A run now queues its Gmail drafts and finishes (queueDraftsStep,
// docs/drafting-queue-design.md); you approve sending later. Runs started before that end with the Approve step
// (docs/automate-send-queue-design.md): it opens the Approve list and stops. Automate never queues an email for sending.
import {openApprovePanel, sendQueueEnabled, announceChange} from './send-queue-note.js';
import {completeStep, logEvent} from '../../domain/workflow/automation-run.js';

export const APPROVE_REASON = 'Your decision is needed: check the recipients in the Approve list (each has a Gmail draft), untick anyone you do not want, then click Queue for sending. Nothing is sent until you do. To send the drafts yourself instead, End automation.';

let known = null;
// Asked when the page loads. A run started from the form awaits the answer, so a click straight after the page opens
// still queues its drafts when the queue is on (it no longer starts as if the queue were off).
export function watchSendQueue() { known = sendQueueEnabled(); }
export const sendQueueOn = () => known || (known = sendQueueEnabled());

// The Outreach queue loads after the page, so the step waits for it (up to 15 seconds).
async function queueSection(doc, ms = 15000) {
  for (const end = Date.now() + ms; ;) {
    const section = doc.querySelector('[data-queue-action="send-selected"]')?.closest('section');
    if (section || Date.now() > end) return section || null;
    await new Promise(r => setTimeout(r, 250));
  }
}

export async function approveStep({doc, run, reviewId = '', stop}) {
  const section = await queueSection(doc);
  if (!section) return stop('The outreach queue is not on this page. Open the application, then Continue automation.');
  const opened = await openApprovePanel(section, run.reviewId || reviewId, doc);
  if (!opened) return stop('The background send queue is switched off, so there is no Approve list. Send the Gmail drafts yourself, or switch the queue on and Continue automation.');
  try { section.querySelector('[data-send-queue-panel]')?.scrollIntoView({block: 'center'}); } catch { /* scrolling is a courtesy */ }
  return stop(APPROVE_REASON);
}

// Your Queue for sending click, for the run's own application, completes the run.
export function attachApproveCompletion(doc, automation, {now = () => Date.now()} = {}) {
  if (doc.__automationApproveListener) return;
  doc.__automationApproveListener = true;
  doc.addEventListener('nmp-send-queue-approved', event => {
    const run = automation.read(), detail = event.detail || {};
    if (!run || run.step !== 'approve' || (run.reviewId && detail.reviewId !== run.reviewId)) return;
    const added = Number(detail.added) || 0;
    automation.write(logEvent(completeStep(run, 'approve', {now: now(), queued: added}), {kind: 'info', text: `${added} email(s) queued for sending`}, now()));
  });
}

// The drafts step of a run started with the queue on: it queues this application's Gmail drafts and the run finishes.
// Drafts only; nothing is sent. You check the drafts in Gmail and approve sending later (docs/drafting-queue-design.md).
export async function queueDraftsStep({run, reviewId = '', api, stop, ask, done, limit = 10}) {
  const id = run.reviewId || reviewId;
  if (!id) return stop('This application is not saved yet, so its drafts cannot be queued. Save it, then Continue automation.');
  let preview;
  try { preview = await api('/api/send-queue/draft-preview?reviewId=' + encodeURIComponent(id)); }
  catch (e) { return stop(e.message + ' No draft was queued.'); }
  if (!preview.items.length) {
    const handled = preview.skipped.filter(s => /Already has a Gmail draft|Already sent|Already in the send queue/.test(s.reason)).length;
    if (handled) return done(run, 'draft', {draftsQueued: 0, warning: 'Every row already had a Gmail draft, was sent or was already queued.'});
    return stop('No queue row of this application can have a Gmail draft' + (preview.skipped[0] ? ` (${preview.skipped[0].email}: ${preview.skipped[0].reason})` : '') + '. Check the outreach queue, then Continue automation. Nothing was sent.');
  }
  if (preview.items.length > limit && run.acknowledged !== 'draft') return ask(`this application has ${preview.items.length} rows to draft, more than ${limit}. Remove the rows you do not want from the outreach queue, or continue to queue them all.`);
  let r;
  try { r = await api('/api/send-queue/queue-drafts', {reviewId: id, queueIds: preview.items.map(i => i.queueId), confirmed: true}); }
  catch (e) { return stop(e.message + ' No draft was queued. Continue automation tries again.'); }
  announceChange();
  return done(run, 'draft', {draftsQueued: r.added});
}

export function finishedText(run) {
  if (run?.draftsQueued != null) return `Automation complete: ${run.draftsQueued} Gmail draft(s) queued. JobApp makes them in the background and sends nothing. Check them in Gmail, then approve sending (Sending and drafting page). You can start the next application.`;
  return run?.queued != null
    ? `Automation complete: ${run.queued} email(s) queued for sending. The Sending page shows their progress; you can start the next application.`
    : 'Automation complete: every email is a Gmail draft. Nothing was sent.';
}
