// Suggests which ready scenarios best fit one advert, before polishing: requirement themes the advert asks for,
// the themes its role type needs, and a matching sector. Local and free; a suggestion for the owner to review, never
// proof and never a selection by itself.
import {themesIn, themeLabel, scenarioThemes, draftRequirements, classifyEvidenceRequirement, hasTerm} from './rank-evidence.js';

export const SECTORS = Object.freeze([
  {id: 'public', label: 'Public sector', terms: ['public sector', 'public service', 'public services', 'government', 'civil service', 'NHS', 'GDS', 'Home Office', 'HMRC', 'DWP', 'NS&I', 'local authority', 'central government', 'security classification', 'SC clearance', 'security clearance', 'Ministry of Defence']},
  {id: 'defence', label: 'Defence and aerospace', terms: ['defence', 'defense', 'aerospace', 'aviation', 'Ministry of Defence', 'military']},
  {id: 'manufacturing', label: 'Manufacturing and engineering', terms: ['manufacturing', 'Teamcenter', 'PLM', 'industrial', 'engineering systems']},
  {id: 'banking', label: 'Banking and payments', terms: ['bank', 'banking', 'payments', 'core banking', 'financial services', 'FCA', 'fintech', 'lending']},
  {id: 'insurance', label: 'Insurance', terms: ['insurance', 'insurer', 'underwriting']},
  {id: 'energy', label: 'Energy and utilities', terms: ['energy', 'oil and gas', 'utilities', 'renewables']},
  {id: 'media', label: 'Media and telecoms', terms: ['media', 'telecommunications', 'telecoms', 'broadcast', 'broadband']},
  {id: 'betting', label: 'Betting and gaming', terms: ['betting', 'gaming', 'gambling']}
]);
const SECTOR_BY_ID = new Map(SECTORS.map(s => [s.id, s]));
export const sectorsIn = text => { const t = String(text || ''); return t.trim() ? SECTORS.filter(s => s.terms.some(term => hasTerm(t, term))).map(s => s.id) : []; };

// Role types, most specific first. Each lists the requirement themes that role leads with.
export const ROLE_FOCUS = Object.freeze([
  {id: 'technical-pm', label: 'Technical Project Manager', pattern: /\btechnical\s+(?:project|programme|program)\s+manager\b|\btechnical\s+PM\b/i, themes: ['integration', 'live', 'raid', 'infrastructure', 'governance']},
  {id: 'enterprise-agile-coach', label: 'Enterprise Agile Coach', pattern: /\benterprise\s+agile\s+coach\b|\bagile\s+transformation\s+coach\b/i, themes: ['capability', 'transformation', 'methods', 'stakeholders', 'distributed']},
  {id: 'enterprise-delivery', label: 'Enterprise Delivery Lead', pattern: /\benterprise\s+delivery\b|\bhead\s+of\s+delivery\b|\bdelivery\s+director\b/i, themes: ['governance', 'budget', 'reporting', 'stakeholders', 'raid']},
  {id: 'agile-coach-rte', label: 'Agile Coach / RTE / Scrum Master', pattern: /\brelease\s+train\b|\bRTE\b|\bscrum\s*master\b|\bagile\s+coach\b/i, themes: ['methods', 'distributed', 'capability', 'prioritisation', 'transformation']},
  {id: 'transformation', label: 'Transformation / Change Lead', pattern: /\btransformation\b|\bchange\s+(?:lead|manager)\b/i, themes: ['transformation', 'capability', 'stakeholders', 'live']},
  {id: 'agile-delivery', label: 'Agile Delivery Lead / Manager', pattern: /\bagile\s+delivery\b|\bdelivery\s+lead\b/i, themes: ['methods', 'raid', 'live', 'reporting', 'stakeholders']},
  {id: 'programme', label: 'Programme / Project Manager', pattern: /\bprogramme\b|\bprogram\s+manager\b|\bproject\s+manager\b|\bPMO\b/i, themes: ['governance', 'raid', 'budget', 'reporting', 'stakeholders']},
  {id: 'delivery-manager', label: 'Delivery Manager', pattern: /\bdelivery\s+manager\b/i, themes: ['raid', 'budget', 'supplier', 'live', 'reporting', 'governance']}
]);
export const roleFocusOf = text => ROLE_FOCUS.find(r => r.pattern.test(String(text || ''))) || null;

const AI = /\b(?:AI|ML|LLM|GenAI|machine learning|artificial intelligence|copilot|agents?)\b/i;
const METRIC = /[£$€]\s?\d|\d[\d,.]*\s?(?:%|k\b|m\b|bn\b)|\d[\d,.]*\+?\s?(?:people|teams|per cent)/i;
const ORG_SUFFIX = /^(?:the|uk|ltd|limited|plc|group|inc)$/;
const orgKey = name => String(name || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w && !ORG_SUFFIX.test(w)).join(' ');

