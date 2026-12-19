// Job Scout page (/job-scout) and its local JSON API. Read-only towards Gmail; Import opens the LinkedIn advert so your
// advert reader imports it as usual. Nothing here applies, drafts or sends anything.
import {readFile} from 'node:fs/promises';
import {sourceLabel} from '../../domain/scout/job-boards.js';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const when = ms => Number.isFinite(Number(ms)) && Number(ms) > 0 ? new Date(Number(ms)).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '';
const day = iso => String(iso || '').slice(0, 10);
const PATTERN = {remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site', unknown: ''};
const STATUS = {'import-opened': 'Import opened', imported: 'Imported', dismissed: 'Dismissed'};
const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
// Status filter for the listed adverts (shortlist, weak matches, already applied or imported). Dismissed stays in its own section.
export const STATUS_FILTERS = [['all', 'All'], ['new', 'New'], ['opened', 'Import opened'], ['imported', 'Already imported or applied']];
export const filterStateOf = c => c.band === 'seen' || c.status === 'imported' ? 'imported' : c.status === 'import-opened' ? 'opened' : 'new';
const statusFilterOf = v => STATUS_FILTERS.some(([k]) => k === v) ? v : 'all';

function card(c, {restore = false} = {}) {
  const meta = [c.company, c.location, PATTERN[c.workPattern] || '', c.salary].filter(Boolean).map(esc).join(' · ');
  const f = c.factors;
  const breakdown = f ? `<p class="factors">Fit ${f.fit}/50 · Location ${f.location}/20 · Past outcomes ${f.outcomes}/20 · Freshness ${f.freshness}/10${c.hasDescription ? ' · scored on the full advert' : ' · scored on the alert only'}</p>` : '';
  const ai = c.aiView ? `<p class="ai" data-ai-view><strong>AI view (${esc(c.aiView.fit)}):</strong> ${esc(c.aiView.note)}</p>` : '';
  const status = STATUS[c.status] ? `<span class="status" data-status="${esc(c.status)}">${esc(STATUS[c.status])}</span>` : '';
  const actions = restore
    ? `<button type="button" class="nmp-button" data-restore="${esc(c.key)}">Restore</button>`
    : `${c.status === 'imported' ? '' : `<a class="nmp-button" href="${esc(c.link)}" target="_blank" rel="noopener noreferrer" data-import="${esc(c.key)}"${c.source && c.source !== 'linkedin-alert' ? ' data-paste-import' : ''}>Import</a>`}<button type="button" class="nmp-button" data-dismiss="${esc(c.key)}">Dismiss</button>`;
  return `<article class="card band-${esc(c.band)}" data-candidate="${esc(c.key)}" data-state="${restore ? 'dismissed' : filterStateOf(c)}"><div class="score" aria-label="Score ${esc(c.score)} out of 100">${c.band === 'seen' ? '—' : esc(c.score)}</div>
<div class="body"><h3><a href="${esc(c.link)}" target="_blank" rel="noopener noreferrer">${esc(c.title)}</a> ${status}</h3><p class="meta">${meta}</p>
<p class="reason" data-reason>${esc(c.reason)}</p>${breakdown}${ai}<p class="muted" data-source="${esc(c.source)}">From ${esc(sourceLabel(c.source))}${c.receivedAt ? ', received ' + esc(day(c.receivedAt)) : ''}.${(c.alsoOn || []).length ? ` Also in ${c.alsoOn.map(x => `<a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">${esc(sourceLabel(x.source))}</a>`).join(', ')}.` : ''}</p></div>
<div class="actions">${actions}</div></article>`;
}

// boards: the extra job boards switched on for this server (Feature toggles); each needs its own tick here.
function boardsField(p, boards) {
  if (!boards.length) return '';
  const ticks = boards.map(b => `<label><input type="checkbox" name="board" value="${esc(b.id)}"${(p.boards || []).includes(b.id) ? ' checked' : ''}> ${esc(b.label)} <span class="muted">(${esc(b.sender)})</span></label>`).join(' ');
  return `<fieldset data-boards><legend>Also read job alerts from</legend>${ticks}</fieldset>`;
}

function prefsForm(p, boards = []) {
  const opt = (k, v) => [[1, 'Welcome'], [0.5, 'Acceptable'], [0, 'Not for me']].map(([n, l]) => `<option value="${n}"${Number(p.patterns[k]) === n ? ' selected' : ''}>${l}</option>`).join('') + (![1, 0.5, 0].includes(Number(v)) ? `<option value="${esc(v)}" selected>${esc(v)}</option>` : '');
  return `<form id="scout-preferences"><div class="grid">
<label>Places you would work in (comma-separated)<input name="places" value="${esc(p.places.join(', '))}" placeholder="Manchester, London"></label>
<label>Leave out job titles containing (comma-separated)<input name="excludeTerms" value="${esc(p.excludeTerms.join(', '))}" placeholder="Developer, Engineer"></label>
<label>Remote <select name="remote">${opt('remote', p.patterns.remote)}</select></label>
<label>Hybrid <select name="hybrid">${opt('hybrid', p.patterns.hybrid)}</select></label>
<label>On-site <select name="onsite">${opt('onsite', p.patterns.onsite)}</select></label>
<label>Weak match below (score) <input name="minScore" type="number" min="0" max="100" value="${esc(p.minScore)}"></label>
</div>${boardsField(p, boards)}<button type="submit" class="nmp-button nmp-button--primary">Save preferences</button> <span class="muted">Saved preferences apply at the next run or rescore.</span></form>`;
}

function filterBar(listed, current) {
  const count = key => key === 'all' ? listed.length : listed.filter(c => filterStateOf(c) === key).length;
  const links = STATUS_FILTERS.map(([key, label]) => `<a class="chip${key === current ? ' on' : ''}" href="/job-scout${key === 'all' ? '' : '?status=' + key}" data-filter="${key}"${key === current ? ' aria-current="true"' : ''}>${esc(label)} (${count(key)})</a>`).join('');
  return `<nav class="filters" aria-label="Filter adverts by status"><span class="muted">Show:</span> ${links}</nav>`;
}

export function renderJobScoutPage(view, {enabled = {}, statusFilter = 'all'} = {}) {
  const current = statusFilterOf(statusFilter);
  const keep = list => current === 'all' ? list : list.filter(c => filterStateOf(c) === current);
  const bar = filterBar([...view.items, ...view.weak, ...view.seen], current);
  const filterNote = current === 'all' ? '' : ` Showing only: ${esc(STATUS_FILTERS.find(([k]) => k === current)[1])}.`;
  view = {...view, items: keep(view.items), weak: keep(view.weak), seen: keep(view.seen)};
  const last = view.lastRun;
  const lastText = last ? `Last run: ${esc(last.trigger === 'daily' ? 'daily' : 'manual')}, ${esc(when(last.startedAt))}, ${esc(last.status.replace(/-/g, ' '))}${last.summary ? ` — ${last.summary.found} advert(s) found, ${last.summary.added} new` : ''}.` : 'Job Scout has not run yet.';
  const problems = (last?.summary?.sources || []).filter(s => !s.ok).map(s => `<p class="nmp-status nmp-status--warning" data-source-problem>${esc(s.name)}: ${esc(s.error)} Not retried.</p>`).join('') + (last?.summary?.error ? `<p class="nmp-status nmp-status--warning">${esc(last.summary.error)}</p>` : '') + (last?.summary?.ai?.message ? `<p class="muted" data-ai-message>AI second opinion: ${esc(last.summary.ai.message)}</p>` : '');
  const off = !enabled.scout ? `<p class="nmp-status nmp-status--warning" data-scout-off>Reading job alerts is off. Switch on <strong>Gmail connection</strong> and <strong>Job Scout</strong> in <a href="/settings/features">Feature toggles</a>, then restart JobApp. You can still rescore the adverts already listed.</p>` : '';
  const daily = enabled.daily ? `Daily run: on, after ${esc(view.dailyTime)} while JobApp is running.` : 'Daily run: off (switch on <em>Job Scout daily run</em> in Feature toggles).';
  const ai = view.aiAvailable ? `<label class="inline"><input type="checkbox" name="ai" id="scout-ai"> Ask the AI for a second opinion on the top ten (paid)</label>
<label class="inline">Limit for this run $<input type="number" name="maxUsd" id="scout-max" min="0" max="1" step="0.01" value="0.05"></label> <span id="scout-estimate" class="muted" data-ai-estimate></span>` : '';
  const section = (id, title, list, empty, opts) => `<section class="nmp-card" aria-labelledby="${id}"><h2 id="${id}">${title} <span class="count">(${list.length})</span></h2>${list.length ? list.map(c => card(c, opts)).join('') : `<p class="muted">${empty}</p>`}</section>`;
  const folded = (id, title, list, opts) => list.length ? `<details class="nmp-card nmp-card--fold" data-section="${id}"><summary>${title} (${list.length})</summary>${list.map(c => card(c, opts)).join('')}</details>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Job Scout</title>
<style>.count{color:var(--nmp-muted);font-weight:normal}.muted{color:var(--nmp-muted);font-size:.92rem}
.card{display:grid;grid-template-columns:4rem 1fr auto;gap:12px;border-top:1px solid #e2e8f0;padding:12px 0}.card:first-of-type{border-top:0}.score{font-size:1.5rem;font-weight:700;text-align:center;border-radius:8px;background:#e0e7ff;padding:.4rem 0;height:fit-content}
.band-strong .score{background:#dcfce7}.band-weak .score{background:#f1f5f9;color:#64748b}.card h3{margin:0;font-size:1.05rem}.meta,.reason,.factors,.ai{margin:.2rem 0}.reason{font-weight:500}.factors{color:#475569;font-size:.88rem}
.ai{background:#eff6ff;padding:.3rem .5rem;border-radius:6px;font-size:.92rem}.status{font-size:.8rem;background:#fef3c7;border-radius:999px;padding:.1rem .5rem;font-weight:normal}.actions{display:flex;gap:6px;align-items:flex-start}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px;margin-bottom:10px}label{display:flex;flex-direction:column;gap:4px;font-size:.92rem}label.inline{display:inline-flex;flex-direction:row;align-items:center}input,select{font:inherit;padding:4px 6px}
.filters{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:16px 0 0}.chip{border:1px solid #94a3b8;border-radius:999px;padding:3px 12px;background:#fff;color:#172033;text-decoration:none;font-size:.92rem}.chip.on{background:#1d4ed8;border-color:#1d4ed8;color:#fff}
@media (max-width:640px){.card{grid-template-columns:3rem 1fr}.actions{grid-column:1/-1;flex-wrap:wrap}}#scout-run-form{display:flex;flex-wrap:wrap;gap:8px;align-items:center}</style></head><body class="nmp-page"><main class="nmp-main">
<header class="nmp-page-header"><div class="nmp-page-header__text"><h1>Job Scout</h1>
<p class="nmp-page-header__lead">Job Scout reads your LinkedIn job-alert emails (read-only), scores each advert on CV and evidence fit (50), location and work pattern (20), past outcomes (20) and freshness (10), and lists the best first. Import opens the advert on LinkedIn so your advert reader imports it as usual; after that Job Scout rescores it on the full description. Adverts from other job boards you tick in Preferences open on that board, and you add them with "Add an advert from any job site". Nothing is applied for, drafted or sent.</p></div></header>
${off}
<div class="nmp-card"><form id="scout-run-form"><button type="submit" class="nmp-button nmp-button--primary" id="scout-run"${view.running ? ' disabled' : ''}>Run Job Scout now</button> <button type="button" class="nmp-button" id="scout-rescore">Rescore without reading Gmail</button> ${ai}</form>
<p data-last-run>${lastText}</p><p class="muted">${daily}</p>${problems}<p id="scout-status" role="status" class="muted"></p></div>
${bar}
${section('scout-shortlist', 'Shortlist', view.items, current === 'all' ? 'No adverts above your weak-match score yet. Run Job Scout to read new job alerts.' : 'No shortlisted adverts match this filter.' + filterNote)}
${folded('weak', 'Weak matches', view.weak)}${folded('seen', 'Already applied or imported', view.seen)}${folded('dismissed', 'Dismissed', view.dismissed, {restore: true})}
<details class="nmp-card nmp-card--fold" data-section="preferences"><summary>Preferences</summary>${prefsForm(view.preferences, view.boards || [])}</details>
</main><script type="module" src="/job-scout-client.js" nonce="__SCRIPT_NONCE__"></script></body></html>`;
}

async function jsonBody(req) {
  if (String(req.headers['content-type'] || '').split(';')[0].trim() !== 'application/json') throw Object.assign(new Error('JSON required.'), {statusCode: 415});
  const chunks = []; let n = 0;
  for await (const b of req) { n += b.length; if (n > 16 * 1024) throw Object.assign(new Error('Request too large.'), {statusCode: 413}); chunks.push(Buffer.from(b)); }
  try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(); return v; } catch { throw Object.assign(new Error('Valid JSON required.'), {statusCode: 400}); }
}

