// Job Scout scoring: how worth pursuing an advert is, from data JobApp already holds. Pure; no I/O.
// Score 0-100 = role and evidence fit (50) + location and work pattern (20) + past outcomes (20) + freshness (10).
// A possible repeat application is not scored: it is set aside with the reason. Every reason comes from the factors.
import {titleKey, placeKey, findRepeatApplications} from '../workflow/repeat-application.js';
import {roleFamily, seniority} from '../insights/application-features.js';
import {advertiserKey} from '../cover-letter/advertiser-relationship-evidence.js';
import {boardIdsOf} from './job-boards.js';

export const WEIGHTS = Object.freeze({fit: 50, location: 20, outcomes: 20, freshness: 10});
// boards: the extra job boards you ticked (see job-boards.js); LinkedIn needs no tick.
export const DEFAULT_PREFERENCES = Object.freeze({places: [], patterns: {remote: 1, hybrid: 1, onsite: 0.5, unknown: 0.6}, excludeTerms: [], minScore: 45, boards: []});
const DAY = 86400000, FRESH_DAYS = 14, TOP = 12;
// The same filler list the evidence catalogue uses, so "matches 8/12" means what it means on the review page.
const FILLER = new Set('with that this from have will your their they them into across within over more also about such other which what when where would should could able ability strong skills using through been were being ensure including work working role experience well very must make made than only each both these those there here some most many much just like based high level good great part time year years'.split(' '));
export const terms = text => new Set((String(text || '').toLowerCase().match(/[a-z][a-z-]{3,}/g) || []).filter(t => !FILLER.has(t)));
const clamp = v => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
const jaccard = (a, b) => { const x = new Set(a), y = new Set(b); if (!x.size || !y.size) return 0; let n = 0; for (const w of x) if (y.has(w)) n++; return n / (x.size + y.size - n); };
const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function normalisePreferences(p = {}) {
  const list = (v, n) => (Array.isArray(v) ? v : String(v || '').split(/[,\n]/)).map(x => String(x).replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, n).map(x => x.slice(0, 60));
  const w = v => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(1, Math.round(n * 100) / 100)) : null; };
  const patterns = {...DEFAULT_PREFERENCES.patterns};
  for (const k of Object.keys(patterns)) { const v = w(p?.patterns?.[k]); if (v !== null) patterns[k] = v; }
  const min = Number(p?.minScore);
  return {places: list(p?.places, 20), patterns, excludeTerms: list(p?.excludeTerms, 30), minScore: Number.isFinite(min) ? Math.max(0, Math.min(100, Math.round(min))) : DEFAULT_PREFERENCES.minScore, boards: boardIdsOf(p?.boards)};
}

// Role and evidence fit. cvs: [{roleCode, roleName, statements: [text]}]. With the full advert, evidence counts for more.
export function roleFit(advert, cvs = []) {
  const advertTerms = terms([advert.title, advert.text].join(' '));
  const titleWords = titleKey(advert.title), family = roleFamily(advert.title);
  const full = advert.hasDescription === true;
  let best = null;
  for (const cv of cvs) {
    if (!cv?.roleCode) continue;
    const roleName = cv.roleName || cv.roleCode, fam = roleFamily(roleName);
    const title = Math.max(jaccard(titleWords, titleKey(roleName)), family !== 'other' && family === fam ? 0.7 : 0);
    const rel = (cv.statements || []).map(s => { let n = 0; for (const t of terms(s)) if (advertTerms.has(t)) n++; return n; }).sort((a, b) => b - a).slice(0, TOP);
    const matched = rel.filter(n => n > 0).length, out = Math.min(TOP, rel.length);
    const evidence = out ? matched / TOP : 0;
    const value = full ? 0.3 * title + 0.7 * evidence : 0.5 * title + 0.5 * evidence;
    if (!best || value > best.value) best = {roleCode: cv.roleCode, roleName, value: clamp(value), title: Math.round(title * 100) / 100, matched, out};
  }
  return best || {roleCode: '', roleName: '', value: 0, title: 0, matched: 0, out: 0};
}

export function locationFit(advert, prefs = DEFAULT_PREFERENCES) {
  const pattern = ['remote', 'hybrid', 'onsite'].includes(advert.workPattern) ? advert.workPattern : 'unknown';
  const weight = prefs.patterns[pattern] ?? 0.6;
  const where = placeKey(advert.location), wanted = new Set(prefs.places.flatMap(p => [...placeKey(p)]));
  let place = 0.7, inPlaces = null;
  if (pattern === 'remote') place = 1;
  else if (wanted.size && where.size) { inPlaces = [...where].some(w => wanted.has(w)); place = inPlaces ? 1 : 0.2; }
  else if (wanted.size) place = 0.6;
  return {value: clamp(weight * place), pattern, inPlaces};
}