// choices: [{key, organisation, approvedWording, themes (owner tags), sectors (ids)}]. Your tags decide a scenario's themes;
// only an untagged scenario falls back to themes suggested by its wording. Advert themes come from each requirement's own words. Returns a score, reasons and a
// suggested flag per choice (up to max employers, at most two scenarios each), plus what the advert asks for that no choice covers.
// Closeness to the advert, relative to the best scenario for it, so the ranking reads at a glance.
export function closenessLabel(score, top) {
  if (!(score > 0) || !(top > 0)) return 'Not a match';
  const r = score / top;
  return r >= 0.85 ? 'Extremely close' : r >= 0.6 ? 'Very close' : r >= 0.35 ? 'Close' : 'Loosely related';
}
export function matchEvidenceToAdvert({choices = [], jobDescriptionText = '', jobTitle = '', max = 4} = {}) {
  const jd = String(jobDescriptionText || '').slice(0, 30000);
  const empty = {available: false, role: null, sectors: [], clearanceRequired: false, ranked: choices.map(c => ({key: c.key, score: 0, reasons: [], suggested: false})), uncovered: []};
  if (jd.trim().length < 40) return empty;
  let requirements = [];
  try { requirements = draftRequirements(jd, 'Delivery Leadership'); } catch { requirements = []; }
  const wanted = new Map();
  let clearanceRequired = /\b(?:SC|DV|BPSS)\s+(?:clearance|cleared|vetting)\b|\bsecurity clearance\b/i.test(jd);
  for (const r of requirements) {
    if (classifyEvidenceRequirement(r.text).checks.some(c => c.kind === 'clearance')) { clearanceRequired = true; continue; }
    for (const id of themesIn(r.text)) wanted.set(id, Math.max(wanted.get(id) || 0, r.weight));
  }
  const role = roleFocusOf(jobTitle) || roleFocusOf(jd.slice(0, 400));
  const advertSectors = sectorsIn(jd), jdAi = AI.test(jd);
  const scored = choices.map((c, index) => {
    const t = scenarioThemes({themes: c.themes, approvedWording: c.approvedWording}), themes = t.tagged.length ? t.tagged : t.suggested, sectors = Array.isArray(c.sectors) ? c.sectors : [];
    const themeHits = themes.filter(id => wanted.has(id)), roleHits = role ? themes.filter(id => role.themes.includes(id)) : [], sectorHits = sectors.filter(id => advertSectors.includes(id));
    const publicForClearance = clearanceRequired && sectors.includes('public');
    let score = themeHits.reduce((sum, id) => sum + 2 * wanted.get(id), 0) + 1.5 * roleHits.length + 3 * sectorHits.length + (publicForClearance ? 2 : 0) + (METRIC.test(c.approvedWording) ? 1 : 0);
    if (!jdAi && AI.test(c.approvedWording)) score -= 2;
    const reasons = [];
    if (themeHits.length) reasons.push('Advert asks for: ' + themeHits.map(themeLabel).join(', '));
    if (roleHits.length) reasons.push(role.label + ' focus: ' + roleHits.map(themeLabel).join(', '));
    if (sectorHits.length) reasons.push('Same sector: ' + sectorHits.map(id => SECTOR_BY_ID.get(id).label).join(', '));
    if (publicForClearance) reasons.push('Public-sector work, and the advert asks for security clearance');
    if (!jdAi && AI.test(c.approvedWording)) reasons.push('AI-focused example; this advert does not ask for AI');
    return {key: c.key, index, org: orgKey(c.organisation), themes, matched: themeHits.length + sectorHits.length > 0, score: Math.round(score * 10) / 10, reasons};
  });
  const order = scored.slice().sort((a, b) => b.score - a.score || a.index - b.index), picked = new Set(), orgs = new Set();
  for (const s of order) { if (picked.size >= max) break; if (s.score <= 0 || !s.matched || !s.org || orgs.has(s.org)) continue; picked.add(s.key); orgs.add(s.org); }
  // Too strict on its own: when fewer than max employers match the advert directly, the next best from other employers
  // make up the list: only scenarios with some match (score above zero), and AI work for an advert that does not ask
  // for AI only when nothing else is left.
  const offTopic = s => s.reasons.some(r => /does not ask for AI/.test(r));
  for (const lastResort of [false, true]) for (const s of order) {
    if (picked.size >= max) break;
    if (s.score <= 0 || !s.org || orgs.has(s.org) || offTopic(s) !== lastResort) continue;
    picked.add(s.key); orgs.add(s.org); s.reasons.push('Next best match, added so you have ' + max + ' employers to choose from');
  }
  const top = order[0]?.score || 0;
  // A letter combines up to two scenarios per employer, so a second one that is Extremely or Very close is suggested too,
  // and the list is made up to at least max scenarios from the next best, never more than max employers.
  const PER_EMPLOYER = 2, perOrg = new Map();
  for (const s of order) if (picked.has(s.key)) perOrg.set(s.org, (perOrg.get(s.org) || 0) + 1);
  const add = (s, reason) => { picked.add(s.key); orgs.add(s.org); perOrg.set(s.org, (perOrg.get(s.org) || 0) + 1); s.reasons.push(reason); };
  for (const s of order) {
    if (picked.has(s.key) || !s.org || !orgs.has(s.org) || (perOrg.get(s.org) || 0) >= PER_EMPLOYER || !(s.score >= 0.6 * top && s.score > 0)) continue;
    add(s, 'Also ' + closenessLabel(s.score, top).toLowerCase() + '; the letter combines up to two scenarios per employer');
  }
  for (const s of order) {
    if (picked.size >= max) break;
    if (picked.has(s.key) || s.score <= 0 || !s.org || (perOrg.get(s.org) || 0) >= PER_EMPLOYER || (!orgs.has(s.org) && orgs.size >= max)) continue;
    add(s, 'Next best match, added so you have at least ' + max + ' to choose from');
  }
  const covered = new Set(scored.flatMap(s => s.themes));
  return {
    available: true,
    role: role ? {id: role.id, label: role.label} : null,
    sectors: advertSectors.map(id => SECTOR_BY_ID.get(id).label),
    clearanceRequired,
    ranked: order.map(s => ({key: s.key, score: s.score, closeness: closenessLabel(s.score, top), reasons: s.reasons, suggested: picked.has(s.key)})),
    uncovered: [...wanted].filter(([id]) => !covered.has(id)).sort((a, b) => b[1] - a[1]).map(([id, weight]) => ({label: themeLabel(id), essential: weight === 3}))
  };
}
