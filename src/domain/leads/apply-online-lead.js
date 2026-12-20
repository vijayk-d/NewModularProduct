// Apply-online leads (docs/apply-online-leads-design.md): a reply that says "apply on our careers site" or "join our
// talent community" is a lead worth following up. Pure rules: is a reply a lead, which links it gives and what each is,
// and when to check back. Time is passed in.
import {ownPart, topicById} from '../replies/recruiter-response-topics.js';

export const DEFAULT_LOOK_BACK_DAYS = 14;
export const MAX_LOOK_BACK_DAYS = 90;
export const DEFAULT_CHECK_AGAIN_DAYS = 14;
const DAY = 86400000;

// Beyond the Reply assistant's "Asked you to apply online" cues: talent pools, job alerts and "no speculative CVs".
const EXTRA_CUES = [/talent (?:community|pool|network)/i, /(?:join|sign up (?:to|for)) our (?:talent|candidate)/i, /job alerts?/i,
  /(?:don't|do not|doesn't|does not|cannot|can't) (?:keep|hold|accept|consider) (?:speculative|unsolicited)/i, /speculative (?:CVs?|applications?)/i,
  /(?:open|current|all our) (?:roles|positions|vacancies) are (?:listed|advertised|posted)/i, /check (?:back|our careers)/i];

export function isApplyOnlineLead(message) {
  const own = ownPart(message);
  return [...topicById('apply-online').cues, ...EXTRA_CUES].some(cue => cue.test(own));
}

const ATS_HOSTS = /(?:^|\.)(?:ashbyhq\.com|greenhouse\.io|lever\.co|workable\.com|smartrecruiters\.com|myworkdayjobs\.com|workday\.com|teamtailor\.com|recruitee\.com|bamboohr\.com|jobvite\.com|icims\.com|personio\.(?:de|com)|pinpointhq\.com|applytojob\.com|successfactors\.(?:com|eu)|taleo\.net|oraclecloud\.com)$/i;

// What a link is: a talent community or job-alert form, one specific role, the careers page, or something else.
export function linkKind(url) {
  let u;
  try { u = new URL(url); } catch { return 'other'; }
  const where = (u.pathname + u.search).toLowerCase();
  if (/talent[-_ ]?(?:community|pool|network)|job[-_ ]?alerts?|join[-_ ]?us\b|stay[-_ ]?in[-_ ]?touch|general[-_ ]?application/.test(where)) return 'talent-community';
  if (/\/(?:jobs?|positions?|vacanc(?:y|ies)|roles?|openings?|careers?)\/[^/?#]*\d[^/?#]*|\/(?:o|j|job)\/[a-z0-9-]{6,}|[?&](?:gh_jid|jobid|job_id|jid)=/.test(where) && !/\/form\//.test(where)) return 'role';
  if (/career|jobs|vacanc|join|work[-_ ]?(?:with|for)[-_ ]?us|opportunit|hiring/.test(where) || /^(?:careers?|jobs)\./i.test(u.hostname) || ATS_HOSTS.test(u.hostname)) return 'careers';
  return 'other';
}

export const LINK_LABELS = Object.freeze({careers: 'Careers page', 'talent-community': 'Talent community or job alerts', role: 'A specific role', other: 'Other link'});
const LINK_ORDER = ['role', 'careers', 'talent-community', 'other'];
const NOT_A_LEAD_LINK = /(?:^|\.)(?:linkedin\.com|facebook\.com|twitter\.com|x\.com|instagram\.com|youtube\.com|google\.com|gstatic\.com|mailtrack\.io|mailsuite\.com)$|unsubscribe|privacy|cookie|\.(?:png|jpe?g|gif|svg)(?:$|\?)/i;

// The https links in their own words, labelled and in a useful order (a role first, then the careers page).
export function leadLinks(message, limit = 6) {
  const own = ownPart(message), seen = new Set(), out = [];
  for (const raw of own.match(/https:\/\/[^\s<>"')\]]+/g) || []) {
    const url = raw.replace(/[.,;:!?]+$/, '');
    let u;
    try { u = new URL(url); } catch { continue; }
    if (u.username || u.password || NOT_A_LEAD_LINK.test(u.hostname) || NOT_A_LEAD_LINK.test(u.pathname)) continue;
    const key = u.href.replace(/\/$/, '');
    if (seen.has(key)) continue;
    seen.add(key);
    const kind = linkKind(u.href);
    out.push({url: u.href, kind, label: LINK_LABELS[kind]});
  }
  return out.sort((a, b) => LINK_ORDER.indexOf(a.kind) - LINK_ORDER.indexOf(b.kind)).slice(0, limit);
}

// Two or three lines of their own words for the card.
export function leadExcerpt(message, max = 280) {
  const text = ownPart(message).replace(/https:\/\/\S+/g, '').split(/\n/).map(l => l.trim())
    .filter(l => l && !/^(?:hi|hello|dear)\b/i.test(l) && !/^(?:best|kind|warm)?\s*(?:regards|wishes|thanks)\b/i.test(l)).join(' ').replace(/\s+/g, ' ').trim();
  return text.length > max ? text.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : text;
}

// The organisation: the application's, else the sender's email domain ("careers@percona.com" gives "Percona").
export function leadOrganisation(applicationName, fromAddress) {
  const named = String(applicationName || '').trim();
  if (named) return named;
  const domain = String(fromAddress || '').split('@')[1] || '';
  const name = domain.replace(/^(?:mail|email|careers|jobs|hr|talent|recruitment)\./i, '').split('.')[0] || '';
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : 'Unknown organisation';
}

export function lookBackDays(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_LOOK_BACK_DAYS) : DEFAULT_LOOK_BACK_DAYS;
}

// When to check their careers page again: a date you chose, else 14 days after the reply. Dates are YYYY-MM-DD.
export function checkAgainOn(receivedAt, days = DEFAULT_CHECK_AGAIN_DAYS) {
  const at = Number(receivedAt) || Date.parse(receivedAt) || 0;
  return new Date(at + days * DAY).toISOString().slice(0, 10);
}

export const isDue = (lead, today) => Boolean(lead.checkAgainOn) && !lead.hidden && String(lead.checkAgainOn) <= String(today);
