// Apply-online leads page (/apply-online-leads) and its local JSON API (docs/apply-online-leads-design.md).
// Read-only towards Gmail; links open in a new tab and are never fetched. Nothing here sends anything.
import {readFile} from 'node:fs/promises';
import {DEFAULT_LOOK_BACK_DAYS, MAX_LOOK_BACK_DAYS} from '../../domain/leads/apply-online-lead.js';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const day = ms => Number(ms) > 0 ? new Date(Number(ms)).toISOString().slice(0, 10) : '';
const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const httpsOnly = url => { try { const u = new URL(url); return u.protocol === 'https:' ? u.href : ''; } catch { return ''; } };

// "Add a role from their site": the home page opens "Add an advert from any job site" with these filled in.
export function addRoleHref(lead) {
  const role = (lead.links || []).find(l => l.kind === 'role');
  const q = new URLSearchParams({addAdvert: '1', advertiser: lead.organisation || ''});
  if (role && httpsOnly(role.url)) q.set('link', role.url);
  return '/?' + q.toString() + '#add-advert';
}

function card(lead) {
  const links = (lead.links || []).filter(l => httpsOnly(l.url)).map(l => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" data-lead-link="${esc(l.kind)}">${esc(l.label)}</a> <span class="muted">${esc(new URL(l.url).hostname)}</span></li>`).join('');
  const who = [esc(lead.fromName || ''), lead.fromAddress ? `&lt;${esc(lead.fromAddress)}&gt;` : ''].filter(Boolean).join(' ');
  const app = lead.reviewId ? `<a href="/applications/${esc(encodeURIComponent(lead.reviewId))}">${esc(lead.jobTitle || 'the application')}</a>` : '';
  const due = lead.due ? '<span class="badge due" data-due>Check their careers page</span>' : '';
  const joined = lead.joinedAt ? `<span class="badge joined" data-joined>Joined talent community ${esc(day(lead.joinedAt))}</span>` : '';
  const hidden = lead.hidden ? `<span class="badge">${lead.hidden.reason === 'done' ? 'Done' : 'Not for me'}</span>` : '';
  const actions = lead.hidden
    ? `<button type="button" class="nmp-button" data-action="restore">Show again</button>`
    : `<a class="nmp-button nmp-button--primary" href="${esc(addRoleHref(lead))}" data-add-role>Add a role from their site</a>
<button type="button" class="nmp-button" data-action="joined" aria-pressed="${lead.joinedAt ? 'true' : 'false'}">${lead.joinedAt ? 'Undo joined' : 'Joined talent community'}</button>
<label class="inline">Check again on <input type="date" value="${esc(lead.checkAgainOn || '')}" data-check-again></label>
${lead.due ? '<button type="button" class="nmp-button" data-action="checked">Checked: remind me in 14 days</button>' : ''}
${lead.thankUrl ? `<a class="nmp-button" href="${esc(lead.thankUrl)}" data-thank title="Opens the Reply assistant on the application page; it makes a Gmail draft only">Thank them</a>` : ''}
<button type="button" class="nmp-button" data-action="done">Done</button> <button type="button" class="nmp-button" data-action="not-for-me">Not for me</button>`;
  return `<article class="nmp-card lead" data-lead="${esc(lead.id)}"><h2>${esc(lead.organisation)} ${due}${joined}${hidden}</h2>
<p class="meta">${who}${lead.receivedAt ? ', ' + esc(day(lead.receivedAt)) : ''}${app ? ' · in reply to ' + app : ''}${lead.replies > 1 ? ` · ${esc(lead.replies)} replies` : ''}</p>
${lead.excerpt ? `<blockquote data-excerpt>${esc(lead.excerpt)}</blockquote>` : ''}${links ? `<ul class="links">${links}</ul>` : '<p class="muted">No link in their reply.</p>'}
<div class="actions">${actions}</div></article>`;
}

export function renderApplyOnlineLeadsPage(view) {
  const off = !view.enabled ? '<p class="nmp-status nmp-status--warning" data-leads-off>Apply-online leads is off. Switch on <strong>Gmail connection</strong> and <strong>Apply-online leads</strong> in <a href="/settings/features">Feature toggles</a>, then restart JobApp.</p>'
    : !view.canScan ? '<p class="nmp-status nmp-status--warning" data-leads-off>Reading Gmail is off here (it needs ENABLE_GMAIL=true and Gmail read access), so scanning is unavailable. Saved leads are still listed.</p>' : '';
  const hiddenView = view.show === 'hidden';
  const tabs = `<nav class="filters" aria-label="Which leads"><a class="chip${hiddenView ? '' : ' on'}" href="/apply-online-leads"${hiddenView ? '' : ' aria-current="true"'}>Open (${esc(view.counts.open)})</a> <a class="chip${hiddenView ? ' on' : ''}" href="/apply-online-leads?show=hidden"${hiddenView ? ' aria-current="true"' : ''}>Done or not for me (${esc(view.counts.hidden)})</a></nav>`;
  const list = view.leads.length ? view.leads.map(card).join('\n') : `<p class="nmp-card muted" data-empty>${hiddenView ? 'Nothing hidden.' : 'No leads yet. Scan for leads to read the replies to the emails JobApp sent.'}</p>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Apply-online leads</title>
<style>.muted{color:var(--nmp-muted);font-size:.92rem}.lead h2{margin:0 0 .3rem;font-size:1.1rem;display:flex;flex-wrap:wrap;gap:.4rem;align-items:center}.meta{margin:.1rem 0 .4rem;color:#475569;overflow-wrap:anywhere}
blockquote{margin:.4rem 0;padding:.4rem .7rem;border-left:3px solid #cbd5e1;background:#f8fafc;color:#334155}.links{margin:.4rem 0;padding-left:1.2rem}.links li{margin:.15rem 0;overflow-wrap:anywhere}
.badge{font-size:.8rem;font-weight:600;border-radius:999px;padding:.1rem .55rem;background:#e2e8f0;color:#334155}.badge.due{background:#fef3c7;color:#854d0e}.badge.joined{background:#dcfce7;color:#166534}
.actions{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin-top:.5rem}label.inline{display:inline-flex;gap:.4rem;align-items:center;font-size:.92rem}input{font:inherit;padding:3px 6px}
.filters{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0}.chip{border:1px solid #94a3b8;border-radius:999px;padding:3px 12px;background:#fff;color:#172033;text-decoration:none;font-size:.92rem}.chip.on{background:#1d4ed8;border-color:#1d4ed8;color:#fff}
#leads-scan-form{display:flex;flex-wrap:wrap;gap:.6rem;align-items:center}</style></head><body class="nmp-page"><main class="nmp-main">
<header class="nmp-page-header"><div class="nmp-page-header__text"><h1>Apply-online leads</h1>
<p class="nmp-page-header__lead">Organisations that answered your email with "apply on our careers site" or "join our talent community". Scan for leads reads the replies to emails JobApp sent (read-only): no AI, no cost, and nothing is sent. Links open in a new tab.</p></div></header>
${off}
<div class="nmp-card"><form id="leads-scan-form"><button type="submit" class="nmp-button nmp-button--primary" id="leads-scan"${view.enabled && view.canScan ? '' : ' disabled'}>Scan for leads</button>
<label class="inline">Replies from the last <input type="number" id="leads-days" min="1" max="${MAX_LOOK_BACK_DAYS}" value="${DEFAULT_LOOK_BACK_DAYS}" style="width:5rem"> days</label></form>
<p id="leads-status" role="status" class="muted">${view.counts.due ? esc(view.counts.due) + ' lead(s) due for a check of their careers page.' : ''}</p></div>
${tabs}
<section aria-label="Leads" data-leads>${list}</section>
</main><script type="module" src="/apply-online-leads-client.js" nonce="__SCRIPT_NONCE__"></script></body></html>`;
}

async function jsonBody(req) {
  if (String(req.headers['content-type'] || '').split(';')[0].trim() !== 'application/json') throw Object.assign(new Error('JSON required.'), {statusCode: 415});
  const chunks = []; let n = 0;
  for await (const b of req) { n += b.length; if (n > 8 * 1024) throw Object.assign(new Error('Request too large.'), {statusCode: 413}); chunks.push(Buffer.from(b)); }
  try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(); return v; } catch { throw Object.assign(new Error('Valid JSON required.'), {statusCode: 400}); }
}

