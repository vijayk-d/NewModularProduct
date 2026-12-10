// Tone advisor, phase 2: POST /api/tone-advice/ai asks the AI to break a close tone call for one application.
// One provider call per click, only when the rules are not confident, cached per advert, never retried. Advice only:
// nothing here changes the Letter tone you chose.
import {adviseLetterTone} from '../../domain/cover-letter/tone-advisor.js';
import {toneCandidates, tieBreakUseful, combineToneAdvice} from '../../domain/cover-letter/tone-tiebreak.js';
import {effectiveRelationship} from '../../domain/cover-letter/advertiser-relationship-evidence.js';
import {toneTiebreakKey} from '../../infrastructure/tone-advisor/sqlite-tone-decision-store.js';

const fail = (message, statusCode, code) => Object.assign(new Error(message), {statusCode, code});
const same = req => req.headers['sec-fetch-site'] !== 'cross-site' && (!req.headers.origin || [`http://${req.headers.host}`, `https://${req.headers.host}`].includes(req.headers.origin));
async function body(req) {
  if (String(req.headers['content-type'] || '').split(';')[0] !== 'application/json') throw fail('JSON required.', 415, 'TONE_AI_BAD_REQUEST');
  const chunks = []; let n = 0;
  for await (const b of req) { n += b.length; if (n > 16 * 1024) throw fail('Request too large.', 413, 'TONE_AI_BAD_REQUEST'); chunks.push(Buffer.from(b)); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw fail('Invalid JSON.', 400, 'TONE_AI_BAD_REQUEST'); }
}

// The rule-based advice for a saved application, as the review page shows it.
export function adviceForReview(review, relationshipSuggestion = null) {
  const f = review?.formData || {};
  return adviseLetterTone({jobTitle: f.jobTitle, advertText: f.jobDescriptionText, organisationName: f.organisationName,
    advertiserRelationship: effectiveRelationship(f, relationshipSuggestion).relationship, emailAdvert: /^https:\/\/recruiter-email\.invalid\//.test(String(f.jobAdvertLink || ''))});
}

// The saved tie-break for this application's advert, combined with today's rules; null when none was asked for.
export function savedTiebreak(review, store, relationshipSuggestion = null) {
  if (!store?.tiebreak) return null;
  const advice = adviceForReview(review, relationshipSuggestion), f = review?.formData || {};
  const saved = store.tiebreak(toneTiebreakKey({advice, jobTitle: f.jobTitle, advertText: f.jobDescriptionText}));
  return saved ? {...combineToneAdvice({advice, ai: saved.answer, advertText: f.jobDescriptionText, jobTitle: f.jobTitle}), model: saved.model, cached: true} : null;
}

export function createToneAdviceHandler({getReview, relationshipSuggestionFor = () => null, store = null, reader = null, sendJson, log = () => {}}) {
  let busy = false;
  return async (req, res, url) => {
    if (url.pathname !== '/api/tone-advice/ai') return false;
    try {
      if (req.method !== 'POST') throw fail('Use POST.', 405, 'TONE_AI_BAD_REQUEST');
      if (!same(req)) throw fail('Cross-origin request refused.', 403, 'TONE_AI_FORBIDDEN');
      const {reviewId} = await body(req);
      const review = getReview(String(reviewId || ''));
      if (!review) throw fail('Application not found.', 404, 'TONE_AI_NOT_FOUND');
      const f = review.formData || {}, advice = adviceForReview(review, relationshipSuggestionFor(review));
      if (!tieBreakUseful(advice)) throw fail('The rule-based suggestion is already high confidence, so no AI question is needed.', 409, 'TONE_AI_NOT_NEEDED');
      const key = toneTiebreakKey({advice, jobTitle: f.jobTitle, advertText: f.jobDescriptionText});
      const saved = store?.tiebreak?.(key);
      if (saved) { sendJson(res, 200, {ok: true, cached: true, model: saved.model, advice, result: combineToneAdvice({advice, ai: saved.answer, advertText: f.jobDescriptionText, jobTitle: f.jobTitle})}); return true; }
      if (!reader?.available) throw fail('The tone tie-break is off. Turn on "Tone advisor AI tie-break" on the Features page, then restart.', 503, 'TONE_AI_DISABLED');
      if (busy) throw fail('A tone tie-break is already running. Wait for it to finish.', 409, 'TONE_AI_BUSY');
      busy = true;
      let answer;
      try { answer = await reader.choose({jobTitle: f.jobTitle, advertText: f.jobDescriptionText, candidates: toneCandidates(advice)}); }
      finally { busy = false; }
      try { store?.saveTiebreak?.({key, reviewId: String(reviewId), advisorVersion: advice.version, model: answer.model, candidates: toneCandidates(advice), answer}); } catch { log('tone_tiebreak_not_saved'); }
      sendJson(res, 200, {ok: true, cached: false, model: answer.model, advice, result: combineToneAdvice({advice, ai: answer, advertText: f.jobDescriptionText, jobTitle: f.jobTitle})});
    } catch (e) {
      sendJson(res, e.statusCode || 502, {ok: false, code: e.code || 'TONE_AI_FAILED', error: e.message || 'The tone tie-break failed. Nothing was retried.'});
    }
    return true;
  };
}
