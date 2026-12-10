import {normalizeGmailThread} from './web-advert-import.js';
import {replySubject} from './review-subject.js';

// A recruiter's email, read from Gmail, turned into the fields of "Add an advert from any job site" (recruiter email).
// Local parsing only: no AI call and no network. Everything is a suggestion that you check before saving. It takes only
// what the email says: an end client is filled in only when the email names one, and nothing is guessed.

const FREE_MAIL = new Set(['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'hotmail.co.uk', 'live.com', 'live.co.uk', 'yahoo.com',
  'yahoo.co.uk', 'icloud.com', 'me.com', 'aol.com', 'btinternet.com', 'sky.com', 'protonmail.com', 'proton.me', 'msn.com', 'mail.com']);
const COMPANY_WORDS = /\b(?:recruitment|recruiting|resourcing|talent|careers|jobs|search|consulting|consultancy|solutions|group|limited|ltd|plc|llp|partners|associates|staffing|people|team|hr|hiring)\b/i;
const ROLE_WORDS = /\b(?:manager|lead|leader|director|head|analyst|engineer|developer|architect|consultant|coach|owner|officer|specialist|co-?ordinator|administrator|master|planner|controller|advisor|adviser|designer|tester|scientist|programme|project|delivery|pmo|scrum|agile|product|change|transformation)\b/i;
const MONEY = /(?:£|GBP\s?)\s?\d[\d,]*(?:\.\d{1,2})?\s?k?(?:\s?(?:-|–|to)\s?(?:£|GBP\s?)?\s?\d[\d,]*(?:\.\d{1,2})?\s?k?)?(?:\s?(?:per day|per diem|a day|\/\s?day|p\/d|pd|per annum|a year|p\.?a\.?|per hour|an hour|\/\s?hr|ph)(?![A-Za-z]))?/i;
const VAGUE_CLIENT = /^(?:a|an|the|our|my|one|this|their|client|confidential|undisclosed|not disclosed|tbc|tba|n\/a|leading|large|global|major|well[- ]known|prestigious|household)\b/i;
const SIGN_OFF = /^(?:kind regards|best regards|warm regards|many thanks|thanks|thank you|regards|best wishes|best|cheers|speak soon)[,.!]?$/i;

