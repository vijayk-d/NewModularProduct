// Tone advisor, phase 4: learns from the tones you chose. Pure rules, no I/O.
// Where you keep choosing tone B when the advisor suggests tone A for the same kind of advert, it proposes an adjustment.
// An adjustment changes the suggestion only after you approve it, and you can retire it at any time. Advice only: nothing
// here sets or changes a Letter tone.
import {TONE_IDS} from './tone-advisor.js';
import {STRATA} from './tone-outcomes.js';
import {NOT_YOUR_CHOICE} from './tone-preselect.js';

export const TUNING_MIN_DECISIONS = 8;
export const TUNING_MIN_SHARE = 0.6;
export const TUNING_POINTS = 1.5;
const round = (v, n = 2) => Math.round(v * 10 ** n) / 10 ** n;

// The suggestion before any tuning: a decision made with an adjustment applied names it in its signals.
export function untunedSuggestion(decision, adjustmentsById = new Map()) {
  const id = (decision.signals || []).find(s => s?.adjustment)?.adjustment;
  return (id && adjustmentsById.get(String(id))?.contextTone) || decision.suggestedPrimary;
}

// Your final choice per application (the last polish), with the untuned suggestion and the kind of advert.
export function latestChoices(decisions = [], rows = [], adjustments = []) {
  const byId = new Map(adjustments.map(a => [String(a.id), a])), stratum = new Map(rows.map(r => [r.reviewId, r.stratum]));
  const last = new Map();
  // Tones automation chose, and suggestions you left as they were, are not your choices, so they do not teach the advisor.
  for (const d of decisions.filter(x => !NOT_YOUR_CHOICE.includes(x.action))) { const prev = last.get(d.reviewId); if (!prev || d.id > prev.id) last.set(d.reviewId, d); }
  return [...last.values()].map(d => ({reviewId: d.reviewId, suggested: untunedSuggestion(d, byId), chosen: d.chosenTone, stratum: stratum.get(d.reviewId) || 'unknown',
    adjustment: (d.signals || []).find(s => s?.adjustment)?.adjustment || null, decidedAt: d.decidedAt}));
}

// Proposals and the picture behind them. rows: [{reviewId, stratum}] (agency, employer or unknown).
export function proposeToneTuning({decisions = [], rows = [], adjustments = []} = {}) {
  const choices = latestChoices(decisions, rows, adjustments), active = adjustments.filter(a => !a.retiredAt);
  const contexts = [];
  for (const s of [...STRATA.map(x => x.id), 'all']) {
    for (const tone of TONE_IDS) {
      const list = choices.filter(c => c.suggested === tone && (s === 'all' || c.stratum === s));
      if (!list.length) continue;
      const counts = {};
      for (const c of list) counts[c.chosen] = (counts[c.chosen] || 0) + 1;
      const [top, k] = Object.entries(counts).filter(([t]) => t !== tone).sort((a, b) => b[1] - a[1])[0] || [null, 0];
      contexts.push({contextTone: tone, stratum: s, n: list.length, followed: counts[tone] || 0, topOverride: top, overrides: k, share: round(k / list.length)});
    }
  }
  const covered = (tone, s, to) => active.some(a => a.contextTone === tone && (a.stratum === s || (to && a.toTone === to && (a.stratum === 'all' || s === 'all'))));
  const proposals = [];
  for (const c of contexts.filter(c => c.stratum !== 'all')) {
    if (c.n >= TUNING_MIN_DECISIONS && c.share >= TUNING_MIN_SHARE && !covered(c.contextTone, c.stratum, c.topOverride)) proposals.push(proposal(c));
  }
  for (const c of contexts.filter(c => c.stratum === 'all')) {
    if (c.n >= TUNING_MIN_DECISIONS && c.share >= TUNING_MIN_SHARE && !covered(c.contextTone, 'all', c.topOverride) && !proposals.some(p => p.contextTone === c.contextTone && p.toTone === c.topOverride)) proposals.push(proposal(c));
  }
  // How each approved adjustment has done since: did you keep the tone it now suggests?
  const review = active.map(a => {
    const since = choices.filter(c => c.adjustment && String(c.adjustment) === String(a.id));
    const back = since.filter(c => c.chosen === a.contextTone).length;
    return {id: a.id, n: since.length, kept: since.filter(c => c.chosen === a.toTone).length, wentBack: back, worthRetiring: since.length >= 5 && back / since.length >= TUNING_MIN_SHARE};
  });
  return {decisions: choices.length, minDecisions: TUNING_MIN_DECISIONS, minShare: TUNING_MIN_SHARE, contexts: contexts.sort((a, b) => b.n - a.n), proposals, review};
}

function proposal(c) {
  return {contextTone: c.contextTone, stratum: c.stratum, toTone: c.topOverride, points: TUNING_POINTS, n: c.n, k: c.overrides};
}

// Checks an approval against today's proposals, so only a proposal shown to you can be approved.
export function matchProposal(proposals, {contextTone, stratum, toTone}) {
  return proposals.find(p => p.contextTone === contextTone && p.stratum === stratum && p.toTone === toTone) || null;
}
