// Background send queue: rules only. Emails you approved per application are sent one at a time, in order, by JobApp.
// The same queue also makes Gmail drafts in the background (items of kind 'draft'); a draft item never sends.
// Nothing is retried: a failed or uncertain item pauses the queue. Content changed after approval is held, never used.
// Pure: time is passed in. Design: docs/outreach-targeting-and-send-queue-design.md, docs/drafting-queue-design.md.

export const STATES = Object.freeze(['waiting', 'sending', 'sent', 'drafting', 'drafted', 'held', 'failed', 'uncertain']);
export const ACTIVE = Object.freeze(['waiting', 'sending', 'drafting', 'held']);
export const DONE = Object.freeze(['sent', 'drafted']);
// An item without a kind (every item queued before drafting existed) is a send.
export const kindOf = item => item?.kind === 'draft' ? 'draft' : 'send';
export const DEFAULT_DAILY_LIMIT = 100;
export const DEFAULT_GAP_MS = 3000;
// Sent emails stay on the Sending page this long; earlier days load this many at a time.
export const SENT_KEEP_DAYS = 30;
export const DAY_PAGE = 50;

export const LABELS = Object.freeze({waiting: 'Waiting', sending: 'Sending', sent: 'Sent', drafting: 'Drafting', drafted: 'Draft made', held: 'Held for re-approval', failed: 'Not sent', uncertain: 'Check Gmail Sent'});
export function labelFor(item) {
  if (kindOf(item) === 'draft' && item.state === 'failed') return 'Draft not made';
  if (kindOf(item) === 'draft' && item.state === 'uncertain') return 'Check Gmail Drafts';
  return LABELS[item.state] || item.state;
}

// The next item: the waiting one approved first. When today's sending limit is reached, drafts still go (in order).
export function nextItem(items, {sendsBlocked = false} = {}) {
  return items.filter(i => i.state === 'waiting' && (!sendsBlocked || kindOf(i) === 'draft')).sort((a, b) => a.position - b.position)[0] || null;
}