const clean = v => String(v || '').replace(/\*\*|__/g, '').replace(/\s+/g, ' ').replace(/^[\s:–-]+|[\s.,;:–-]+$/g, '').trim();
const labelled = (text, names) => {
  const m = new RegExp('^[ \\t]*(?:[-*•][ \\t]*)?(?:\\*\\*)?(?:' + names + ')(?:\\*\\*)?[ \\t]*[:–-][ \\t]*(.{1,200})$', 'im').exec(text);
  return m ? clean(m[1]) : '';
};
const titleCase = s => s.split(/[-_\s]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');

// "Sam Recruiter | Example Talent", "Sam Recruiter (Example Talent)", "Recruiter, Sam" or "Example Recruitment".
export function splitSender(display) {
  let name = String(display || '').replace(/["]/g, '').replace(/\s+/g, ' ').trim(), org = '';
  const paren = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(name);
  if (paren) { name = paren[1].trim(); org = paren[2].trim(); }
  const parts = name.split(/\s+(?:\||-|–|—|at|@)\s+|\s*\|\s*/);
  if (parts.length > 1) { name = parts[0].trim(); org = org || parts.slice(1).join(' ').trim(); }
  const comma = /^([^,]+),\s*([^,]+)$/.exec(name);
  if (comma && !/\s/.test(comma[1].trim())) name = comma[2].trim() + ' ' + comma[1].trim();
  if (name && COMPANY_WORDS.test(name)) { if (!org) org = name; name = ''; }
  if (name.includes('@')) name = '';
  name = name.replace(/[^\p{L}\p{M}' .-]/gu, '').replace(/\s+/g, ' ').trim();
  return {name: name.slice(0, 160), org: org.slice(0, 300)};
}

// The name under the sign-off ("Kind regards,\nSam Recruiter"), when it looks like a person's name.
function signOffName(text) {
  const lines = String(text || '').split('\n').map(l => l.trim());
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!SIGN_OFF.test(lines[i])) continue;
    const next = lines.slice(i + 1).find(Boolean) || '';
    if (/^[\p{Lu}][\p{L}'-]+(?:\s[\p{Lu}][\p{L}'-]+){1,3}$/u.test(next) && !COMPANY_WORDS.test(next) && next.length <= 60) return next;
    return '';
  }
  return '';
}

// The organisation from the sender's own domain (never a free mail domain), spelt as the email spells it when it can.
export function domainOrganisation(address, text = '') {
  const domain = String(address || '').split('@')[1]?.toLowerCase() || '';
  if (!domain || FREE_MAIL.has(domain)) return '';
  const labels = domain.split('.');
  labels.pop();
  if (labels.length > 1 && /^(?:co|com|org|net|ac|gov|ltd|plc)$/.test(labels.at(-1))) labels.pop();
  const label = labels.at(-1) || '';
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(label)) return '';
  const letters = label.replace(/-/g, '').split('').map(c => c.replace(/[^a-z0-9]/g, '')).join('[\\s-]?');
  const seen = new RegExp('\\b' + letters + '\\b', 'i').exec(String(text || ''));
  return seen && /[A-Z]/.test(seen[0]) ? seen[0] : titleCase(label);
}

function titleFromSubject(subject) {
  let s = String(subject || '').replace(/^\s*(?:(?:re|fw|fwd|aw)\s*:\s*)+/i, '').trim();
  s = s.replace(/^(?:(?:urgent|new|exciting|immediate|great|potential)\s+)*(?:(?:contract|permanent|perm|interim|ftc|fixed[- ]term|job)\s+)*(?:opportunity|opportunities|role|requirement|vacancy|position|job)\s*(?:[:\-–|]\s*|for\s+(?:an?\s+)?)/i, '');
  const parts = s.split(/\s+[-–—|]\s+|\s*\|\s*/).map(p => p.trim()).filter(Boolean);
  const role = parts.find(p => ROLE_WORDS.test(p) && !MONEY.test(p));
  const pick = (role || parts[0] || '').replace(/^an?\s+/i, '').replace(/\s+(?:role|opportunity|position|vacancy)$/i, '').replace(/\s*\((?:contract|permanent|perm|remote|hybrid|inside ir35|outside ir35)[^)]*\)\s*$/i, '');
  return {title: clean(pick).slice(0, 300), roleLike: Boolean(role)};
}

function titleFromBody(text) {
  const m = /\b(?:role|position|opportunity|vacancy) (?:of|as) (?:an? )?([A-Z][\w&/-]*(?: [A-Z&][\w&/-]*){0,5})/.exec(text)
    || /\b(?:an?|the) ([A-Z][\w&/-]*(?: [A-Z&][\w&/-]*){0,5}) (?:role|position|opportunity|contract|vacancy)\b/.exec(text);
  return m && ROLE_WORDS.test(m[1]) ? clean(m[1]) : '';
}

function workingPattern(text) {
  if (/\bhybrid\b/i.test(text)) {
    const days = /\b(\d|one|two|three|four)\s+days?\s+(?:a|per|each)\s+week\b[^.\n]{0,40}/i.exec(text);
    return days ? 'Hybrid (' + clean(days[0]) + ')' : 'Hybrid';
  }
  if (/\b(?:fully remote|100% remote|remote working|remote role|remote basis|remote[- ]first|work(?:ing)? remotely|remote\s*\/\s*home)\b/i.test(text)) return 'Remote';
  if (/\b(?:on[- ]?site|office[- ]based|five days (?:a|per) week in the office|5 days (?:a|per) week in the office)\b/i.test(text)) return 'On-site';
  return '';
}

