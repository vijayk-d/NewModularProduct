// Portal confirmations: reads recent "we have received your application" emails (read-only, one pass per click, no
// retries, no AI) and offers to tick Applied online. Email text stays in memory until JobApp restarts and is never saved.
import {readConfirmation, matchConfirmation, isReply} from '../../domain/portal-applications/confirmation-email.js';

const DAY = 864e5;
export const LOOK_BACK = Object.freeze([30, 60, 90]);
const problem = (message, statusCode = 409) => { throw Object.assign(new Error(message), {statusCode}); };
const localDay = ms => { const d = new Date(ms); return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

// read({after, expectedAddress}): the read-only Gmail search, or null when Gmail reading is off.
// applications(): [{reviewId, organisation, jobTitle, createdAt}]; portals: the career-portal use case (byReview, confirmByEmail).
export function createPortalConfirmations({read = null, portals, applications = () => [], enabled = () => false, mailbox = '', now = () => Date.now()}) {
  let last = null, running = false;
  const isOn = () => Boolean(enabled() && portals.enabled());
  const facts = () => { const saved = portals.byReview(); return applications().map(a => { const p = saved.get(String(a.reviewId)); return {...a, reviewId: String(a.reviewId), route: p?.route || 'unknown', applied: Boolean(p?.applied), reference: p?.reference || '', messageId: p?.confirmation?.messageId || ''}; }); };

  function view() {
    const base = {enabled: isOn(), canRead: Boolean(read), days: LOOK_BACK, scan: null, strong: [], possible: [], rejections: [], unmatched: [], done: 0};
    if (!last || !base.enabled) return base;
    const apps = facts(), byId = new Map(apps.map(a => [a.reviewId, a])), out = {...base, scan: last.scan};
    for (const e of last.emails) {
      const m = matchConfirmation(e, apps);
      const item = {messageId: e.messageId, subject: e.subject, sender: e.fromAddress, receivedOn: localDay(e.receivedAt), possibleRejection: e.possibleRejection,
        applications: m.reviewIds.map(id => { const a = byId.get(id); return {reviewId: id, organisation: a.organisation, jobTitle: a.jobTitle, likely: id === m.likely, createdOn: a.createdAt ? localDay(Date.parse(new Date(a.createdAt))) : ''}; })};
      if (m.result === 'strong') out.strong.push(item);
      else if (m.result === 'possible') out.possible.push(item);
      else if (m.result === 'none') out.unmatched.push(item);
      else { out.done++; if (e.possibleRejection) out.rejections.push(item); }
    }
    return out;
  }

  return {
    view,
    async scan({days = 30} = {}) {
      if (!isOn()) problem('Portal confirmations is switched off. Switch it on in Settings > Features, then restart JobApp.', 403);
      if (!read) problem('Reading Gmail is switched off here (it needs ENABLE_GMAIL=true and Gmail read access). Nothing was read.', 503);
      if (!LOOK_BACK.includes(days)) problem('Choose 30, 60 or 90 days.', 400);
      if (running) problem('A check is already running. Wait for it to finish.');
      running = true;
      try {
        const r = await read({after: localDay(now() - days * DAY).replace(/-/g, '/'), expectedAddress: mailbox});
        if (!r?.ok) problem(r?.code === 'SCOPE_MISSING' ? 'Gmail has not granted read access. Run the Maintenance card "Gmail read access: add", restart JobApp, then check again.'
          : String(r?.error || 'Gmail could not be read.').replace(/\s*Nothing was changed\.?$/, '') + ' Nothing was changed or retried. Wait a few minutes, then check again.', 502);
        const emails = []; let replies = 0;
        for (const e of r.emails) { const found = readConfirmation(e); if (found && isReply(e.subject)) replies++; else if (found) emails.push({...e, receivedAt: Number(e.internalDate) || 0, ...found}); }
        last = {emails, scan: {days, read: r.emails.length, found: emails.length, replies, limited: r.complete === false}};
      } finally { running = false; }
      return view();
    },
    // Your click. Only an email from the last check, and only an application offered for it, can be confirmed.
    confirm({messageId, reviewId} = {}) {
      if (!isOn()) problem('Portal confirmations is switched off. Switch it on in Settings > Features, then restart JobApp.', 403);
      const email = last?.emails.find(e => e.messageId === messageId);
      if (!email) problem('That email is no longer listed. Check Gmail again, then confirm it.', 404);
      const m = matchConfirmation(email, facts());
      if (!['strong', 'possible'].includes(m.result) || !m.reviewIds.includes(String(reviewId))) problem('That application is no longer offered for this email. Reload the page.');
      portals.confirmByEmail(String(reviewId), {messageId: email.messageId, senderDomain: email.fromAddress.split('@').at(-1).toLowerCase(), receivedOn: localDay(email.receivedAt)});
      return {possibleRejection: email.possibleRejection};
    }
  };
}
