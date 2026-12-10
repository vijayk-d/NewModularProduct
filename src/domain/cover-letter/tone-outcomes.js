// Tone advisor, phase 3: what happened after each letter, scored for learning which tone works. Pure rules, no I/O.
// You confirm every reply category; the rules only propose one from the outcome you already recorded. Read-only results:
// nothing here sets or changes a Letter tone.
export const TONE_OUTCOMES_VERSION = 'tone-outcomes-v1';
export const MATURE_DAYS = 28;
const DAY = 864e5;

// Nine tones are too many to learn from at about 150 applications a year, so results are grouped into three families.
export const TONE_FAMILIES = Object.freeze([
  {id: 'measured', label: 'Measured (professional, concise, technical)', tones: ['professional', 'concise', 'technical']},
  {id: 'leadership', label: 'Leadership (executive, collaborative, consultative)', tones: ['executive', 'collaborative', 'consultative']},
  {id: 'energetic', label: 'Energetic (confident, problem-solver, warm)', tones: ['confident', 'problem-solver', 'warm']}
]);
export const toneFamily = tone => TONE_FAMILIES.find(f => f.tones.includes(tone))?.id || 'measured';

// The reply category you confirm. Score 0 to 1; "human" marks a reply a person wrote. Excluded applications are not scored.
export const REPLY_CATEGORIES = Object.freeze([
  {id: 'silence', label: 'No reply, or an automatic acknowledgement only', score: 0, human: false},
  {id: 'automated_rejection', label: 'Automated rejection (no person involved)', score: 0, human: false},
  {id: 'personal_rejection', label: 'Rejection written by a person', score: 0.25, human: true},
  {id: 'call_or_info', label: 'Asked for a call or more information', score: 0.75, human: true},
  {id: 'interview', label: 'Interview invitation (or offer)', score: 1, human: true},
  {id: 'exclude', label: 'Leave out (withdrawn, advert pulled, duplicate)', score: null, human: false}
]);
const CATEGORY = new Map(REPLY_CATEGORIES.map(c => [c.id, c]));
export const isReplyCategory = id => CATEGORY.has(id);
export const categoryLabel = id => CATEGORY.get(id)?.label || '';

export const STRATA = Object.freeze([
  {id: 'agency', label: 'Agency'}, {id: 'employer', label: 'Employer'}, {id: 'unknown', label: 'Not set'}
]);
export const stratumOf = relationship => relationship === 'recruitment-intermediary' ? 'agency' : relationship === 'direct-employer' ? 'employer' : 'unknown';

// A proposal only: a rejection may have been automated, so you are asked to check it.
export function proposeCategory(outcome) {
  return {no_reply: 'silence', rejected: 'personal_rejection', recruiter_replied: 'call_or_info', interview: 'interview', offer: 'interview', withdrawn: 'exclude'}[outcome] || 'silence';
}

// An application is ready once 28 days have passed since you applied, or sooner if someone replied (any recorded response).
export function maturity(row, now = Date.now()) {
  const applied = Date.parse(row?.appliedAt || '');
  if (!Number.isFinite(applied)) return {state: 'not-applied'};
  const age = Math.floor((now - applied) / DAY);
  if (row.outcome && row.outcome !== 'no_reply') return {state: 'mature', age};
  return age >= MATURE_DAYS ? {state: 'mature', age} : {state: 'waiting', age, daysLeft: MATURE_DAYS - age};
}

// Joins the insights rows (letter tone, relationship, applied date, latest outcome) with your confirmations.
// A confirmation counts only while the outcome it was based on is still the current one.
// tosses (phase 4): coin tosses; an application counts as coin-tossed only if you used the drawn tone.
export function toneOutcomeItems(rows = [], confirmations = [], {now = Date.now(), tosses = []} = {}) {
  const confirmed = new Map(confirmations.map(c => [c.reviewId, c])), tossed = new Map(tosses.map(t => [t.reviewId, t]));
  return rows.map(r => {
    const m = maturity(r, now), c = confirmed.get(r.reviewId), basis = r.outcome || '';
    const status = m.state !== 'mature' ? m.state : !c ? 'to-confirm' : c.basedOn !== basis ? 'changed' : 'confirmed';
    return {reviewId: r.reviewId, organisation: r.organisation || '', jobTitle: r.jobTitle || '', appliedOn: String(r.appliedAt || '').slice(0, 10), tone: r.letterTone || 'professional',
      family: toneFamily(r.letterTone), stratum: stratumOf(r.advertiserRelationship), outcome: basis, ...m, status,
      proposed: proposeCategory(basis), category: status === 'confirmed' ? c.category : null, previousCategory: c?.category || null,
      coinToss: tossed.get(r.reviewId)?.drawn === (r.letterTone || 'professional')};
  }).filter(i => i.state !== 'not-applied');
}