function reference(subject, text) {
  const names = 'job ref(?:erence)?(?: no\\.?| number)?|ref(?:erence)?(?: no\\.?| number)?|vacancy (?:ref(?:erence)?|id|no\\.?|number)|job (?:id|no\\.?|number)|requisition(?: id| no\\.?)?|req(?:uisition)? id';
  const token = v => { const m = /^#?([A-Za-z0-9][A-Za-z0-9\/_.-]{1,30})/.exec(clean(v)); return m && /\d/.test(m[1]) ? m[1].replace(/[.]+$/, '') : ''; };
  const fromLabel = token(labelled(text, names));
  if (fromLabel) return fromLabel;
  const inline = new RegExp('\\b(?:' + names + ')\\s*[:#]?\\s*([A-Za-z]{0,6}[-\\/]?\\d[\\w\\/-]{1,24})', 'i');
  for (const source of [subject, text]) { const m = inline.exec(String(source || '')); if (m && /\d/.test(m[1])) return m[1]; }
  return '';
}

function endClient(text, agency) {
  const named = labelled(text, 'end client|client|employer|hiring (?:company|organisation|organization)');
  // Same line only, and a full stop ends the name: "on behalf of Northwind Insurance.\n\nKind regards" gives "Northwind Insurance".
  const phrase = /\b(?:[Oo]n behalf of|[Mm]y client,?|[Oo]ur client,?)[ \t]+([A-Z][\w&'-]*(?:[ \t]+(?:[A-Z&][\w&'-]*|of|and|for)){0,5})/.exec(text);
  for (const value of [named, phrase ? clean(phrase[1]).replace(/\s+(?:of|and|for)$/i, '') : '']) {
    const v = clean(value).slice(0, 300);
    if (v && !VAGUE_CLIENT.test(v) && !/\b(?:is|are|who|which|that)\b/i.test(v) && v.toLowerCase() !== String(agency || '').toLowerCase()) return v;
  }
  return '';
}

// {subject, fromName, fromAddress, replyTo, text} → the form fields plus a list of what was found, for you to check.
export function interpretRecruiterEmail({subject = '', fromName = '', fromAddress = '', replyTo = '', text = ''} = {}) {
  const body = String(text || '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const sender = splitSender(fromName);
  const noReply = /^(?:no-?reply|do-?not-?reply|notifications?)@/i.test(String(fromAddress));
  const recruiterEmail = String((noReply && replyTo) ? replyTo : fromAddress || '').trim().toLowerCase();
  const signed = signOffName(body);
  const recruiterName = (sender.name && !(!/\s/.test(sender.name) && signed.startsWith(sender.name + ' ')) ? sender.name : signed) || sender.name;
  const agencyFromDomain = domainOrganisation(recruiterEmail, body + '\n' + fromName);
  const agencyName = clean(sender.org) || agencyFromDomain;
  const fromLabel = labelled(body, 'job title|role title|role|position|title|vacancy|opportunity');
  const fromSubject = titleFromSubject(subject);
  const jobTitle = (fromLabel && fromLabel.length <= 120 ? fromLabel : '') || (fromSubject.roleLike ? fromSubject.title : '') || titleFromBody(body) || fromSubject.title;
  const pattern = workingPattern(body + '\n' + subject);
  let location = labelled(body, 'work location|job location|location|locations|based|base|site|place of work');
  if (!location) { const m = /\bbased (?:in|at|out of) ([A-Z][A-Za-z'.-]+(?:[ -][A-Z][A-Za-z'.-]+){0,3})/.exec(body); if (m) location = clean(m[1]); }
  if (pattern && !new RegExp(pattern.split(' ')[0], 'i').test(location)) location = location ? location + ', ' + pattern : pattern;
  const ir35 = /\b(inside|outside)\s+(?:of\s+)?ir35\b/i.exec(body + '\n' + subject);
  let payText = labelled(body, 'day rate|daily rate|rate|salary|pay|compensation|package|remuneration|budget');
  if (!payText) { const m = MONEY.exec(body + '\n' + subject); if (m) payText = clean(m[0]); }
  if (ir35 && !/ir35/i.test(payText)) payText = [payText, titleCase(ir35[1].toLowerCase()) + ' IR35'].filter(Boolean).join(', ');
  const jobReference = reference(subject, body);
  const client = endClient(body, agencyName);
  const duration = labelled(body, 'duration|contract length|length of contract|term') || clean(/\b\d{1,2}(?:\s?(?:-|to)\s?\d{1,2})?\s?(?:months?|weeks?)(?=\s+(?:contract|initial|ftc|fixed|rolling|\+|with))/i.exec(body)?.[0] || '');
  const start = labelled(body, 'start date|start');
  const type = /\b(?:fixed[- ]term|ftc)\b/i.test(body + subject) ? 'Fixed-term' : /\bcontract(?:or)?\b/i.test(body + subject) ? 'Contract' : /\b(?:permanent|perm)\b/i.test(body + subject) ? 'Permanent' : '';

  const found = [
    ['Recruiter', recruiterName ? recruiterName + ' <' + recruiterEmail + '>' : recruiterEmail],
    ['Agency', agencyName ? agencyName + (sender.org ? ' (from the sender name)' : ' (from the email address; check it)') : 'Not found (a free email address)'],
    ['End client', client || 'Not named in the email (left blank; never guessed)'],
    ['Rate or salary', payText], ['Reference', jobReference], ['Contract type', type], ['Duration', duration], ['Start', start], ['Working pattern', pattern]
  ].filter(([, v]) => v).map(([label, value]) => ({label, value: String(value).slice(0, 300)}));
  const warnings = [];
  if (body.length < 80) warnings.push('The email text is short: the job description may be in an attachment. Paste the whole description before saving.');
  if (!recruiterName) warnings.push('No recruiter name was found. Type it from the email signature.');
  if (noReply && !replyTo) warnings.push('The email came from a no-reply address. Enter the recruiter\'s own address.');
  return {
    fields: {recruiterName, recruiterEmail, agencyName: agencyName.slice(0, 300), endClient: client, jobTitle: jobTitle.slice(0, 300), location: clean(location).slice(0, 300),
      payText: payText.slice(0, 300), jobReference, jobDescriptionText: body.slice(0, 48000)},
    found, warnings
  };
}

