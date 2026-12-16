// Who is ticked for you among an application's imported contacts: quality over quantity.
// The job poster first, then a few recruiters or talent people, then decision-makers in your areas, ranked by closeness
// to the advert. Then, if you set a limit for others, the most senior of everyone else. The rest are listed but not ticked. Someone emailed recently is shown, not ticked; nothing is blocked.
// Pure: time and history are passed in.

export const AREAS = Object.freeze({
  delivery: /\bdelivery\b/i,
  programme: /\bprogram(?:me)?s?\b/i,
  pmo: /\b(?:pmo|portfolio|project management office|projects?)\b/i,
  change: /\bchange\b/i,
  transformation: /\btransformation\b/i,
  digital: /\bdigital\b|\bcdo\b/i,
  // "IT" only in capitals, so the word "it" in a headline does not count.
  technology: {test: t => /\b(?:technology|tech|information technology|engineering|software|platforms?|cto|cio|ctio)\b/i.test(t) || /\bIT\b/.test(t)}
});
export const DEFAULT_SETTINGS = Object.freeze({recruiters: 5, decisionMakers: 10, others: 0, areas: Object.keys(AREAS), recentDays: 14});

const EXCLUDED = /\b(?:assistant to|intern|internship|student|graduate|apprentice|former|ex-|retired)\b/i;
const RECRUITER = /\b(?:recruit(?:er|ers|ment|ing)?|talent|resourcing|hiring|headhunter|people (?:lead|manager|partner)|hr (?:lead|manager|business partner)|human resources)\b/i;
const GENERAL_SENIOR = /\b(?:ceo|coo|chief executive|chief operating|managing director|founder|co-founder|president|general manager|owner)\b/i;
const SENIORITY = [
  [5, /\b(?:chief|c[a-z]{1,2}o|president|founder|co-founder|owner)\b/i],
  [4, /\b(?:vp|vice[- ]president|managing director|director|partner)\b/i],
  [3, /\bhead\b/i],
  [2, /\b(?:principal|senior manager|lead|manager)\b/i]
];
const BAND_SENIOR = 3;

export function seniority(role) {
  const r = String(role || '');
  for (const [level, re] of SENIORITY) if (re.test(r)) return level;
  return 0;
}

export function areasIn(text, areas = DEFAULT_SETTINGS.areas) {
  const t = String(text || '');
  return areas.filter(a => AREAS[a]?.test(t));
}

// 'recruiter', 'decision' (a leader in one of your areas, or a senior general leader), 'other' (a leader elsewhere) or 'none'.
export function classifyRole(role, areas = DEFAULT_SETTINGS.areas) {
  const r = String(role || '');
  if (!r.trim() || EXCLUDED.test(r)) return 'none';
  if (RECRUITER.test(r)) return 'recruiter';
  const level = seniority(r);
  if (!level) return 'none';
  if (areasIn(r, areas).length) return 'decision';
  if (GENERAL_SENIOR.test(r)) return 'decision';
  return 'other';
}

export function normaliseSettings(value = {}) {
  const int = (v, d, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 && n <= max ? n : d; };
  const areas = Array.isArray(value.areas) ? [...new Set(value.areas.map(String).filter(a => a in AREAS))] : DEFAULT_SETTINGS.areas;
  return {recruiters: int(value.recruiters, DEFAULT_SETTINGS.recruiters, 50), decisionMakers: int(value.decisionMakers, DEFAULT_SETTINGS.decisionMakers, 50),
    others: int(value.others, DEFAULT_SETTINGS.others, 50),
    areas: areas.length ? areas : [...DEFAULT_SETTINGS.areas], recentDays: int(value.recentDays, DEFAULT_SETTINGS.recentDays, 365)};
}

const DAY = 86400000;
const shortDate = ms => new Date(ms).toLocaleDateString('en-GB', {day: 'numeric', month: 'short', timeZone: 'UTC'});

// History for one address: [{at (ms), jobTitle, outcome}] → the latest entry, whether it is recent, and a line to show.
export function contactHistory(entries = [], {now, recentDays = DEFAULT_SETTINGS.recentDays} = {}) {
  const list = entries.filter(e => Number.isFinite(Number(e?.at))).sort((a, b) => b.at - a.at);
  if (!list.length) return null;
  const last = list[0], recent = now - last.at < recentDays * DAY;
  const more = list.length > 1 ? ` (${list.length} emails in total)` : '';
  const text = `Emailed ${shortDate(last.at)}${last.jobTitle ? ' for ' + last.jobTitle : ''}${last.outcome ? '; application outcome: ' + last.outcome : ''}${more}`;
  return {recent, lastAt: last.at, count: list.length, text};
}

