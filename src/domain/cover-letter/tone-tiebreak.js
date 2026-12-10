// Tone advisor, phase 2: the AI tie-break for a close call, checked against the advert. Pure rules only here: which
// tones to offer the AI, and how to combine its answer with the rule-based advice. The AI never decides alone: its
// quotes must really appear in the advert, and confidence comes from whether it agrees with the rules.

// The tones the AI may choose from: the top three by rule score (never all nine), highest first.
export function toneCandidates(advice, n = 3) {
  const scores = advice?.scores || {};
  return Object.keys(scores).sort((a, b) => scores[b] - scores[a] || (a === advice.primary ? -1 : b === advice.primary ? 1 : 0)).slice(0, n);
}

// Only a close call is worth a paid question.
export const tieBreakUseful = advice => Boolean(advice?.primary) && advice.confidence !== 'high';

const flat = s => String(s || '').toLowerCase().replace(/[“”"‘’']/g, '').replace(/\s+/g, ' ').trim();

// Combines the AI's answer with the rules. ai: {tone, evidence: [{quote, why}], rationale}.
// Returns {tone, agreed, confidence, quotes: [{quote, why}], dropped, rationale, note}.
export function combineToneAdvice({advice, ai, advertText = '', jobTitle = ''}) {
  const candidates = toneCandidates(advice);
  const source = flat(jobTitle + ' ' + advertText);
  if (!ai || !candidates.includes(ai.tone)) return {tone: advice.primary, agreed: false, confidence: advice.confidence, quotes: [], dropped: 0, rationale: '',
    note: 'The AI answer did not name one of the offered tones, so the rule-based suggestion stands.'};
  const evidence = Array.isArray(ai.evidence) ? ai.evidence : [];
  const quotes = evidence.filter(e => { const q = flat(e?.quote); return q.length >= 3 && source.includes(q); }).slice(0, 4)
    .map(e => ({quote: String(e.quote).trim().slice(0, 160), why: String(e.why || '').trim().slice(0, 200)}));
  const dropped = evidence.length - quotes.length;
  const rationale = String(ai.rationale || '').trim().slice(0, 400);
  // No quote found in the advert: the AI's pick is not backed by the advert, so the rules stand.
  if (!quotes.length) return {tone: advice.primary, agreed: ai.tone === advice.primary, confidence: 'low', quotes, dropped, rationale,
    note: 'None of the AI\'s quotes appear in the advert, so its pick (' + ai.tone + ') is not used; the rule-based suggestion stands.'};
  const agreed = ai.tone === advice.primary;
  return {tone: ai.tone, agreed, confidence: agreed ? 'high' : 'medium', quotes, dropped, rationale,
    note: agreed ? 'The AI agrees with the rule-based suggestion.' : 'The AI prefers a different tone from the rules; both are shown so you can choose.'};
}