// leads: the apply-online leads use case, or null when its store could not open.
export function createApplyOnlineLeadsHandler({leads, sendJson, sendHtml, sendText}) {
  return async (req, res, url) => {
    const route = url.pathname, method = req.method || 'GET';
    if (method === 'GET' && route === '/apply-online-leads-client.js') { sendText(res, 200, await readFile(new URL('./apply-online-leads-client.js', import.meta.url), 'utf8'), {'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store'}); return true; }
    if (route !== '/apply-online-leads' && !route.startsWith('/api/apply-online-leads')) return false;
    res.setHeader?.('cache-control', 'no-store');
    const origin = req.headers.origin;
    if ((origin && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`) || req.headers['sec-fetch-site'] === 'cross-site') { sendJson(res, 403, {ok: false, error: 'Cross-origin access is not allowed.'}); return true; }
    if (!leads) { sendJson(res, 503, {ok: false, error: 'Apply-online leads is unavailable: its local database could not open.'}); return true; }
    try {
      const show = url.searchParams?.get('show') === 'hidden' ? 'hidden' : 'open';
      if (method === 'GET' && route === '/apply-online-leads') { sendHtml(res, 200, renderApplyOnlineLeadsPage(leads.list({show}))); return true; }
      if (method === 'GET' && route === '/api/apply-online-leads') { sendJson(res, 200, {ok: true, ...leads.list({show})}); return true; }
      if (method !== 'POST') throw Object.assign(new Error('Unsupported route or method.'), {statusCode: 404});
      if (req.socket?.remoteAddress && !LOOPBACK.includes(req.socket.remoteAddress)) throw Object.assign(new Error('Loopback connection required.'), {statusCode: 403});
      const body = await jsonBody(req);
      if (route === '/api/apply-online-leads/scan') { sendJson(res, 200, {ok: true, ...await leads.scan({days: body.days})}); return true; }
      if (route === '/api/apply-online-leads/update') { sendJson(res, 200, {ok: true, ...leads.update(body)}); return true; }
      throw Object.assign(new Error('Unsupported route or method.'), {statusCode: 404});
    } catch (e) { sendJson(res, e.statusCode || 500, {ok: false, error: e.statusCode ? e.message : 'Apply-online leads failed; nothing was sent or changed in Gmail.'}); }
    return true;
  };
}