// How far back the picker searches: 14 days unless you choose otherwise, at most 90.
export const GMAIL_PICKER_DAYS = Object.freeze({default: 14, min: 1, max: 90});
export function pickerDays(value) {
  if (value === undefined || value === null || value === '') return GMAIL_PICKER_DAYS.default;
  const n = Number(value);
  if (!Number.isInteger(n) || n < GMAIL_PICKER_DAYS.min || n > GMAIL_PICKER_DAYS.max) throw failure('Choose how many days back to search: a whole number from ' + GMAIL_PICKER_DAYS.min + ' to ' + GMAIL_PICKER_DAYS.max + '.', 'GMAIL_INVALID_REQUEST', 400);
  return n;
}

// That many days before now, as Gmail's after: date (YYYY/MM/DD).
export function gmailAfterDate(now = new Date(), days = GMAIL_PICKER_DAYS.default) {
  const d = new Date(now.getTime() - days * 86400000);
  return d.getUTCFullYear() + '/' + String(d.getUTCMonth() + 1).padStart(2, '0') + '/' + String(d.getUTCDate()).padStart(2, '0');
}

const CODES = {SCOPE_MISSING: ['GMAIL_SCOPE_MISSING', 403], SENDER_MISMATCH: ['GMAIL_MAILBOX_MISMATCH', 409], THREAD_NOT_FOUND: ['GMAIL_THREAD_NOT_FOUND', 404],
  NO_OTHER_SENDER: ['GMAIL_NO_OTHER_SENDER', 422], INVALID_REQUEST: ['GMAIL_INVALID_REQUEST', 400], INVALID_THREAD: ['GMAIL_INVALID_REQUEST', 400]};
const failure = (message, code, statusCode) => Object.assign(new Error(message), {code, statusCode});
const readFailure = r => { const [code, status] = CODES[r?.code] || ['GMAIL_READ_FAILED', 502]; return failure(String(r?.error || 'Gmail could not be read. Nothing was changed.'), code, status); };
const sameAddress = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