// scout: the Job Scout use case (or null when its store could not open). enabled: {scout, daily} from the feature toggles.
export function createJobScoutHandler({scout, enabled = () => ({}), sendJson, sendHtml, sendText}) {
  return async (req, res, url) => {
    const route = url.pathname, method = req.method || 'GET';
    if (method === 'GET' && route === '/job-scout-client.js') { sendText(res, 200, await readFile(new URL('./job-scout-client.js', import.meta.url), 'utf8'), {'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store'}); return true; }
    if (route !== '/job-scout' && !route.startsWith('/api/job-scout')) return false;
    res.setHeader?.('cache-control', 'no-store');
    const origin = req.headers.origin;
    if ((origin && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`) || req.headers['sec-fetch-site'] === 'cross-site') { sendJson(res, 403, {ok: false, error: 'Cross-origin access is not allowed.'}); return true; }
    if (!scout) { sendJson(res, 503, {ok: false, error: 'Job Scout is unavailable: its local database could not open.'}); return true; }
    try {
      if (method === 'GET' && route === '/job-scout') { sendHtml(res, 200, renderJobScoutPage(scout.view(), {enabled: enabled(), statusFilter: url.searchParams?.get('status') || 'all'})); return true; }
      if (method === 'GET' && route === '/api/job-scout') { sendJson(res, 200, {ok: true, ...scout.view()}); return true; }
      if (method === 'GET' && route === '/api/job-scout/ai-estimate') { sendJson(res, 200, {ok: true, ...scout.aiEstimate()}); return true; }
      if (method !== 'POST') throw Object.assign(new Error('Unsupported route or method.'), {statusCode: 404});
      if (req.socket?.remoteAddress && !LOOPBACK.includes(req.socket.remoteAddress)) throw Object.assign(new Error('Loopback connection required.'), {statusCode: 403});
      const body = await jsonBody(req);
      if (route === '/api/job-scout/run') {
        const collect = body.rescoreOnly !== true;
        if (collect && !enabled().scout) throw Object.assign(new Error('Reading job alerts is off. Switch on Gmail connection and Job Scout in Feature toggles, then restart JobApp.'), {statusCode: 409});
        const result = await scout.run({trigger: 'manual', collect, ai: body.ai ? {maxUsd: body.ai.maxUsd} : null});
        sendJson(res, 200, {ok: true, ...result}); return true;
      }
      if (route === '/api/job-scout/dismiss') { sendJson(res, 200, {ok: true, candidate: scout.dismiss(body.key, body.dismissed !== false)}); return true; }
      if (route === '/api/job-scout/import-opened') { sendJson(res, 200, {ok: true, candidate: scout.importOpened(body.key)}); return true; }
      if (route === '/api/job-scout/preferences') { sendJson(res, 200, {ok: true, preferences: scout.setPreferences(body)}); return true; }
      throw Object.assign(new Error('Unsupported route or method.'), {statusCode: 404});
    } catch (e) { sendJson(res, e.statusCode || 500, {ok: false, error: e.statusCode ? e.message : 'Job Scout failed; nothing was sent or changed in Gmail.'}); }
    return true;
  };
}
