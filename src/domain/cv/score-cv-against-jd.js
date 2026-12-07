import { extractAtsTerms, matchAtsTerms, eligibilityChecks, stem } from '../ats/ats-engine.js';

// CV match score (0-100), the same everywhere a CV is ranked:
//   70 points: weighted share of the advert's ATS terms found in the CV's own text (its tags and use cases only when no text is indexed);
//   30 points: share of the advert title's distinctive words found in the CV's role name.
// No fixed priority or use-case bonus: a CV ranks high only because its content and title fit this advert.
export const KEYWORD_WEIGHT = 70;
export const TITLE_WEIGHT = 30;

// Seniority and generic job nouns say nothing about the kind of role, so "Delivery Manager" does not match every "... Manager" CV.
const GENERIC_TITLE_WORDS = new Set(['senior', 'snr', 'sr', 'junior', 'jnr', 'jr', 'lead', 'head', 'chief', 'principal', 'mid', 'level',
  'interim', 'contract', 'contractor', 'permanent', 'temporary', 'temp', 'fixed', 'term', 'ftc', 'manager', 'management', 'officer',
  'associate', 'assistant', 'deputy', 'i', 'ii', 'iii', 'iv', 'the', 'of', 'and', 'for', 'in', 'to', 'a', 'an', 'with', 'at', 'on', 'uk',
  'remote', 'hybrid']);

function titleWords(value = '') {
  return [...new Set(String(value).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))];
}

// Share (0-1) of the advert title's distinctive words that appear in the CV role name.
// When the title has only generic words (for example "Manager"), those are compared instead.
export function titleMatch(jobTitle = '', roleName = '') {
  const all = titleWords(jobTitle);
  if (!all.length || !String(roleName).trim()) return { share: 0, matched: [], words: [] };
  const distinctive = all.filter(w => !GENERIC_TITLE_WORDS.has(w));
  const words = distinctive.length ? distinctive : all;
  const roleStems = new Set(titleWords(roleName).map(stem));
  const matched = words.filter(w => roleStems.has(stem(w)));
  return { share: matched.length / words.length, matched, words };
}

function cvCorpus(cv) {
  if (typeof cv.text === 'string' && cv.text.trim()) return cv.text;
  return [cv.role_name, ...(cv.tags || []), ...(cv.use_cases || [])].filter(Boolean).join(' ');
}

function suggestionsFor({ score, missingKeywords, scClearanceRequired }) {
  if (score >= 85) {
    return [];
  }

  return [
    `Where truthful, show evidence for: ${
      missingKeywords.slice(0, 5).join(', ') ||
      'the highest-priority JD requirements'
    }.`,
    'Mirror the employer wording in the experience and skills sections where truthful.',
    scClearanceRequired
      ? 'State SC/security clearance status explicitly if current and verifiable.'
      : 'Add measurable delivery outcomes to the most relevant role.'
  ];
}

export function scoreCvAgainstJd(jobDescription, cv) {
  const cvText = cvCorpus(cv);
  // Weighted job terms from the shared ATS engine; older saved job descriptions are re-read from their text.
  const terms = Array.isArray(jobDescription.atsTerms)
    ? jobDescription.atsTerms
    : extractAtsTerms(jobDescription.rawText || (jobDescription.keywords || []).join('\n'));
  const match = matchAtsTerms(terms, cvText);
  const title = titleMatch(jobDescription.role, cv.role_name || '');

  const keywordComponent = Math.round((match.score / 100) * KEYWORD_WEIGHT);
  const titleComponent = Math.round(title.share * TITLE_WEIGHT);
  const score = Math.min(100, keywordComponent + titleComponent);
  const missingKeywords = match.missing.slice(0, 20);

  return {
    score,
    // keywordScore: weighted share of job terms found. basis says whether the CV text or only its profile was read.
    keywordScore: match.score,
    basis: typeof cv.text === 'string' && cv.text.trim() ? 'cv-text' : 'cv-profile',
    matchedKeywords: match.matched,
    missingKeywords,
    titleWordsMatched: title.matched,
    eligibility: Array.isArray(jobDescription.eligibility) ? jobDescription.eligibility : eligibilityChecks(jobDescription.rawText || '', cvText),
    suggestions: suggestionsFor({
      score,
      missingKeywords,
      scClearanceRequired: jobDescription.scClearanceRequired
    }),
    components: {
      keywordMatch: keywordComponent,
      titleMatch: titleComponent
    }
  };
}
