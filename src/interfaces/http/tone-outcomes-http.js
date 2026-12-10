// Tone advisor, phase 3: /insights/tone shows how each tone family did, and asks you to confirm the reply category of
// each application 28 days after you applied (or sooner, once someone replied). Local only; nothing is sent, no paid
// call, and nothing here sets or changes a Letter tone.
import {REPLY_CATEGORIES, TONE_OUTCOMES_VERSION, MATURE_DAYS, STRATA, TONE_FAMILIES, isReplyCategory, categoryLabel, toneOutcomeItems, toneOutcomeReport, stratumOf} from '../../domain/cover-letter/tone-outcomes.js';
import {proposeToneTuning, matchProposal} from '../../domain/cover-letter/tone-tuning.js';
import {LETTER_TONES} from '../../application/cover-letter-controls.js';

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
<p class="muted">The coin-toss group counts only applications where you used the tone the coin toss drew. <a href="/insights/tone/tuning">Tone tuning</a> learns from the tones you choose.</p>
<p class="muted">Scores: no reply or automated 0, personal rejection 0.25, call or information request 0.75, interview 1. Estimates are pulled towards your overall average (${report.overallScore}) so small groups stay near it. Rules ${esc(TONE_OUTCOMES_VERSION)}. Applications come from the Insights data snapshot${builtAt ? ' (' + esc(new Date(builtAt).toISOString().replace('T', ' ').slice(0, 16)) + ' UTC)' : ''}. <a href="/insights/data">Insights data</a> · <a href="/api/insights/tone">JSON</a></p>
</main></body></html>`;
}

// Same-origin check. Outside development, pages send no referrer, so the browser posts these forms with "Origin: null";
// that is accepted only when the browser itself marks the request same-origin (Sec-Fetch-Site, which a page cannot set).
export function sameOrigin(req) {
  const origin = req.headers.origin, site = req.headers['sec-fetch-site'], host = req.headers.host;
  if (site && site !== 'same-origin' && site !== 'none') return false;
  if (!origin) return true;
  if (origin === 'null') return site === 'same-origin';
  return origin === `http://${host}` || origin === `https://${host}`;
}

async function formBody(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > 4096) throw Object.assign(new Error('Request too large.'), {statusCode: 413}); chunks.push(Buffer.from(chunk)); }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

const toneName = v => LETTER_TONES.find(t => t.value === v)?.label || v;
const KIND = {all: 'Any advert', agency: 'Agency adverts', employer: 'Employer adverts', unknown: 'Advertiser not set'};

// Tone tuning page (phase 4): proposals from your own choices, which you approve or ignore, and the adjustments in use.
function similaritySection(s) {
  if (!s) return '';
  const c = s.check, pc = v => v === null || v === undefined ? '—' : Math.round(v * 100) + '%';
  const body = !c.ready ? `<p class="muted">Needs at least ${c.minExamples + 1} earlier applications with a recorded tone and advert text (${c.examples} so far).</p>`
    : `<p data-similarity-check>Checked on your ${c.examples} earlier applications, each against the others: the rules' suggestion matched your choice in <strong>${pc(c.rulesRate)}</strong>. Similar adverts gave an answer for ${pc(c.coverage)} of them and matched your choice in <strong>${pc(c.similarRate)}</strong> of those.</p>
<p class="muted">${c.similarRate !== null && c.rulesRate !== null && c.similarRate > c.rulesRate + 0.1 && c.coverage >= 0.3 ? 'Similar adverts look better than the rules alone at predicting your choice.' : 'So far similar adverts do not clearly beat the rules; it is fine to leave this off.'}</p>`;
  return `<section aria-labelledby="similar"><h2 id="similar">Adverts like this one</h2>
<p data-similarity-state="${s.enabled ? 'on' : 'off'}">${s.enabled ? 'On: the suggestion includes the tones you chose for the most similar earlier adverts.' : 'Off. Turn on "Tone advisor: adverts like this one" on the Features page, then restart, to use it.'} Worked out on this PC from your own applications; no download, no provider call.</p>${body}</section>`;
}