// history: [{jobTitle, organisation, outcome, opens, clicks}] from saved applications. Neutral (0.5) without similar roles.
const OUTCOME_VALUE = {offer: 1, interview: 1, recruiter_replied: 0.8, withdrawn: 0.4, rejected: 0.3, no_reply: 0.1};
export function outcomeFit(advert, history = []) {
  const t = titleKey(advert.title), fam = roleFamily(advert.title), level = seniority(advert.title), org = advertiserKey(advert.company);
  const values = [];
  let replies = 0;
  for (const h of history) {
    const similar = jaccard(t, titleKey(h.jobTitle)) >= 0.5 || (fam !== 'other' && fam === roleFamily(h.jobTitle) && level === seniority(h.jobTitle)) || (org && org === advertiserKey(h.organisation));
    if (!similar) continue;
    let v = OUTCOME_VALUE[h.outcome];
    if (v === undefined) v = Number(h.clicks) > 0 ? 0.5 : Number(h.opens) > 0 ? 0.35 : undefined;
    if (v === undefined) continue;
    if (v >= 0.8) replies++;
    values.push(v);
  }
  if (!values.length) return {value: 0.5, similar: 0, replies: 0};
  return {value: clamp(values.reduce((a, b) => a + b, 0) / values.length), similar: values.length, replies};
}

export function freshness(advert, now = Date.now()) {
  const at = Date.parse(advert.receivedAt || '');
  if (!Number.isFinite(at)) return {value: 0.5, days: null};
  const days = Math.max(0, Math.floor((now - at) / DAY));
  return {value: clamp(1 - days / FRESH_DAYS), days};
}

const PATTERN_WORD = {remote: 'remote', hybrid: 'hybrid', onsite: 'on-site', unknown: ''};
function reasonText(fit, loc, out, advert, excluded) {
  const parts = [];
  if (excluded) parts.push(`title contains "${excluded}" (on your exclude list)`);
  if (fit.roleCode) parts.push(fit.out ? `matches ${fit.roleCode} evidence ${fit.matched}/${TOP}` : `closest CV ${fit.roleCode} (no evidence statements read)`);
  else parts.push('no CV to compare');
  if (fit.title >= 0.7) parts.push(`title close to ${fit.roleName}`);
  const where = String(advert.location || '').split(',')[0].trim();
  const pattern = PATTERN_WORD[loc.pattern];
  parts.push([pattern, where].filter(Boolean).join(' ') + (loc.inPlaces === false ? ' (outside your places)' : '') || 'location not given');
  if (out.similar && out.value >= 0.6) parts.push(`similar to roles that got replies (${out.replies} of ${out.similar})`);
  else if (out.similar >= 3 && out.value <= 0.2) parts.push(`similar roles have not had replies (${out.similar})`);
  return parts.filter(Boolean).join(', ');
}

// One advert: {title, company, location, workPattern, text, hasDescription, receivedAt}. Returns score, band, factors and reason.
export function scoreAdvert(advert, {cvs = [], history = [], preferences = DEFAULT_PREFERENCES, now = Date.now()} = {}) {
  const prefs = normalisePreferences(preferences);
  const fit = roleFit(advert, cvs), loc = locationFit(advert, prefs), out = outcomeFit(advert, history), fresh = freshness(advert, now);
  const excluded = prefs.excludeTerms.find(term => new RegExp('\\b' + esc(term) + '\\b', 'i').test(String(advert.title || ''))) || '';
  let score = WEIGHTS.fit * fit.value + WEIGHTS.location * loc.value + WEIGHTS.outcomes * out.value + WEIGHTS.freshness * fresh.value;
  if (excluded) score *= 0.4;
  score = Math.round(score);
  const band = excluded || score < prefs.minScore ? 'weak' : score >= 70 ? 'strong' : 'good';
  return {score, band, cvRoleCode: fit.roleCode, reason: reasonText(fit, loc, out, advert, excluded),
    factors: {fit: Math.round(WEIGHTS.fit * fit.value), location: Math.round(WEIGHTS.location * loc.value), outcomes: Math.round(WEIGHTS.outcomes * out.value), freshness: Math.round(WEIGHTS.freshness * fresh.value),
      evidenceMatched: fit.matched, evidenceOutOf: TOP, similarRoles: out.similar, ageDays: fresh.days}};
}

// Already applied or imported: the repeat check against saved applications and stored imports (same LinkedIn ID first).
// past: [{id, organisationName, jobTitle, jobDescriptionText, jobAdvertLink, jobLocation, savedAt, kind}].
export function alreadySeen(advert, past = []) {
  const candidate = {id: 'scout:' + (advert.jobId || ''), organisationName: advert.company, jobTitle: advert.title, jobDescriptionText: advert.text || '', jobAdvertLink: advert.link, jobLocation: advert.location};
  const [match] = findRepeatApplications(candidate, past, {max: 1});
  if (!match) return null;
  const kind = past.find(p => p.id === match.id)?.kind === 'import' ? 'imported' : 'applied';
  return {id: match.id, kind, reasons: match.reasons, label: `${kind === 'imported' ? 'Already imported' : 'Already applied'}: ${match.jobTitle || 'role'}${match.organisationName ? ' at ' + match.organisationName : ''} (${match.reasons.join(', ')})`};
}

// The ranked shortlist: repeats set aside, the rest highest score first.
export function rankAdverts(adverts = [], context = {}) {
  return adverts.map(a => {
    const seen = alreadySeen(a, context.past || []);
    if (seen) return {...a, score: 0, band: 'seen', reason: seen.label, seen, factors: null, cvRoleCode: ''};
    return {...a, ...scoreAdvert(a, context), seen: null};
  }).sort((x, y) => (x.band === 'seen') - (y.band === 'seen') || y.score - x.score || String(y.receivedAt || '').localeCompare(String(x.receivedAt || '')));
}
