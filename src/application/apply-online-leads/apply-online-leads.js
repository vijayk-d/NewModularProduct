// Apply-online leads (docs/apply-online-leads-design.md). Scan for leads reads the replies to emails JobApp sent, keeps
// the ones that ask you to apply online or join a talent community, and lists one card per organisation. Read-only
// Gmail through the existing reply reader, one pass per click, no retries, no AI and no cost. Nothing is ever sent.
import {isApplyOnlineLead, leadLinks, leadExcerpt, leadOrganisation, lookBackDays, checkAgainOn, isDue} from '../../domain/leads/apply-online-lead.js';

const DAY = 86400000;
// Without the replied-threads list (older wiring), emails sent up to 60 days before the look-back window are read.
const SENT_BEFORE_WINDOW_DAYS = 60;
// With it, any email sent in the last year whose thread got a reply in the look-back window is read.
const SENT_WITHIN_DAYS = 365;
export const MAX_THREADS_PER_SCAN = 100;
const BATCH = 5; // the reply reader's limit per request
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// What to tell you when Gmail could not be read: the fix for a missing permission, otherwise Gmail's own reason.
export function readerProblem(r) {
  return (r?.code === 'SCOPE_MISSING' ? 'Gmail has not granted read access. Run the Maintenance card "Gmail read access: add", restart JobApp, then scan again.'
    : String(r?.error || 'Gmail could not be read.').replace(/\s*Nothing was changed\.?$/, '')) + ' The scan stopped; nothing was retried.';
}
function fail(message, statusCode = 409, code = 'LEADS_BLOCKED') { throw Object.assign(new Error(message), {statusCode, code}); }
export const organisationKey = name => String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');

export function createMemoryApplyOnlineLeadsStore() {
  const rows = new Map();
  return {list: () => [...rows.values()].map(r => ({...r})), get: id => rows.has(id) ? {...rows.get(id)} : null, put(lead) { rows.set(lead.id, {...lead}); return {...lead}; }, close() {}};
}