// The details to reply in the recruiter's thread, or null when the message cannot be replied to (no usable Message-ID).
// references is what the reply's References header will be: their References, then their own Message-ID.
function replyThreadFrom(threadId, m) {
  const rfc = String(m.rfcMessageId || '').trim(), RFC = /^<[^\s<>]{1,250}>$/;
  if (!RFC.test(rfc) || !/^[A-Za-z0-9]{1,40}$/.test(String(m.messageId || ''))) return null;
  const earlier = String(m.references || '').split(/\s+/).filter(r => RFC.test(r) && r !== rfc).slice(-39);
  try { return normalizeGmailThread({threadId, messageId: String(m.messageId), rfcMessageId: rfc, references: [...earlier, rfc].join(' '), subject: String(m.subject || '').slice(0, 300)}); }
  catch { return null; }
}

// One full email address, nothing else: it becomes the Gmail search from:<address>, so no other search can be smuggled in.
const SENDER = /^[A-Za-z0-9._%+'-]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,63}$/;

// The picker: searches your Gmail (the account JobApp is signed in to) for the last N days' threads (14 unless you choose) from ONE sender
// address you give, and reads one of them. Read-only; one Gmail call per click; nothing is retried.
export function createGmailAdvertPicker({mailbox = '', listThreads = null, readThread = null, now = () => new Date()} = {}) {
  const configured = String(mailbox || '').trim().toLowerCase();
  const enabled = Boolean(configured && listThreads && readThread);
  const check = fromAddress => {
    if (!enabled) throw failure('Reading Gmail is switched off here. Set ENABLE_GMAIL=true and GMAIL_FROM_ADDRESS, then restart.', 'GMAIL_READ_DISABLED', 503);
    const sender = String(fromAddress || '').trim().toLowerCase();
    if (!SENDER.test(sender)) throw failure('Enter the recruiter\'s full email address, for example sam@agency.co.uk.', 'GMAIL_INVALID_REQUEST', 400);
    if (sameAddress(sender, configured)) throw failure('That is your own address. Enter the recruiter\'s email address.', 'GMAIL_INVALID_REQUEST', 400);
    return sender;
  };
  return {
    status: () => ({enabled, mailbox: configured, days: GMAIL_PICKER_DAYS.default, minDays: GMAIL_PICKER_DAYS.min, maxDays: GMAIL_PICKER_DAYS.max}),
    async list({fromAddress, days} = {}) {
      const sender = check(fromAddress);
      const back = pickerDays(days);
      const after = gmailAfterDate(now(), back);
      const r = await listThreads({after, fromAddress: sender, expectedAddress: configured});
      if (r?.ok !== true || !Array.isArray(r.threads)) throw readFailure(r);
      return {mailbox: configured, fromAddress: sender, days: back, after, threads: r.threads.map(t => ({threadId: String(t.threadId || ''), subject: String(t.subject || ''), fromName: String(t.fromName || ''),
        fromAddress: String(t.fromAddress || ''), date: String(t.date || ''), latestDate: Number(t.latestDate || t.internalDate || 0), messageCount: Number(t.messageCount || 1),
        snippet: String(t.snippet || '')})).filter(t => /^[A-Za-z0-9]{1,40}$/.test(t.threadId))};
    },
    async read({fromAddress, threadId} = {}) {
      const sender = check(fromAddress);
      if (!/^[A-Za-z0-9]{1,40}$/.test(String(threadId || ''))) throw failure('Choose an email from the list.', 'GMAIL_INVALID_REQUEST', 400);
      const r = await readThread({threadId: String(threadId), fromAddress: sender, expectedAddress: configured});
      const m = r?.ok === true && Array.isArray(r.messages) ? r.messages[0] : null;
      if (!m) throw readFailure(r);
      const email = {threadId: String(threadId), subject: String(m.subject || ''), fromName: String(m.fromName || ''), fromAddress: String(m.fromAddress || ''), date: String(m.date || '')};
      const read = interpretRecruiterEmail({...email, replyTo: String(m.replyTo || ''), text: String(m.text || '')});
      const gmailThread = replyThreadFrom(email.threadId, m);
      read.found.push({label: 'Outreach email', value: gmailThread ? 'A reply in this Gmail thread, subject "' + replySubject(email.subject) + '"' : 'A new email (this message has no Message-ID to reply to)'});
      return {email, ...read, gmailThread};
    }
  };
}