export function localDay(ms, timeZone = 'Europe/London') {
  return new Intl.DateTimeFormat('en-CA', {timeZone, year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(ms));
}

export function sentToday(items, now, timeZone) {
  const today = localDay(now, timeZone);
  // An email you sent from Gmail yourself (approval.sentFromGmail) is not one of JobApp's sends.
  return items.filter(i => i.state === 'sent' && i.sentAt && !i.approval?.sentFromGmail && localDay(i.sentAt, timeZone) === today).length;
}

// Whether the worker may send now, and if not, why (shown on the Sending page).
export function canSend({items, paused, dailyLimit = DEFAULT_DAILY_LIMIT, now, timeZone}) {
  if (paused) return {ok: false, reason: 'paused', next: null};
  if (!nextItem(items)) return {ok: false, reason: 'empty', next: null};
  const next = nextItem(items, {sendsBlocked: sentToday(items, now, timeZone) >= dailyLimit});
  if (!next) return {ok: false, reason: 'daily-limit', next: null};
  return {ok: true, reason: '', next};
}

// A queued draft is bound to the row as you queued it: the same recipient and message version.
export function draftMismatch(approval, current) {
  if (!current) return 'The queue row no longer exists.';
  if (String(current.email || '').toLowerCase() !== String(approval.recipient || '').toLowerCase()) return 'The recipient changed after you queued the draft.';
  if (current.version !== approval.version) return 'The email or letter changed after you queued the draft.';
  return '';
}

// What a draft attempt means for the queue. Every outcome except a clean draft pauses it; nothing is retried.
export function draftOutcomeOf(result, error) {
  if (error) return error.code === 'GMAIL_DRAFT_UNKNOWN'
    ? {state: 'uncertain', pause: true, message: `No confirmed result: ${error.message} Check Gmail Drafts; it is never made again automatically.`}
    : {state: 'failed', pause: true, message: `Draft not made: ${error.message}`};
  if (result?.created === true && !result.error) return {state: 'drafted', pause: false, message: 'Gmail draft made. Nothing was sent.'};
  if (result?.created === true) return {state: 'drafted', pause: true, message: `Gmail confirmed the draft (${result.draftId || 'no id'}), but saving it needs attention. Do not draft it again.`};
  return {state: 'uncertain', pause: true, message: 'No confirmed draft receipt. Check Gmail Drafts; it is never made again automatically.'};
}

// The approval is bound to what you saw: the message version, recipient, sender and send mode.
// Anything different at send time holds the email for re-approval.
export function approvalMismatch(approval, current) {
  if (!current) return 'The queue row no longer exists.';
  if (String(current.email || '').toLowerCase() !== String(approval.recipient || '').toLowerCase()) return 'The recipient changed after approval.';
  if (current.version !== approval.version) return 'The email or letter changed after approval.';
  if (current.mode === 'ineligible') return `It cannot be sent now: ${current.reason || 'not eligible'}.`.replace(/\.\.$/, '.');
  if (current.mode && current.mode !== approval.mode) return current.mode === 'repeat' ? 'This address was already sent to; use Send again on the row if you mean it.' : 'The email changed from a new email to a Gmail draft (or back) after approval.';
  if (current.account && approval.account && current.account.toLowerCase() !== approval.account.toLowerCase()) return 'The sending mailbox changed after approval.';
  return '';
}

// What a send attempt means for the queue. Every outcome except a clean send pauses it.
export function outcomeOf(result, error) {
  if (error) return error.code === 'SEND_NOT_ATTEMPTED' || error.notAttempted
    ? {state: 'failed', pause: true, message: `Not sent: ${error.message}`}
    : {state: 'uncertain', pause: true, message: `No confirmed result: ${error.message} Check Gmail Sent before doing anything else; it is never re-sent automatically.`};
  if (result?.sent === true && result.messageId && !result.error) return {state: 'sent', pause: false, message: 'Sent.', messageId: result.messageId};
  if (result?.sent === true && result.messageId) return {state: 'sent', pause: true, messageId: result.messageId, message: `Gmail confirmed sending (${result.messageId}), but saving the history needs attention. Do not send it again.`};
  return {state: 'uncertain', pause: true, message: 'No confirmed send receipt. Check Gmail Sent; it is never re-sent automatically.'};
}

// On start-up an email still marked "sending" was interrupted: its result is unknown.
export function recoverAfterRestart(items) {
  return items.filter(i => ['sending', 'drafting'].includes(i.state)).map(i => i.state === 'drafting'
    ? {id: i.id, state: 'uncertain', message: 'JobApp stopped while this Gmail draft was being made. Check Gmail Drafts; it is never made again automatically.'}
    : {id: i.id, state: 'uncertain', message: 'JobApp stopped while this email was being sent. Check Gmail Sent; it is never re-sent automatically.'});
}

export function summary(items, {paused, pauseReason = '', dailyLimit = DEFAULT_DAILY_LIMIT, now, timeZone}) {
  const count = s => items.filter(i => i.state === s).length;
  const today = sentToday(items, now, timeZone);
  const state = canSend({items, paused, dailyLimit, now, timeZone});
  const waiting = count('waiting'), sending = count('sending'), drafting = count('drafting');
  const line = sending ? `Sending: ${today} sent today, ${waiting} waiting.`
    : drafting ? `Making Gmail drafts: ${waiting} waiting.`
    : state.reason === 'paused' ? `Paused${pauseReason ? ': ' + String(pauseReason).replace(/[.\s]+$/, '') : ''}. ${waiting} waiting.`
    : state.reason === 'daily-limit' ? `Daily limit of ${dailyLimit} reached; ${waiting} waiting continue tomorrow.`
    : waiting ? `Sending: ${today} sent today, ${waiting} waiting.` : `Nothing waiting. ${today} sent today.`;
  return {waiting, sending: sending + drafting, drafting, draftsWaiting: items.filter(i => i.state === 'waiting' && kindOf(i) === 'draft').length, sentToday: today, held: count('held'), failed: count('failed'), uncertain: count('uncertain'), paused: Boolean(paused), pauseReason, dailyLimit, reason: state.reason, line};
}