// store: list/get/put of lead cards; sentEmails(): confirmed sends; replyReader: the read-only Gmail reply reader;
// repliedThreads (optional): one read-only call listing the threads that got a message from someone else since a date,
// so that only those threads are read; replyStore (optional): the Reply assistant's store, so that Thank them finds the
// reply on the application page.
export function createApplyOnlineLeads({store, sentEmails = () => [], replyReader = null, repliedThreads = null, replyStore = null, mailbox = '', enabled = () => true,
  clock = () => Date.now(), maxThreads = MAX_THREADS_PER_SCAN}) {
  let scanning = false;
  const today = () => new Date(clock()).toISOString().slice(0, 10);
  const view = lead => ({...lead, due: isDue(lead, today()), thankUrl: lead.reviewId ? '/applications/' + encodeURIComponent(lead.reviewId) + '#recruiter-reply' : ''});
  const order = (a, b) => Number(b.due) - Number(a.due) || (Number(b.receivedAt) || 0) - (Number(a.receivedAt) || 0);

  function recentSends(days, replied = null) {
    const from = clock() - (replied ? SENT_WITHIN_DAYS : days + SENT_BEFORE_WINDOW_DAYS) * DAY, seen = new Set(), out = [];
    let all = [];
    try { all = sentEmails() || []; } catch { all = []; }
    for (const s of [...all].sort((a, b) => String(b.sentAt || '').localeCompare(String(a.sentAt || '')))) {
      const thread = String(s?.threadId || '');
      if (s?.status !== 'sent' || !/^[A-Za-z0-9]{1,40}$/.test(thread) || seen.has(thread) || !(Date.parse(s.sentAt) >= from) || (replied && !replied.has(thread))) continue;
      seen.add(thread);
      out.push(s);
      if (out.length >= maxThreads) break;
    }
    return out;
  }

  // One card per organisation: a newer reply updates the words and links; your ticks and dates are kept.
  function record(reply, sent) {
    const organisation = leadOrganisation(sent.application?.organisationName || sent.organisationName, reply.fromAddress);
    const id = organisationKey(organisation), existing = store.get(id);
    if (existing?.messageIds?.includes(reply.messageId)) return false;
    const newer = !existing || (Number(reply.internalDate) || 0) >= (Number(existing.receivedAt) || 0);
    const links = [...(newer ? leadLinks(reply.text) : []), ...(existing?.links || []), ...(newer ? [] : leadLinks(reply.text))]
      .filter((l, i, all) => all.findIndex(x => x.url === l.url) === i).slice(0, 6);
    const received = Number(reply.internalDate) || 0;
    const base = existing || {id, organisation, links: [], messageIds: [], replies: 0, foundAt: clock(), checkAgainOn: checkAgainOn(received || clock()), joinedAt: null, hidden: null};
    // The newest reply gives the card its words and sender; an older one only adds its links.
    const latest = newer ? {reviewId: sent.reviewId || '', jobTitle: String(sent.application?.jobTitle || sent.jobTitle || ''), fromName: reply.fromName || '', fromAddress: reply.fromAddress || '',
      subject: reply.subject || '', excerpt: leadExcerpt(reply.text), receivedAt: received, threadId: reply.threadId || ''} : {};
    store.put({...base, ...latest, links, messageIds: [...base.messageIds, reply.messageId].slice(-20), replies: base.replies + 1});
    return !existing;
  }

  return {
    status() { return {enabled: Boolean(enabled()), canScan: Boolean(replyReader), mailbox}; },
    list({show = 'open'} = {}) {
      const all = store.list().map(view);
      const leads = (show === 'hidden' ? all.filter(l => l.hidden) : all.filter(l => !l.hidden)).sort(order);
      return {...this.status(), show, leads, counts: {open: all.filter(l => !l.hidden).length, due: all.filter(l => l.due).length, hidden: all.filter(l => l.hidden).length}};
    },
    async scan({days} = {}) {
      if (!enabled()) fail('Apply-online leads is switched off. Switch it on in Settings > Features, then restart JobApp.', 403, 'LEADS_OFF');
      if (!replyReader) fail('Reading Gmail is switched off here (it needs ENABLE_GMAIL=true and Gmail read access). Nothing was scanned.', 503, 'LEADS_GMAIL_OFF');
      if (scanning) fail('A scan is already running. Wait for it to finish.', 409, 'LEADS_BUSY');
      scanning = true;
      const look = lookBackDays(days), since = clock() - look * DAY;
      let read = 0, replies = 0, newLeads = 0, stopped = '', replied = null, listComplete = true, sends = [];
      try {
        // One list call first: which threads got a reply in the window. Only JobApp's threads among them are read.
        if (repliedThreads) {
          const l = await repliedThreads({after: new Date(since - DAY).toISOString().slice(0, 10).replace(/-/g, '/'), expectedAddress: mailbox});
          if (!l?.ok) stopped = readerProblem(l);
          else { replied = new Set(l.threadIds || []); listComplete = l.complete !== false; }
        }
        sends = stopped ? [] : recentSends(look, replied);
        const byThread = new Map(sends.map(s => [String(s.threadId), s]));
        for (let i = 0; i < sends.length; i += BATCH) {
          const batch = sends.slice(i, i + BATCH);
          const r = await replyReader({threads: batch.map(s => ({threadId: String(s.threadId), sentMessageId: String(s.messageId || '')})), fromAddresses: [], after: '', expectedAddress: mailbox});
          if (!r?.ok) { stopped = readerProblem(r); break; }
          read += batch.length;
          for (const reply of r.replies || []) {
            const sent = byThread.get(String(reply?.threadId || ''));
            if (!sent || !reply.messageId || (Number(reply.internalDate) || 0) < since || !isApplyOnlineLead(reply.text)) continue;
            replies++;
            if (record(reply, sent)) newLeads++;
            if (replyStore && sent.reviewId) { try { replyStore.addFound(sent.reviewId, [reply]); } catch { /* the lead is kept; Thank them can find the reply later */ } }
          }
        }
      } finally { scanning = false; }
      return {...this.list(), scan: {days: look, threadsAvailable: sends.length, threadsRead: read, leadReplies: replies, newLeads, stopped,
        limited: sends.length >= maxThreads || !listComplete, onlyReplied: Boolean(replied)}};
    },
    // Your clicks on a card: Joined talent community, Check again on a date, Done, Not for me, Show again.
    update({id, action, date} = {}) {
      const lead = store.get(String(id || ''));
      if (!lead) fail('That lead is no longer listed. Reload the page.', 404, 'LEADS_NOT_FOUND');
      const now = clock();
      if (action === 'joined') lead.joinedAt = lead.joinedAt ? null : now;
      else if (action === 'check-again') { if (!DATE.test(String(date || '')) || Number.isNaN(Date.parse(date))) fail('Choose a date as YYYY-MM-DD.', 400, 'LEADS_DATE'); lead.checkAgainOn = date; }
      else if (action === 'checked') lead.checkAgainOn = checkAgainOn(now);
      else if (action === 'done' || action === 'not-for-me') lead.hidden = {reason: action, at: now};
      else if (action === 'restore') lead.hidden = null;
      else fail('Unknown action.', 400, 'LEADS_ACTION');
      store.put(lead);
      return this.list({show: action === 'restore' ? 'hidden' : 'open'});
    }
  };
}
