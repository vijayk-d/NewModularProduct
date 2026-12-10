// Tone advisor, phase 3: /insights/tone shows how each tone family did, and asks you to confirm the reply category of
// each application 28 days after you applied (or sooner, once someone replied). Local only; nothing is sent, no paid
// call, and nothing here sets or changes a Letter tone.
import {REPLY_CATEGORIES, TONE_OUTCOMES_VERSION, MATURE_DAYS, STRATA, TONE_FAMILIES, isReplyCategory, categoryLabel, toneOutcomeItems, toneOutcomeReport} from '../../domain/cover-letter/tone-outcomes.js';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const pct = v => v === null || v === undefined ? '—' : Math.round(v * 100) + '%';
const OUTCOME_LABELS = {no_reply: 'No reply', recruiter_replied: 'Recruiter replied', interview: 'Interview', rejected: 'Rejected', offer: 'Offer', withdrawn: 'Withdrawn', '': 'Nothing recorded'};
const STRATUM_LABEL = Object.fromEntries(STRATA.map(s => [s.id, s.label]));
const FAMILY_SHORT = Object.fromEntries(TONE_FAMILIES.map(f => [f.id, f.label.split(' (')[0]]));

function categoryForm(item) {
  const chosen = item.category || item.proposed;
  return `<form method="post" action="/insights/tone/confirm" class="confirm"><input type="hidden" name="reviewId" value="${esc(item.reviewId)}">
<label class="sr" for="cat-${esc(item.reviewId)}">Reply category</label><select id="cat-${esc(item.reviewId)}" name="category">${REPLY_CATEGORIES.map(c => `<option value="${esc(c.id)}"${c.id === chosen ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}</select>
<button type="submit">${item.status === 'confirmed' ? 'Change' : 'Confirm'}</button></form>`;
}

function itemRow(item) {
  const note = item.status === 'changed' ? `<br><span class="warn">The outcome changed since you confirmed "${esc(categoryLabel(item.previousCategory))}". Please confirm again.</span>`
    : item.status === 'to-confirm' && item.outcome === 'rejected' ? '<br><span class="muted">Check whether the rejection was automated.</span>' : '';
  return `<tr id="r-${esc(item.reviewId)}" data-tone-item="${esc(item.reviewId)}" data-status="${esc(item.status)}"><td>${esc(item.appliedOn)}</td><td>${esc(item.organisation)}</td><td>${esc(item.jobTitle)}</td>
<td>${esc(item.tone)} <span class="muted">(${esc(FAMILY_SHORT[item.family])})</span></td><td>${esc(STRATUM_LABEL[item.stratum])}</td><td>${esc(OUTCOME_LABELS[item.outcome] ?? item.outcome)}${note}</td><td>${categoryForm(item)}</td></tr>`;
}

const table = (items, empty) => items.length ? `<div class="scroll"><table><thead><tr><th scope="col">Applied</th><th scope="col">Organisation</th><th scope="col">Role</th><th scope="col">Letter tone</th><th scope="col">Advertiser</th><th scope="col">Outcome you recorded</th><th scope="col">Reply category</th></tr></thead>
<tbody>${items.map(itemRow).join('\n')}</tbody></table></div>` : `<p class="muted">${empty}</p>`;

function stratumSection(s) {
  const c = s.comparison;
  const verdict = !c ? '<p class="muted">Needs confirmed applications in at least two tone families to compare.</p>'
    : `<p data-tone-comparison="${esc(s.id)}" data-strength="${esc(c.strength.id)}">Chance that ${esc(FAMILY_SHORT[c.leader])} truly does better than ${esc(FAMILY_SHORT[c.runnerUp])}: <strong>${pct(c.chanceLeaderBetter)}</strong>. Evidence: <strong>${esc(c.strength.label)}</strong>.</p>`;
  return `<section data-tone-stratum="${esc(s.id)}" aria-labelledby="st-${esc(s.id)}"><h2 id="st-${esc(s.id)}">${esc(s.label)} <span class="muted">(${s.n} scored)</span></h2>
<div class="scroll"><table><thead><tr><th scope="col">Tone family</th><th scope="col">Scored</th><th scope="col">Human replies</th><th scope="col">Average score</th><th scope="col">Estimate (90% range)</th></tr></thead><tbody>
${s.families.map(f => `<tr data-family="${esc(f.id)}"><td>${esc(f.label)}</td><td>${f.n}</td><td>${f.n ? f.humanReplies + ' (' + pct(f.humanReplyRate) + ')' : '—'}</td><td>${f.averageScore ?? '—'}</td><td>${f.n ? f.estimate + ' (' + f.low + ' to ' + f.high + ')' : '—'}</td></tr>`).join('')}
</tbody></table></div>${verdict}</section>`;
}

export function renderToneOutcomes({items, report, builtAt = null, saved = ''}) {
  const toConfirm = items.filter(i => i.status === 'to-confirm' || i.status === 'changed'), confirmed = items.filter(i => i.status === 'confirmed'), waiting = items.filter(i => i.status === 'waiting');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tone outcomes</title>
<style>body{font:16px/1.5 system-ui,sans-serif;background:#f5f7fb;color:#172033;margin:0}main{max-width:1300px;margin:auto;padding:24px}section{background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:16px 18px;margin:16px 0}
h2{margin:0 0 .5rem;font-size:1.15rem}.scroll{overflow:auto}table{border-collapse:collapse;width:100%;font-size:.92rem}th,td{border-bottom:1px solid #e2e8f0;padding:6px 8px;text-align:left;vertical-align:top}th{color:#475569}
.muted{color:#475569;font-size:.92rem}.warn{color:#9a3412;font-size:.92rem}.note{border-left:4px solid #b45309;background:#fffbeb;padding:.6rem .8rem}.saved{border-left:4px solid #166534;background:#f0fdf4;padding:.5rem .8rem}
.confirm{display:flex;gap:.4rem;flex-wrap:wrap}select,button{font:inherit;padding:4px 8px}.sr{position:absolute;left:-9999px}</style></head><body><main>
<h1>Tone outcomes</h1>
${saved ? `<p class="saved" role="status" data-tone-saved>Saved: ${esc(categoryLabel(saved))}.</p>` : ''}
<p class="note" data-tone-warning><strong>Read this before trusting any number here.</strong> With about 150 applications a year, telling a 10% reply rate from a 20% one needs about 200 applications per tone family, so years of data. Small groups often look "twice as good" by chance alone. Role fit, agency or employer, and the market matter far more than tone. This page never picks a tone for you and never changes your Letter tone.</p>
<p data-tone-summary>${report.scored} application${report.scored === 1 ? '' : 's'} scored, ${report.toConfirm} to confirm, ${report.waiting} still within ${MATURE_DAYS} days of applying, ${report.excluded} left out.</p>
<section aria-labelledby="to-confirm"><h2 id="to-confirm">Confirm the reply category</h2>
<p class="muted">Proposed from the outcome you recorded; only your confirmation counts. An automatic acknowledgement counts as no reply, so agency auto-replies do not flatter a tone. If the outcome changes later, you are asked again.</p>
${table(toConfirm, 'Nothing to confirm. Applications appear here ' + MATURE_DAYS + ' days after you apply, or sooner once someone replies.')}</section>
${report.strata.map(stratumSection).join('\n')}
<section aria-labelledby="per-tone"><h2 id="per-tone">Scored applications per tone</h2><p class="muted">Counts only. Nine tones are too many to compare at these numbers, so results above use three families.</p>
${report.tones.length ? `<p>${report.tones.map(t => `${esc(t.tone)}: ${t.n}`).join(' · ')}</p>` : '<p class="muted">None yet.</p>'}</section>
<section aria-labelledby="confirmed"><h2 id="confirmed">Confirmed</h2>${table(confirmed, 'None confirmed yet.')}</section>
<section aria-labelledby="waiting"><h2 id="waiting">Waiting (${waiting.length})</h2>${waiting.length ? `<p class="muted">${waiting.map(i => `${esc(i.organisation || i.jobTitle)}: ${i.daysLeft} day${i.daysLeft === 1 ? '' : 's'} left`).join(' · ')}</p>` : '<p class="muted">None.</p>'}</section>
<p class="muted">Scores: no reply or automated 0, personal rejection 0.25, call or information request 0.75, interview 1. Estimates are pulled towards your overall average (${report.overallScore}) so small groups stay near it. Rules ${esc(TONE_OUTCOMES_VERSION)}. Applications come from the Insights data snapshot${builtAt ? ' (' + esc(new Date(builtAt).toISOString().replace('T', ' ').slice(0, 16)) + ' UTC)' : ''}. <a href="/insights/data">Insights data</a> · <a href="/api/insights/tone">JSON</a></p>
</main></body></html>`;
}

