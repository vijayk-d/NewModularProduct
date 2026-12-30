// Career-portal confirmation emails (docs/portal-applications-design.md, Part 3). Pure rules: is this email a portal's
// "we have received your application", might it be a rejection, and which application is it about?
const flat = value => String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
const words = value => flat(value).toLowerCase().replace(/&/g, ' and ').replace(/'/g, '').replace(/[^a-z0-9+#]+/g, ' ').trim();

const RECEIVED = [
  /\bthank(?:s| you)\b[^.!?]{0,60}\b(?:for|to)\b[^.!?]{0,60}\b(?:applying|apply for|submitting your application)\b/i,
  /\bthank(?:s| you) for your (?:job )?application\b/i,
  /\b(?:received|receipt of) your (?:job |online )?application\b/i,
  /\byour (?:job |online )?application\b[^.!?]{0,160}\b(?:has been|was|is) (?:successfully )?(?:received|submitted)\b/i,
  /\bapplication (?:received|submitted|confirmation)\b/i
];
// Some systems thank you for your interest and say in another sentence that the application will be reviewed.
const INTEREST = /\bthank(?:s| you) for your interest in the (?:position|role|post|job|vacancy)\b/i, REVIEW = /\breview(?:ing)? your application\b/i;
// "Finish your application", account and sign-in emails are not confirmations.
const UNFINISHED = /\b(?:finish|complete|continue|resume) (?:your|the) (?:job |online )?application\b|\bapplication (?:is |remains )?(?:not yet complete|incomplete|not (?:been )?submitted)\b|\b(?:incomplete|unfinished) application\b/i;
const ACCOUNT = /\b(?:verify|confirm|activate) your (?:email|e-mail|account)\b|\bverification code\b|\bpass(?:word|code)\b|\bone[- ]time\b|\bjob alert\b/i;
const REJECTED = [
  /\b(?:unfortunately|regret)\b.{0,200}\b(?:not|unable|unsuccessful|other candidates|another candidate)\b/i,
  /\b(?:not|won't|unable to) (?:be )?(?:progress|proceed|mov|tak)(?:e|ing|ressing)?\b.{0,60}\b(?:application|forward|further|stage)\b/i,
  /\b(?:have|has|had) (?:not )?(?:been )?(?:unsuccessful|not successful|not been (?:successful|selected|shortlisted))\b/i,
  /\bapplication (?:was|is) (?:unsuccessful|not successful)\b/i,
  /\b(?:proceed|progress|mov|continu)\w*\b.{0,30}\bwith other (?:candidates|applicants)\b/i
];

// "RE: Application for…" answers an email you sent (or is its automatic reply), so it is not from a career portal.
export const isReply = subject => /^\s*(?:(?:re|aw|fwd?)\s*:|(?:automatic|auto)[ -]?reply\b|out of (?:the )?office\b)/i.test(flat(subject));

export function readConfirmation({subject = '', text = '', fromAddress = ''} = {}) {
  if (/@(?:[a-z0-9-]+\.)*linkedin\.com$/i.test(fromAddress)) return null; // Easy Apply is out of scope
  const title = flat(subject), body = flat(text), all = title + '. ' + body;
  if (UNFINISHED.test(title) || ACCOUNT.test(title)) return null;
  const received = RECEIVED.some(p => p.test(title) || p.test(body)) || (INTEREST.test(body) && REVIEW.test(body));
  if (!received) return null;
  // A reminder can thank you too; only a plain "received" or "submitted" outweighs it.
  if (UNFINISHED.test(body) && !RECEIVED.slice(2, 4).some(p => p.test(body))) return null;
  // "If you are unsuccessful, we will…" is a condition, not a decision.
  const possibleRejection = all.split(/[.!?]\s+/).some(s => !/\b(?:if|should you|whether|in the event)\b/i.test(s) && REJECTED.some(p => p.test(s)));
  return {possibleRejection};
}

const LEGAL = new Set(['ltd', 'limited', 'plc', 'llp', 'llc', 'inc', 'corp', 'corporation', 'gmbh', 'group', 'holdings', 'uk', 'the', 'co', 'company']);
// Words in a sender that name a mailbox or a recruitment system, never an employer.
const GENERIC = new Set(['no', 'reply', 'noreply', 'donotreply', 'notifications', 'notification', 'careers', 'career', 'jobs', 'job', 'recruitment', 'recruiting', 'recruiter', 'talent', 'acquisition', 'team', 'hr', 'hrsystem', 'system', 'people', 'hiring', 'info', 'mail', 'email', 'workday', 'myworkday', 'greenhouse', 'bamboohr', 'lever', 'successfactors', 'smartrecruiters', 'icims', 'ashby', 'workable', 'teamtailor', 'avature', 'taleo',
  'global', 'national', 'royal', 'first', 'bank', 'digital', 'united', 'british', 'london', 'city', 'university', 'north', 'south', 'east', 'west', 'new']);
const SYSTEM_DOMAIN = /(?:^|\.)(?:myworkday(?:jobs)?|greenhouse-mail|greenhouse|bamboohr|lever|successfactors|smartrecruiters|icims|ashbyhq|workablemail|workable|teamtailor(?:-mail)?|avature|taleo|oraclecloud|jobvite|pinpointhq|staffologyhr|gmail|outlook)\.[a-z.]+$/i;
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const core = name => { const all = words(name).split(' ').filter(Boolean), kept = all.filter(w => !LEGAL.has(w)); return kept.length ? kept : all; };

// The names a sender goes by: the mailbox (harwick@myworkday.com), the display name, and the employer's own domain.
function senderNames(fromName, fromAddress) {
  const [mailbox = '', domain = ''] = String(fromAddress).toLowerCase().split('@');
  const own = domain && !SYSTEM_DOMAIN.test(domain) ? domain.replace(/\.(?:co|org|ac|gov|com)\.[a-z]{2}$|\.[a-z]+$/, '').split('.').at(-1) : '';
  const cleaned = value => words(value).split(' ').filter(w => w && !GENERIC.has(w)).join(' ');
  return [...new Set([cleaned(mailbox), cleaned(fromName), cleaned(own)].filter(n => n.length >= 3))];
}

export function namesEmployer(organisation, {subject = '', text = '', fromName = '', fromAddress = ''}) {
  const name = core(organisation), joined = name.join('');
  if (joined.length < 2) return false;
  for (const sender of senderNames(fromName, fromAddress)) {
    const compact = sender.replace(/ /g, '');
    if (compact === joined || core(sender).join('') === joined) return true;
    if (compact.length >= 4 && compact === name[0]) return true; // "harwick" for Harwick Building Society
  }
  // In the message itself the name must follow "at", "to", "with"…, so an everyday word is not taken for an employer.
  const pattern = name.map(escape).join('[\\s,.&-]+'), exact = name.length === 1 && joined.length < 6;
  if (exact) {
    const written = flat(organisation).split(' ').find(w => words(w) === joined) || organisation;
    return new RegExp('\\b(?:at|to|with|in|joining|join|from)\\s+' + escape(flat(written)) + '(?![A-Za-z0-9])').test(flat(subject) + ' | ' + flat(text));
  }
  return new RegExp('\\b(?:at|to|with|in|joining|join|from)\\s+(?:the\\s+)?' + pattern + '(?![a-z0-9])', 'i').test(flat(subject) + ' | ' + flat(text));
}

// Words that may come just before a job title. Anything else ("Principal" before "Delivery Manager") means another job.
const BEFORE = new Set(['', 'for', 'the', 'a', 'an', 'of', 'our', 'your', 'position', 'role', 'job', 'vacancy', 'post', 'opening', 'as', 'to', 'application', 'applying', 'applied', 'received', 'confirmation', 'title', 'is', 'and', 're']);
// The words of the application's job title found in the email, or '' when it is not named.
export function namedTitle(jobTitle, {subject = '', text = ''}) {
  const full = words(jobTitle), short = words(String(jobTitle || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/\s[-–—|]\s/)[0]);
  for (const title of [...new Set([full, short])].filter(t => t.includes(' '))) {
    for (const part of [subject, ...String(text).split(/[\r\n.!?;:]+/), text]) {
      const hay = ' ' + words(part) + ' ';
      for (let at = hay.indexOf(' ' + title + ' '); at >= 0; at = hay.indexOf(' ' + title + ' ', at + 1)) {
        const before = hay.slice(0, at).trim().split(' ').at(-1);
        if (BEFORE.has(before) || /^\w*\d\w*$/.test(before)) return title;
      }
    }
  }
  return '';
}

// applications: [{reviewId, organisation, jobTitle, createdAt, route, applied, reference, messageId}].
// strong: one career-portal application fits by employer and job title (or reference). possible: you choose. none: not matched.
// Several possible ones come newest first; likely is the one saved last before the email came, or '' when two tie.
// done: it belongs to an application you have already ticked.
export function matchConfirmation(email, applications) {
  const at = Number(email.receivedAt) || 0;
  const known = applications.find(a => a.messageId && a.messageId === email.messageId);
  if (known) return {result: 'done', reviewIds: [known.reviewId]};
  const eligible = applications.filter(a => a.route !== 'none' && !(Date.parse(new Date(a.createdAt || 0)) > at));
  const employer = eligible.filter(a => namesEmployer(a.organisation, email)).map(a => {
    const reference = words(a.reference);
    return {...a, title: namedTitle(a.jobTitle, email), referenced: reference.length >= 5 && (' ' + words(email.subject + ' ' + email.text) + ' ').includes(' ' + reference + ' ')};
  });
  if (!employer.length) return {result: 'none', reviewIds: []};
  // The longest title wins: "Principal Delivery Manager" is not also "Delivery Manager".
  const longest = Math.max(...employer.map(a => a.title.length));
  const referenced = employer.filter(a => a.referenced);
  const exact = referenced.length ? referenced : employer.filter(a => a.title && a.title.length === longest);
  if (exact.length === 1) {
    if (exact[0].applied) return {result: 'done', reviewIds: [exact[0].reviewId]};
    return {result: exact[0].route === 'portal' ? 'strong' : 'possible', reviewIds: [exact[0].reviewId]};
  }
  const list = exact.length ? exact : employer, saved = a => Date.parse(new Date(a.createdAt || 0)) || 0;
  const open = list.filter(a => !a.applied).sort((a, b) => saved(b) - saved(a));
  const likely = open.length > 1 && saved(open[0]) > saved(open[1]) ? open[0].reviewId : '';
  return open.length ? {result: 'possible', reviewIds: open.map(a => a.reviewId), likely} : {result: 'done', reviewIds: list.map(a => a.reviewId)};
}
