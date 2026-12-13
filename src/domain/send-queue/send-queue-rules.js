// Background send queue: rules only. Emails you approved per application are sent one at a time, in order, by JobApp.
// Nothing is retried: a failed or uncertain email pauses the queue. Content changed after approval is held, never sent.
// Pure: time is passed in.

export const STATES = Object.freeze(['waiting', 'sending', 'sent', 'held', 'failed', 'uncertain']);
export const ACTIVE = Object.freeze(['waiting', 'sending', 'held']);
export const DEFAULT_DAILY_LIMIT = 100;
export const DEFAULT_GAP_MS = 3000;
// Sent emails stay on the Sending page this long; earlier days load this many at a time.
export const SENT_KEEP_DAYS = 30;
export const DAY_PAGE = 50;

export const LABELS = Object.freeze({waiting: 'Waiting', sending: 'Sending', sent: 'Sent', held: 'Held for re-approval', failed: 'Not sent', uncertain: 'Check Gmail Sent'});

// The next email to send: the waiting one approved first.
export function nextItem(items) {
  return items.filter(i => i.state === 'waiting').sort((a, b) => a.position - b.position)[0] || null;
}

export function localDay(ms, timeZone = 'Europe/London') {
  return new Intl.DateTimeFormat('en-CA', {timeZone, year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(ms));
}

export function sentToday(items, now, timeZone) {
  const today = localDay(now, timeZone);
  return items.filter(i => i.state === 'sent' && i.sentAt && localDay(i.sentAt, timeZone) === today).length;
}

// Whether the worker may send now, and if not, why (shown on the Sending page).
export function canSend({items, paused, dailyLimit = DEFAULT_DAILY_LIMIT, now, timeZone}) {
  if (paused) return {ok: false, reason: 'paused'};
  if (!nextItem(items)) return {ok: false, reason: 'empty'};
  if (sentToday(items, now, timeZone) >= dailyLimit) return {ok: false, reason: 'daily-limit'};
  return {ok: true, reason: ''};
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
  return items.filter(i => i.state === 'sending').map(i => ({id: i.id, state: 'uncertain', message: 'JobApp stopped while this email was being sent. Check Gmail Sent; it is never re-sent automatically.'}));
}

export function summary(items, {paused, pauseReason = '', dailyLimit = DEFAULT_DAILY_LIMIT, now, timeZone}) {
  const count = s => items.filter(i => i.state === s).length;
  const today = sentToday(items, now, timeZone);
  const state = canSend({items, paused, dailyLimit, now, timeZone});
  const waiting = count('waiting'), sending = count('sending');
  const line = sending ? `Sending: ${today} sent today, ${waiting} waiting.`
    : state.reason === 'paused' ? `Paused${pauseReason ? ': ' + String(pauseReason).replace(/[.\s]+$/, '') : ''}. ${waiting} waiting.`
    : state.reason === 'daily-limit' ? `Daily limit of ${dailyLimit} reached; ${waiting} waiting continue tomorrow.`
    : waiting ? `Sending: ${today} sent today, ${waiting} waiting.` : `Nothing waiting. ${today} sent today.`;
  return {waiting, sending, sentToday: today, held: count('held'), failed: count('failed'), uncertain: count('uncertain'), paused: Boolean(paused), pauseReason, dailyLimit, reason: state.reason, line};
}