async function formBody(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > 4096) throw Object.assign(new Error('Request too large.'), {statusCode: 413}); chunks.push(Buffer.from(chunk)); }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

export function createToneOutcomesHandler({snapshot, store, sendJson, sendHtml, now = () => Date.now()}) {
  const state = () => {
    const {rows = [], builtAt = null} = snapshot.read() || {};
    const items = toneOutcomeItems(rows, store.categories(), {now: now()});
    return {items, report: toneOutcomeReport(items), builtAt};
  };
  return async (req, res, url) => {
    const method = req.method || 'GET', route = url.pathname;
    if (!((method === 'GET' && (route === '/insights/tone' || route === '/api/insights/tone')) || (method === 'POST' && route === '/insights/tone/confirm'))) return false;
    const origin = req.headers.origin;
    if ((origin && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`) || req.headers['sec-fetch-site'] === 'cross-site') { sendJson(res, 403, {ok: false, error: 'Cross-origin access is not allowed.'}); return true; }
    if (!snapshot || !store) { sendJson(res, 503, {ok: false, error: 'Tone outcomes are unavailable in this configuration.'}); return true; }
    try {
      if (method === 'POST') {
        if (!String(req.headers['content-type'] || '').startsWith('application/x-www-form-urlencoded')) { sendJson(res, 415, {ok: false, error: 'Form submission required.'}); return true; }
        const body = await formBody(req), reviewId = String(body.get('reviewId') || ''), category = String(body.get('category') || '');
        if (!isReplyCategory(category)) { sendJson(res, 400, {ok: false, error: 'Choose one of the reply categories.'}); return true; }
        const item = state().items.find(i => i.reviewId === reviewId);
        if (!item) { sendJson(res, 404, {ok: false, error: 'That application is not in the Insights data snapshot.'}); return true; }
        if (item.state !== 'mature') { sendJson(res, 409, {ok: false, error: `Wait until ${MATURE_DAYS} days after you applied, or until someone replies.`}); return true; }
        store.confirmCategory({reviewId, category, basedOn: item.outcome, confirmedAt: now(), rulesVersion: TONE_OUTCOMES_VERSION});
        res.writeHead(303, {location: '/insights/tone?saved=' + encodeURIComponent(category) + '#r-' + encodeURIComponent(reviewId), 'cache-control': 'no-store'}); res.end();
        return true;
      }
      const s = state();
      if (route === '/api/insights/tone') sendJson(res, 200, {ok: true, ...s});
      else { const saved = url.searchParams.get('saved') || ''; sendHtml(res, 200, renderToneOutcomes({...s, saved: isReplyCategory(saved) ? saved : ''})); }
      return true;
    } catch (error) {
      sendJson(res, error.statusCode || 503, {ok: false, error: error.statusCode ? error.message : 'Tone outcomes are unavailable. Nothing was changed.'});
      return true;
    }
  };
}