// Normal approximation helpers (deterministic, no sampling).
function phi(z) { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; }
const round = (v, n = 3) => Math.round(v * 10 ** n) / 10 ** n;
export const PRIOR_STRENGTH = 4;

// Evidence strength from the smaller group in a comparison. About 200 per group is needed to tell 10% from 20% replies.
export function evidenceStrength(n) {
  if (n < 10) return {id: 'none', label: 'No evidence yet'};
  if (n < 30) return {id: 'very-weak', label: 'Very weak: easily chance'};
  if (n < 100) return {id: 'weak', label: 'Weak: treat as a hint only'};
  if (n < 200) return {id: 'moderate', label: 'Moderate'};
  return {id: 'reasonable', label: 'Reasonable'};
}

// Scores each family within each stratum. Fractional Beta update, pulled towards your overall average so small groups
// stay near it (partial pooling). Comparisons are "chance the leader truly does better", never a bare winner.
export function toneOutcomeReport(items = []) {
  const scored = items.filter(i => i.status === 'confirmed' && CATEGORY.get(i.category)?.score !== null);
  const total = scored.reduce((s, i) => s + CATEGORY.get(i.category).score, 0);
  const overall = scored.length ? total / scored.length : 0;
  const cell = list => {
    const n = list.length, sum = list.reduce((s, i) => s + CATEGORY.get(i.category).score, 0), human = list.filter(i => CATEGORY.get(i.category).human).length;
    const a = PRIOR_STRENGTH * overall + sum, b = PRIOR_STRENGTH * (1 - overall) + n - sum, mean = (a + b) ? a / (a + b) : 0, variance = (a + b) ? a * b / ((a + b) ** 2 * (a + b + 1)) : 0;
    const sd = Math.sqrt(variance);
    return {n, humanReplies: human, humanReplyRate: n ? round(human / n) : null, averageScore: n ? round(sum / n) : null, estimate: round(mean), low: round(Math.max(0, mean - 1.645 * sd)), high: round(Math.min(1, mean + 1.645 * sd)), variance};
  };
  const strata = [{id: 'all', label: 'All applications'}, ...STRATA, {id: 'coin-toss', label: 'Coin-toss applications only (the fairest comparison)'}].map(s => {
    const inStratum = scored.filter(i => s.id === 'all' || (s.id === 'coin-toss' ? i.coinToss : i.stratum === s.id));
    const families = TONE_FAMILIES.map(f => ({id: f.id, label: f.label, ...cell(inStratum.filter(i => i.family === f.id))}));
    const ranked = families.filter(f => f.n > 0).sort((x, y) => y.estimate - x.estimate);
    let comparison = null;
    if (ranked.length >= 2) {
      const [lead, next] = ranked, z = (lead.estimate - next.estimate) / Math.sqrt(lead.variance + next.variance || 1);
      comparison = {leader: lead.id, runnerUp: next.id, chanceLeaderBetter: round(phi(z), 2), strength: evidenceStrength(Math.min(lead.n, next.n))};
    }
    return {id: s.id, label: s.label, n: inStratum.length, families: families.map(({variance, ...f}) => f), comparison};
  });
  const tones = [...new Set(scored.map(i => i.tone))].sort().map(t => ({tone: t, n: scored.filter(i => i.tone === t).length}));
  const count = st => items.filter(i => i.status === st).length;
  return {version: TONE_OUTCOMES_VERSION, matureDays: MATURE_DAYS, overallScore: round(overall), scored: scored.length,
    excluded: items.filter(i => i.status === 'confirmed' && i.category === 'exclude').length,
    waiting: count('waiting'), toConfirm: count('to-confirm') + count('changed'), strata, tones};
}
