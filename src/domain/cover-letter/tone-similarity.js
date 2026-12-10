// Tone advisor, phase 5: "adverts like this one". Compares an advert with the adverts of your earlier applications by
// their words (TF-IDF vectors and cosine similarity), and reports the tone you chose for the most similar ones. Pure
// and local: no model download, no provider call, no cost. Advice only: it never sets or changes a Letter tone.
export const SIMILARITY_VERSION = 'tone-similar-v1';
export const SIMILAR_MIN_EXAMPLES = 20;
export const SIMILAR_K = 7;
export const SIMILAR_MIN_SIMILARITY = 0.1;
export const SIMILAR_MIN_NEIGHBOURS = 3;
export const SIMILAR_MIN_SHARE = 0.5;
const round = (v, n = 2) => Math.round(v * 10 ** n) / 10 ** n;

const STOP = new Set(('the and for with you your our are will this that have from who can all has not but its they their them was were been being into than then also more most such any each other '
  + 'about what when where which while would could should may might must shall work working role team teams job jobs company within across including include includes well able experience '
  + 'skills skill strong ability candidate candidates opportunity apply applying salary benefits based per year years day days week weeks month months new join us we').split(' '));

export function adviceWords(text) {
  return String(text || '').toLowerCase().replace(/[^a-z0-9+#/ -]+/g, ' ').split(/[\s/]+/).map(w => w.replace(/^-+|-+$/g, ''))
    .filter(w => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
}

// examples: [{reviewId, tone, text, label}] — your own applications with the tone you chose.
export function buildSimilarityIndex(examples = []) {
  const docs = examples.map(e => ({...e, words: adviceWords(e.text)})).filter(e => e.words.length);
  const df = new Map();
  for (const d of docs) for (const w of new Set(d.words)) df.set(w, (df.get(w) || 0) + 1);
  const idf = w => Math.log((docs.length + 1) / ((df.get(w) || 0) + 1)) + 1;
  const vector = words => {
    const tf = new Map();
    for (const w of words) tf.set(w, (tf.get(w) || 0) + 1);
    const v = new Map(); let norm = 0;
    for (const [w, c] of tf) { const x = (1 + Math.log(c)) * idf(w); v.set(w, x); norm += x * x; }
    norm = Math.sqrt(norm) || 1;
    for (const [w, x] of v) v.set(w, x / norm);
    return v;
  };
  const items = docs.map(d => ({reviewId: d.reviewId, tone: d.tone, label: d.label || '', vector: vector(d.words)}));
  return {size: items.length, items, vector: text => vector(adviceWords(text))};
}

const cosine = (a, b) => { let s = 0; const [small, big] = a.size <= b.size ? [a, b] : [b, a]; for (const [w, x] of small) { const y = big.get(w); if (y) s += x * y; } return s; };

// The tone you chose for the adverts most like this one. null when there is too little to go on.
export function similarAdvertsTone(index, text, {excludeReviewId = null, vector = null} = {}) {
  if (!index || index.size < SIMILAR_MIN_EXAMPLES) return null;
  const v = vector || index.vector(text);
  if (!v.size) return null;
  const neighbours = index.items.filter(i => i.reviewId !== excludeReviewId).map(i => ({reviewId: i.reviewId, tone: i.tone, label: i.label, similarity: cosine(v, i.vector)}))
    .filter(n => n.similarity >= SIMILAR_MIN_SIMILARITY).sort((a, b) => b.similarity - a.similarity).slice(0, SIMILAR_K);
  if (neighbours.length < SIMILAR_MIN_NEIGHBOURS) return null;
  const votes = {};
  for (const n of neighbours) votes[n.tone] = (votes[n.tone] || 0) + n.similarity;
  const total = Object.values(votes).reduce((s, x) => s + x, 0);
  const [tone, weight] = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
  const share = round(weight / total);
  if (share < SIMILAR_MIN_SHARE) return null;
  return {version: SIMILARITY_VERSION, tone, share, count: neighbours.filter(n => n.tone === tone).length, neighbours: neighbours.map(n => ({...n, similarity: round(n.similarity)}))};
}

// Leave-one-out check on your own applications: for each, would the similar adverts (without it) have matched the tone
// you chose, and did the rules' suggestion match it? Helps you decide whether the signal is worth switching on.
export function similarityCheck(examples = []) {
  const index = buildSimilarityIndex(examples);
  const out = {examples: index.size, minExamples: SIMILAR_MIN_EXAMPLES, rulesMatched: 0, answered: 0, similarMatched: 0};
  if (index.size < SIMILAR_MIN_EXAMPLES + 1) return {...out, ready: false, rulesRate: null, coverage: null, similarRate: null};
  const byId = new Map(examples.map(e => [e.reviewId, e]));
  for (const item of index.items) {
    const e = byId.get(item.reviewId);
    if (e?.suggested === e?.tone) out.rulesMatched++;
    const s = similarAdvertsTone(index, '', {excludeReviewId: item.reviewId, vector: item.vector});
    if (s) { out.answered++; if (s.tone === item.tone) out.similarMatched++; }
  }
  return {...out, ready: true, rulesRate: round(out.rulesMatched / index.size), coverage: round(out.answered / index.size), similarRate: out.answered ? round(out.similarMatched / out.answered) : null};
}