export function renderToneTuning({tuning, adjustments, done = '', similarity = null}) {
  const active = adjustments.filter(a => !a.retiredAt), retired = adjustments.filter(a => a.retiredAt), reviewOf = new Map(tuning.review.map(r => [r.id, r]));
  const describe = a => `When the advisor would suggest <strong>${esc(toneName(a.contextTone))}</strong> for ${esc(KIND[a.stratum].toLowerCase())}, add ${a.points} points to <strong>${esc(toneName(a.toTone))}</strong>`;
  const hidden = p => ['contextTone', 'stratum', 'toTone'].map(k => `<input type="hidden" name="${k}" value="${esc(p[k])}">`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tone tuning</title>
<style>body{font:16px/1.5 system-ui,sans-serif;background:#f5f7fb;color:#172033;margin:0}main{max-width:1200px;margin:auto;padding:24px}section{background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:16px 18px;margin:16px 0}
h2{margin:0 0 .5rem;font-size:1.15rem}.scroll{overflow:auto}table{border-collapse:collapse;width:100%;font-size:.92rem}th,td{border-bottom:1px solid #e2e8f0;padding:6px 8px;text-align:left;vertical-align:top}th{color:#475569}
.muted{color:#475569;font-size:.92rem}.note{border-left:4px solid #2563eb;background:#eff6ff;padding:.6rem .8rem}.saved{border-left:4px solid #166534;background:#f0fdf4;padding:.5rem .8rem}.warn{color:#9a3412}button{font:inherit;padding:4px 10px}</style></head><body><main>
<h1>Tone tuning</h1>
${done ? `<p class="saved" role="status" data-tuning-done>${esc(done)}</p>` : ''}
<p class="note" data-tuning-note>Learns from the tone you choose each time you polish. Where you keep choosing another tone than the one suggested for the same kind of advert (at least ${tuning.minDecisions} applications, ${Math.round(tuning.minShare * 100)}% the same choice), it proposes an adjustment. Nothing changes until you approve it, you can retire it at any time, and it changes only the suggestion: your Letter tone is never set for you.</p>
<p data-tuning-summary>${tuning.decisions} application${tuning.decisions === 1 ? '' : 's'} with a recorded tone choice, ${tuning.proposals.length} proposal${tuning.proposals.length === 1 ? '' : 's'}, ${active.length} adjustment${active.length === 1 ? '' : 's'} in use.</p>
<section aria-labelledby="proposals"><h2 id="proposals">Proposals</h2>
${tuning.proposals.length ? tuning.proposals.map(p => `<form method="post" action="/insights/tone/tuning/approve" data-tuning-proposal="${esc(p.contextTone + '|' + p.stratum + '|' + p.toTone)}"><p>${describe(p)}. You chose ${esc(toneName(p.toTone))} in ${p.k} of ${p.n} such applications.
${hidden(p)} <button type="submit">Approve</button></p></form>`).join('') : `<p class="muted">None yet. A proposal needs at least ${tuning.minDecisions} applications where the same tone was suggested for the same kind of advert.</p>`}</section>
<section aria-labelledby="active"><h2 id="active">Adjustments in use</h2>
${active.length ? active.map(a => { const r = reviewOf.get(a.id) || {n: 0, kept: 0, wentBack: 0}; return `<form method="post" action="/insights/tone/tuning/retire" data-tuning-active="${a.id}"><p>${describe(a)} (tuning ${a.id}, approved ${esc(new Date(a.approvedAt).toISOString().slice(0, 10))} from ${a.k} of ${a.n}).
Since then: ${r.n} application${r.n === 1 ? '' : 's'}, you kept ${esc(toneName(a.toTone))} in ${r.kept} and went back to ${esc(toneName(a.contextTone))} in ${r.wentBack}.${r.worthRetiring ? ' <span class="warn">You mostly go back: consider retiring it.</span>' : ''}
<input type="hidden" name="id" value="${a.id}"> <button type="submit">Retire</button></p></form>`; }).join('') : '<p class="muted">None. The suggestion uses the fixed rules only.</p>'}</section>
<section aria-labelledby="choices"><h2 id="choices">Your choices so far</h2>
${tuning.contexts.length ? `<div class="scroll"><table><thead><tr><th scope="col">Suggested</th><th scope="col">Adverts</th><th scope="col">Applications</th><th scope="col">You kept it</th><th scope="col">Most chosen instead</th></tr></thead><tbody>
${tuning.contexts.slice(0, 40).map(c => `<tr data-tuning-context="${esc(c.contextTone + '|' + c.stratum)}"><td>${esc(toneName(c.contextTone))}</td><td>${esc(KIND[c.stratum])}</td><td>${c.n}${c.n < tuning.minDecisions ? ` <span class="muted">(needs ${tuning.minDecisions - c.n} more)</span>` : ''}</td><td>${c.followed}</td><td>${c.topOverride ? esc(toneName(c.topOverride)) + ' (' + c.overrides + ', ' + Math.round(c.share * 100) + '%)' : '—'}</td></tr>`).join('')}
</tbody></table></div>` : '<p class="muted">No tone choices recorded yet. A choice is recorded each time you polish a letter.</p>'}</section>
${similaritySection(similarity)}
${retired.length ? `<section aria-labelledby="retired"><h2 id="retired">Retired</h2>${retired.map(a => `<p class="muted">${describe(a)} (tuning ${a.id}, retired ${esc(new Date(a.retiredAt).toISOString().slice(0, 10))}).</p>`).join('')}</section>` : ''}
<p class="muted"><a href="/insights/tone">Tone outcomes</a> · <a href="/api/insights/tone/tuning">JSON</a></p>
</main></body></html>`;
}

export function createToneOutcomesHandler({snapshot, store, sendJson, sendHtml, now = () => Date.now(), similarity = null}) {
  const state = () => {
    const {rows = [], builtAt = null} = snapshot.read() || {};
    const items = toneOutcomeItems(rows, store.categories(), {now: now(), tosses: store.coinTosses?.() || []});
    return {items, report: toneOutcomeReport(items), builtAt};
  };
  const tuningState = () => {
    const {rows = []} = snapshot.read() || {}, adjustments = store.tuning();
    let sim = null;
    try { sim = similarity ? similarity() : null; } catch { sim = null; }
    return {tuning: proposeToneTuning({decisions: store.decisions(), rows: rows.map(r => ({reviewId: r.reviewId, stratum: stratumOf(r.advertiserRelationship)})), adjustments}), adjustments, similarity: sim};
  };
  const TUNING_ROUTES = ['/insights/tone/tuning/approve', '/insights/tone/tuning/retire'];
  return async (req, res, url) => {
    const method = req.method || 'GET', route = url.pathname;
    if (!((method === 'GET' && ['/insights/tone', '/api/insights/tone', '/insights/tone/tuning', '/api/insights/tone/tuning'].includes(route)) || (method === 'POST' && (route === '/insights/tone/confirm' || TUNING_ROUTES.includes(route))))) return false;
    if (!sameOrigin(req)) { sendJson(res, 403, {ok: false, error: 'Cross-origin access is not allowed.'}); return true; }
    if (!snapshot || !store) { sendJson(res, 503, {ok: false, error: 'Tone outcomes are unavailable in this configuration.'}); return true; }
    try {
      if (route.includes('/tuning')) return tuningRoute(req, res, url, method, route);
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

  async function tuningRoute(req, res, url, method, route) {
    if (method === 'GET') {
      const s = tuningState();
      if (route === '/api/insights/tone/tuning') sendJson(res, 200, {ok: true, ...s});
      else sendHtml(res, 200, renderToneTuning({...s, done: {approved: 'Approved. The suggestion now includes this adjustment.', retired: 'Retired. The suggestion no longer uses it.'}[url.searchParams.get('done')] || ''}));
      return true;
    }
    if (!String(req.headers['content-type'] || '').startsWith('application/x-www-form-urlencoded')) { sendJson(res, 415, {ok: false, error: 'Form submission required.'}); return true; }
    const body = await formBody(req);
    if (route.endsWith('/approve')) {
      const p = matchProposal(tuningState().tuning.proposals, {contextTone: body.get('contextTone'), stratum: body.get('stratum'), toTone: body.get('toTone')});
      if (!p) { sendJson(res, 409, {ok: false, error: 'That proposal is no longer shown. Reload Tone tuning.'}); return true; }
      store.approveTuning({...p, approvedAt: now()});
    } else if (!store.retireTuning(body.get('id'), now())) { sendJson(res, 404, {ok: false, error: 'That adjustment is not in use.'}); return true; }
    res.writeHead(303, {location: '/insights/tone/tuning?done=' + (route.endsWith('/approve') ? 'approved' : 'retired'), 'cache-control': 'no-store'}); res.end();
    return true;
  }
}
