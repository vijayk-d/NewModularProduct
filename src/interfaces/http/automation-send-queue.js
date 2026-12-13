// Automate's Approve step, for runs started while the background send queue is on (docs/automate-send-queue-design.md).
// After the Gmail drafts it opens the same Approve list you use by hand and stops. You check the recipients and click
// Queue for sending; that click is your send decision. Automate never queues or sends anything itself.
import {openApprovePanel, sendQueueEnabled} from './send-queue-note.js';
import {completeStep, logEvent} from '../../domain/workflow/automation-run.js';

export const APPROVE_REASON = 'Your decision is needed: check the recipients in the Approve list (each has a Gmail draft), untick anyone you do not want, then click Queue for sending. Nothing is sent until you do. To send the drafts yourself instead, End automation.';

let known = false;
// Read when the page loads, so a run started from the form knows whether it ends with the Approve step.
export function watchSendQueue() { sendQueueEnabled().then(on => { known = on; }); }
export const sendQueueOn = () => known;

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

export function finishedText(run) {
  return run?.queued != null
    ? `Automation complete: ${run.queued} email(s) queued for sending. The Sending page shows their progress; you can start the next application.`
    : 'Automation complete: every email is a Gmail draft. Nothing was sent.';
}
