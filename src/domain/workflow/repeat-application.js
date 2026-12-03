// Possible repeat applications: the same role saved before under another LinkedIn ID, a repost, or the same role
// advertised by an agency. Pure and local: compares this application with your saved ones and explains each match.
// It only warns; applying again is your decision.
import {advertiserKey} from '../cover-letter/advertiser-relationship-evidence.js';

const TITLE_FILLER = new Set(['senior', 'sr', 'junior', 'jr', 'the', 'of', 'and', 'a', 'an', 'role', 'roles', 'job', 'contract', 'permanent', 'perm',
  'interim', 'fixed', 'term', 'ftc', 'hybrid', 'remote', 'uk', 'london', 'month', 'months', 'inside', 'outside', 'ir35']);
const words = text => String(text || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
export const titleKey = title => [...new Set(words(title).filter(w => !TITLE_FILLER.has(w) && !/^\d+$/.test(w)))].sort();
const jaccard = (a, b) => { if (!a.size || !b.size) return 0; let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n); };
// Five-word runs of the advert text: reposts and agency copies share most of them even when the heading changes.
const shingles = text => { const w = words(text), out = new Set(); for (let i = 0; i + 5 <= w.length; i++) out.add(w.slice(i, i + 5).join(' ')); return out; };
export function advertSimilarity(a, b) {
  if (String(a || '').length < 300 || String(b || '').length < 300) return 0;
  return Math.round(jaccard(shingles(a), shingles(b)) * 100) / 100;
}
const linkKey = link => { try { const u = new URL(String(link)); const id = /\/jobs\/view\/(?:[^/]*-)?(\d{6,})/.exec(u.pathname)?.[1]; return id ? 'linkedin:' + id : (u.hostname.replace(/^www\./, '') + u.pathname).replace(/\/+$/, '').toLowerCase(); } catch { return ''; } };
// Place words only: work pattern and country words say nothing about which office the role is in.
const PLACE_FILLER = new Set(['hybrid', 'remote', 'uk', 'united', 'kingdom', 'england', 'scotland', 'wales', 'gb', 'great', 'britain', 'office', 'onsite', 'on', 'site', 'based', 'home', 'working', 'flexible', 'and', 'or', 'with', 'in', 'the', 'days', 'day', 'week', 'per', 'a']);
export const placeKey = location => new Set(words(location).filter(w => !PLACE_FILLER.has(w) && !/^\d+$/.test(w)));
// Different places only when both name one and they share no place word (Leeds vs Manchester); unknown or remote is not a difference.
export const differentPlaces = (a, b) => { const x = placeKey(a), y = placeKey(b); if (!x.size || !y.size) return false; for (const w of x) if (y.has(w)) return false; return true; };
const sameOrg = (a, b) => { const x = advertiserKey(a), y = advertiserKey(b); return Boolean(x && y) && (x === y || x.startsWith(y + ' ') || y.startsWith(x + ' ')); };

// candidate and past items: {id, organisationName, jobTitle, jobDescriptionText, jobAdvertLink, jobLocation, savedAt}.
// The same role in a different location is a different application, unless the advert link is the same.
export function findRepeatApplications(candidate, past = [], {max = 3} = {}) {
  const t = titleKey(candidate.jobTitle), link = linkKey(candidate.jobAdvertLink), found = [];
  for (const p of past) {
    if (!p || p.id === candidate.id) continue;
    const sameLink = Boolean(link) && link === linkKey(p.jobAdvertLink);
    if (!sameLink && differentPlaces(candidate.jobLocation, p.jobLocation)) continue;
    const org = sameOrg(candidate.organisationName, p.organisationName);
    const pt = titleKey(p.jobTitle), titleScore = jaccard(new Set(t), new Set(pt)), title = t.length > 0 && titleScore >= 0.75;
    const text = advertSimilarity(candidate.jobDescriptionText, p.jobDescriptionText);
    const repeat = sameLink || text >= 0.6 || (org && title) || (org && text >= 0.35) || (title && text >= 0.35);
    if (!repeat) continue;
    const reasons = [];
    if (sameLink) reasons.push('same advert link');
    if (org) reasons.push('same organisation');
    if (title) reasons.push(titleScore === 1 ? 'same job title' : 'similar job title');
    if (placeKey(candidate.jobLocation).size && placeKey(p.jobLocation).size && !differentPlaces(candidate.jobLocation, p.jobLocation)) reasons.push('same location');
    if (text >= 0.35) reasons.push(`advert text ${Math.round(text * 100)}% the same`);
    const strength = (sameLink ? 4 : 0) + (text >= 0.6 ? 3 : text >= 0.35 ? 1 : 0) + (org ? 1 : 0) + (title ? 1 : 0);
    found.push({id: p.id, organisationName: String(p.organisationName || ''), jobTitle: String(p.jobTitle || ''), savedAt: p.savedAt || null, reasons, strength});
  }
  return found.sort((a, b) => b.strength - a.strength || String(b.savedAt || '').localeCompare(String(a.savedAt || ''))).slice(0, max);
}