// contacts: [{contactId, role, email, emailSource, isJobPoster}] — one entry per person, with the address that would be used.
// history: Map(lowercase email → entries). Returns Map(contactId → {group, tick, rank, reason, history}).
export function targetingPlan(contacts, {jobTitle = '', settings = DEFAULT_SETTINGS, history = new Map(), now}) {
  const s = normaliseSettings(settings), advertAreas = areasIn(jobTitle, s.areas), plan = new Map();
  const people = [];
  for (const c of contacts) {
    if (!c?.contactId || plan.has(c.contactId)) continue;
    const h = contactHistory(history.get(String(c.email || '').toLowerCase()) || [], {now, recentDays: s.recentDays});
    const group = c.isJobPoster ? 'poster' : classifyRole(c.role, s.areas);
    const entry = {group, tick: false, rank: 0, reason: '', history: h, excluded: EXCLUDED.test(String(c.role || ''))};
    plan.set(c.contactId, entry);
    people.push({c, entry});
  }
  const found = c => (/^(?:inferred|pattern|unknown|)$/i.test(String(c.emailSource || '')) ? 1 : 0); // guessed from the company's pattern ranks after found or typed
  const decisionKey = ({c}) => {
    const level = seniority(c.role), roleAreas = areasIn(c.role, s.areas);
    const tier = roleAreas.some(a => advertAreas.includes(a)) ? 0 : roleAreas.length ? 1 : 2;
    return [level >= BAND_SENIOR ? 0 : 1, tier, -level, found(c)];
  };
  const compare = (key) => (a, b) => { const x = key(a), y = key(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
  const pick = (group, limit, key, label, inGroup = p => p.entry.group === group) => {
    const list = people.filter(inGroup).sort(compare(key));
    let ticked = 0;
    list.forEach((p, i) => {
      p.entry.rank = i + 1;
      if (!p.c.email) { p.entry.reason = 'No email address yet.'; return; }
      if (p.entry.history?.recent) { p.entry.reason = `Not ticked: emailed in the last ${s.recentDays} days. Tick to include.`; return; }
      if (ticked < limit) { ticked++; p.entry.tick = true; p.entry.reason = `Ticked for you: ${label}${group === 'poster' ? '' : ` (${ticked} of ${limit})`}.`; }
      else if (group === 'others') p.entry.reason = `Not ticked: the limit of ${limit} other contacts is reached. Tick to include.`;
      else p.entry.reason = `Not ticked: the limit of ${limit} ${label}s is reached. Tick to include.`;
    });
    return {matched: list.length, ticked};
  };
  const poster = pick('poster', Number.MAX_SAFE_INTEGER, () => [0], 'job poster');
  const recruiters = pick('recruiter', s.recruiters, ({c}) => [-seniority(c.role), found(c)], 'recruiter or talent contact');
  const decision = pick('decision', s.decisionMakers, decisionKey, 'decision-maker in your areas');
  // Everyone else, most senior first (leaders in your areas before others); interns, students and former staff are never ticked for you.
  const isOther = p => ['other', 'none'].includes(p.entry.group) && !p.entry.excluded;
  const othersPick = !s.others ? {matched: people.filter(isOther).length, ticked: 0} : pick('others', s.others, ({c}) => { const roleAreas = areasIn(c.role, s.areas); return [-seniority(c.role), roleAreas.some(a => advertAreas.includes(a)) ? 0 : roleAreas.length ? 1 : 2, String(c.role || '').trim() ? 0 : 1, found(c)]; },
    'other contact', isOther);
  for (const {entry} of people) if (entry.group === 'other' && !entry.reason) entry.reason = 'Not ticked: leader outside your areas. Tick to include.';
  for (const {entry} of people) delete entry.excluded;
  const others = people.filter(p => ['other', 'none'].includes(p.entry.group) && !p.entry.tick).length;
  return {plan, summary: {poster, recruiters, decision, othersPick, others, advertAreas, settings: s}};
}

export function summaryText({poster, recruiters, decision, othersPick, others, advertAreas, settings}) {
  const parts = [];
  if (poster.ticked) parts.push(poster.ticked === 1 ? 'the job poster' : `${poster.ticked} job posters`);
  parts.push(`${recruiters.ticked} of ${recruiters.matched} recruiter or talent contact${recruiters.matched === 1 ? '' : 's'} (limit ${settings.recruiters})`);
  parts.push(`${decision.ticked} of ${decision.matched} decision-maker${decision.matched === 1 ? '' : 's'} in your areas (limit ${settings.decisionMakers})`);
  if (settings.others && othersPick) parts.push(`${othersPick.ticked} of ${othersPick.matched} other contact${othersPick.matched === 1 ? '' : 's'} (limit ${settings.others})`);
  const focus = advertAreas.length ? ` Closest to this advert: ${advertAreas.join(', ')}.` : '';
  return `Ticked for you: ${parts.join(', ')}.${focus} ${others} other contact${others === 1 ? '' : 's'} listed but not ticked. Untick anyone you do not want, or tick anyone else.`;
}
