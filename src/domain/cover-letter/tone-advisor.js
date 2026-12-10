// Tone advisor, phase 1: suggests a letter tone from the advert, with the reasons, and never changes the tone you chose.
// Pure rules: no provider call, no cost. Weights are starting guesses to tune on real adverts.
// "Professional and evidence-led" is the default and wins whenever the
// signals are weak or close. Design: the research report "Cover letter tone selection" (2026-12-10), phase 1 of 5.

import {stratumOf} from './tone-outcomes.js';

export const TONE_ADVISOR_VERSION = 'tone-advisor-v1';
export const TONE_IDS = Object.freeze(['problem-solver', 'professional', 'confident', 'warm', 'concise', 'executive', 'consultative', 'collaborative', 'technical']);

// Words in the advert that point to a tone. Each list scores up to LEXICON_MAX by how many different words appear.
const LEXICONS = Object.freeze({
  technical: {what: 'technical delivery', words: ['jira', 'confluence', 'ci/cd', 'devops', 'cloud', 'aws', 'azure', 'gcp', 'api', 'apis', 'architecture', 'sdlc', 'release management', 'technical', 'engineering', 'engineers', 'data platform', 'kubernetes', 'microservices', 'infrastructure', 'software development']},
  'problem-solver': {what: 'problems to solve', words: ['problem', 'problems', 'challenge', 'challenges', 'challenging', 'complex', 'complexity', 'turnaround', 'recovery', 'troubled', 'root cause', 'resolve', 'remove blockers', 'impediments', 'continuous improvement', 'improve', 'transformation', 'fix']},
  collaborative: {what: 'collaboration', words: ['stakeholder', 'stakeholders', 'collaborate', 'collaboration', 'collaborative', 'cross-functional', 'multidisciplinary', 'partner', 'partners', 'relationships', 'influence', 'coach', 'coaching', 'servant leader', 'facilitate', 'facilitation', 'team player']},
  consultative: {what: 'advising clients', words: ['advise', 'advisory', 'consultant', 'consultancy', 'consulting', 'client-facing', 'client delivery', 'recommendations', 'workshops', 'trusted advisor', 'engagement', 'engagements']},
  executive: {what: 'strategy and leadership', words: ['strategy', 'strategic', 'roadmap', 'portfolio', 'board', 'executive', 'senior leadership', 'vision', 'operating model', 'p&l', 'budget', 'budgets', 'governance', 'investment', 'business case']},
  confident: {what: 'pace and ownership', words: ['fast-paced', 'fast paced', 'drive', 'driven', 'ownership', 'accountable', 'accountability', 'results', 'hit the ground running', 'at pace', 'ambitious', 'high-performing', 'proactive', 'self-starter']},
  warm: {what: 'a friendly culture', words: ['friendly', 'fun', 'family', 'supportive', 'inclusive', 'community', 'wellbeing', 'well-being', 'welcoming', 'kind', 'passionate', "you'll love", 'join us']},
  concise: {what: 'a request for brevity', words: ['brief', 'briefly', 'short cover', 'concise', 'no more than', 'one page', 'single page', 'word limit', 'max words', 'maximum of']}
});
const LEXICON_MAX = 2, LEXICON_FULL = 5;

const SENIOR = /\b(head of|director|vice president|vp|chief|principal|portfolio manager|programme director|program director)\b/i;
const LEAD = /\b(senior|lead)\b/i;
const JUNIOR = /\b(junior|graduate|associate|assistant|trainee|apprentice)\b/i;
const PUBLIC_SECTOR = /\b(civil service|success profiles|gov\.uk|ministry of|department for|hmrc|dwp|home office|nhs|council|local authority|public sector|government digital service|security clearance|sc clearance)\b/i;
const FORMAL = /\b(the successful candidate|the post-holder|the postholder|applicants must|candidates must|the role holder)\b/i;
const CONTRACTION = /\b(we're|you'll|you're|we'll|we've|you've|it's|don't|isn't|let's)\b/gi;

const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordPattern = w => new RegExp('(?:^|[^a-z0-9])(' + escape(w) + ')(?=$|[^a-z0-9])', 'i');
const quote = (text, re) => { const m = re.exec(text); return m ? (m[1] || m[0]).trim() : ''; };
const round = n => Math.round(n * 100) / 100;

