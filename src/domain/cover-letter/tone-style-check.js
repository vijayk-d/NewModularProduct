// Tone advisor, phase 2: a free, local check of a polished letter against the tone you chose. It only flags; it never
// rewrites or regenerates the letter. Measures: sentence length, contractions, exclamation marks, hedging and
// superlatives. Thresholds are starting points to tune.

const CONTRACTION = /\b(?:I'm|I've|I'd|I'll|we're|you're|you'll|it's|don't|can't|isn't|won't|didn't|doesn't|that's|let's)\b/gi;
const HEDGE = /\b(?:I believe|I feel|I think|perhaps|maybe|might be able|hopefully|I hope|somewhat|fairly|quite possibly)\b/gi;
const SUPERLATIVE = /\b(?:world-class|exceptional|outstanding|unparalleled|best-in-class|second to none|unrivalled|extraordinary|incredible|amazing)\b/gi;
const FORMAL_TONES = new Set(['professional', 'executive', 'technical', 'consultative', 'collaborative', 'problem-solver', 'concise', 'confident']);

// Strips the greeting and sign-off lines so they do not count as sentences.
function body(text) {
  return String(text || '').split('\n').filter(l => !/^\s*(dear|hi|hello)\b/i.test(l) && !/^\s*(kind|warm|best)?\s*regards|^\s*yours\b|^\s*sincerely/i.test(l)).join('\n');
}

export function measureLetterStyle(text) {
  const t = body(text);
  const sentences = t.split(/(?<=[.!?])\s+|\n+/).map(s => s.trim()).filter(s => s.split(/\s+/).length >= 3);
  const words = t.split(/\s+/).filter(Boolean).length;
  const list = re => [...new Set((t.match(re) || []).map(s => s.toLowerCase()))];
  return {words, sentences: sentences.length, averageSentenceWords: sentences.length ? Math.round(words / sentences.length) : 0,
    longestSentenceWords: Math.max(0, ...sentences.map(s => s.split(/\s+/).length)),
    contractions: (t.match(CONTRACTION) || []).length, exclamations: (t.match(/!/g) || []).length,
    hedges: list(HEDGE), superlatives: list(SUPERLATIVE)};
}

// Plain-English flags for the chosen tone, each starting "Tone check:". Empty when nothing stands out.
export function toneStyleCheck(text, tone = 'professional', label = tone) {
  const m = measureLetterStyle(text), out = [];
  if (!m.words) return out;
  const flag = s => out.push('Tone check (' + label + '): ' + s);
  if (tone === 'concise' && m.averageSentenceWords > 20) flag('sentences average ' + m.averageSentenceWords + ' words; concise letters read best at about 20 or fewer.');
  if (tone !== 'concise' && m.averageSentenceWords > 30) flag('sentences average ' + m.averageSentenceWords + ' words, which is hard to read; consider splitting the longest.');
  if (FORMAL_TONES.has(tone) && m.contractions > 3) flag(m.contractions + ' contractions (such as "I\'m", "don\'t") make it read more conversational than this tone.');
  if (tone === 'warm' && m.contractions === 0 && m.averageSentenceWords > 22) flag('no contractions and long sentences: it reads more formal than warm and conversational.');
  if (m.exclamations > (tone === 'warm' ? 1 : 0)) flag(m.exclamations + ' exclamation mark(s); UK hiring readers expect a measured tone.');
  if (tone === 'confident' && m.hedges.length >= 2) flag('hedging phrases weaken a confident tone: ' + m.hedges.map(h => '"' + h + '"').join(', ') + '.');
  if (m.superlatives.length >= 2) flag('several superlatives (' + m.superlatives.map(s => '"' + s + '"').join(', ') + ') can read as overclaiming; let the evidence speak.');
  return out;
}