// Advice for one application: {version, primary, secondary, confidence, scores, reasons, note}.
// reasons: [{tone, text, quotes}] for the signals behind the top tones; quotes are words found in the advert or title.
// tuning (phase 4): adjustments you approved on the Tone tuning page, each {id, contextTone, stratum, toTone, points}. One
// applies when the untuned suggestion is its contextTone for an advert of its kind (agency, employer or all); it adds its
// points to the tone you usually chose instead. Never used on a short advert, where the default stands.
// similar (phase 5, optional): the tone you chose for the adverts most like this one (see tone-similarity.js); adds up to
// SIMILAR_POINTS to that tone as one more signal. Not used on a short advert.
export const SIMILAR_POINTS = 1.5;
export function adviseLetterTone({jobTitle = '', advertText = '', organisationName = '', advertiserRelationship = '', emailAdvert = false, tuning = [], similar = null} = {}) {
  const title = String(jobTitle || ''), text = String(advertText || ''), all = title + '\n' + text + '\n' + String(organisationName || '');
  const words = text.split(/\s+/).filter(Boolean).length;
  const scores = Object.fromEntries(TONE_IDS.map(t => [t, 0]));
  const reasons = [];
  const add = (tone, points, why, quotes = []) => { scores[tone] += points; reasons.push({tone, points: round(points), text: why, quotes: quotes.filter(Boolean).slice(0, 4)}); };

  add('professional', 1, 'Default for UK applications: measured, factual and evidence-led');

  // Seniority from the job title.
  if (SENIOR.test(title)) { add('executive', 2, 'Senior title', [quote(title, SENIOR)]); add('confident', 0.5, 'Senior title', [quote(title, SENIOR)]); }
  else if (LEAD.test(title)) add('confident', 0.75, 'Senior or lead title', [quote(title, LEAD)]);
  if (JUNIOR.test(title)) add('professional', 0.5, 'Junior or graduate title', [quote(title, JUNIOR)]);

  // Who reads it first.
  if (emailAdvert) { add('concise', 1.5, 'A reply to a recruiter\'s email: keep it short'); add('warm', 0.5, 'A reply to a recruiter\'s email: personable'); }
  else if (advertiserRelationship === 'recruitment-intermediary') { add('concise', 0.5, 'Recruitment agency: a recruiter screens it first'); add('professional', 0.25, 'Recruitment agency'); }
  if (PUBLIC_SECTOR.test(all)) { add('professional', 1.5, 'Public sector: evidence against the stated behaviours, measured tone', [quote(all, PUBLIC_SECTOR)]); add('collaborative', 0.25, 'Public sector', [quote(all, PUBLIC_SECTOR)]); }

  // What the advert talks about.
  for (const [tone, {what, words: list}] of Object.entries(LEXICONS)) {
    const found = [...new Set(list.map(w => quote(text, wordPattern(w))).filter(Boolean).map(q => q.toLowerCase()))];
    if (!found.length) continue;
    const points = LEXICON_MAX * Math.min(found.length, LEXICON_FULL) / LEXICON_FULL;
    add(tone, tone === 'concise' ? points * 1.5 : points, 'The advert stresses ' + what, found);
  }

  // How the advert is written.
  const contractions = (text.match(CONTRACTION) || []).length, exclaims = (text.match(/!/g) || []).length;
  if (contractions + exclaims >= 3) add('warm', 0.5, 'Informal advert wording (contractions or exclamation marks)', [...new Set((text.match(CONTRACTION) || []).map(s => s.toLowerCase()))]);
  if (FORMAL.test(text)) add('professional', 0.5, 'Formal advert wording', [quote(text, FORMAL)]);

  const usedSimilar = Boolean(similar && words >= 80 && TONE_IDS.includes(similar.tone) && similar.share > 0);
  if (usedSimilar) {
    const n = similar.neighbours?.length || 0, examples = (similar.neighbours || []).filter(x => x.tone === similar.tone).slice(0, 2).map(x => x.label).filter(Boolean);
    add(similar.tone, SIMILAR_POINTS * Math.min(1, similar.share), 'Adverts like this one: you chose this tone for ' + (similar.count ?? '') + ' of the ' + n + ' most similar earlier applications' + (examples.length ? ' (' + examples.join('; ') + ')' : ''));
    reasons[reasons.length - 1].similar = true;
  }
  for (const t of TONE_IDS) scores[t] = round(scores[t]);
  const rankTones = () => [...TONE_IDS].sort((a, b) => scores[b] - scores[a] || (a === 'professional' ? -1 : b === 'professional' ? 1 : 0));
  const untuned = rankTones()[0], stratum = stratumOf(advertiserRelationship), applied = [];
  if (words >= 80) for (const t of Array.isArray(tuning) ? tuning : []) {
    if (t?.contextTone !== untuned || !TONE_IDS.includes(t.toTone) || !(t.stratum === 'all' || t.stratum === stratum) || applied.some(a => a.toTone === t.toTone)) continue;
    const points = Math.min(3, Math.max(0, Number(t.points) || 0));
    scores[t.toTone] = round(scores[t.toTone] + points);
    reasons.push({tone: t.toTone, points: round(points), text: 'Your past choices: you usually picked this over ' + untuned.replace('-', ' ') + ' for adverts like this (tuning ' + t.id + ')', quotes: [], adjustment: t.id});
    applied.push(t);
  }
  const ranked = rankTones();
  let primary = ranked[0], second = ranked[1];
  const gap = scores[primary] - scores[second];
  let confidence = gap >= 1 ? 'high' : gap >= 0.4 ? 'medium' : 'low', note = '';
  // A short advert says too little: stay with the default.
  if (words < 80) {
    note = 'The advert is short (' + words + ' words), so the signals are weak; staying with the default.';
    if (primary !== 'professional') { second = primary; primary = 'professional'; }
    confidence = 'low';
  }
  const secondary = confidence === 'high' || second === primary || scores[second] <= 0 ? null : second;
  const keep = new Set([primary, secondary].filter(Boolean));
  return {version: TONE_ADVISOR_VERSION + (usedSimilar ? '+s' : '') + (applied.length ? '+t' + applied.map(a => a.id).join('.') : ''), untunedPrimary: untuned, primary, secondary, confidence, scores, advertWords: words, note,
    reasons: reasons.filter(r => keep.has(r.tone)).sort((a, b) => b.points - a.points)};
}
