// Portal confirmations page (/portal-confirmations) and its local JSON API (docs/portal-applications-design.md, Part 3).
// Gmail is only read, and only when you press the button. Nothing is ticked without your click.
import {readFile} from 'node:fs/promises';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const refuse = (message, statusCode) => { throw Object.assign(new Error(message), {statusCode}); };
const day = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'});
const name = a => [a.jobTitle || 'Untitled role', a.organisation].filter(Boolean).join(', ');
const outcomeLink = a => `<a href="/applications/${esc(encodeURIComponent(a.reviewId))}#application-outcome">Record the outcome</a>`;
const meta = i => `<p class="meta"><strong>${esc(i.subject || '(No subject)')}</strong><br>${esc(i.sender)}, ${esc(day(i.receivedOn))}</p>${i.possibleRejection ? '<p class="warn" data-possible-rejection>This may be a rejection. Read the email in Gmail before you decide.</p>' : ''}`;

function offered(i) {
  const one = i.applications.length === 1, a = i.applications[0];
  const choose = one ? `<p>Application: <a href="/applications/${esc(encodeURIComponent(a.reviewId))}">${esc(name(a))}</a></p>`
    : `<p><label>Which application? <select data-choose><option value="">Choose…</option>${i.applications.map(x => `<option value="${esc(x.reviewId)}">${x.likely ? 'Most likely: ' : ''}${esc(name(x))}${x.createdOn ? ', saved ' + esc(day(x.createdOn)) : ''}</option>`).join('')}</select></label></p>`;
  return `<li class="nmp-card" data-message-id="${esc(i.messageId)}"${one ? ` data-review-id="${esc(a.reviewId)}"` : ''}>${meta(i)}${choose}<button type="button" class="nmp-button nmp-button--primary" data-confirm>Tick Applied online</button></li>`;
}
const group = (key, title, note, items, row) => items.length ? `<section data-group="${key}"><h2>${title} (${items.length})</h2><p class="nmp-muted">${note}</p><ul>${items.map(row).join('')}</ul></section>` : '';

export function renderPortalConfirmationsPage(view) {
  const off = !view.enabled ? 'Portal confirmations is off. Switch on <strong>Gmail connection</strong>, <strong>Career-portal applications</strong> and <strong>Portal confirmations</strong> in <a href="/settings/features">Feature toggles</a>, then restart JobApp.'
    : !view.canRead ? 'Reading Gmail is off here (it needs ENABLE_GMAIL=true and Gmail read access), so checking is unavailable.' : '';
  const s = view.scan, summary = s ? `Last check: read ${s.read} email(s) from the last ${s.days} days; ${s.found} looked like application confirmations. ${view.done} belong to applications you have already ticked.${s.replies ? ` ${s.replies} more left out: replies to emails you sent, not career-portal confirmations.` : ''}${s.limited ? ' Gmail had more emails than one check reads, so older ones were left out.' : ''}` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Portal confirmations</title>
<style>[data-group] ul{list-style:none;padding:0;margin:0;display:grid;gap:12px}.meta{margin:0 0 .4rem;overflow-wrap:anywhere}.warn{color:#854d0e;background:#fef3c7;padding:.3rem .6rem;border-radius:6px}select{font:inherit;max-width:100%}#confirmations-form{display:flex;flex-wrap:wrap;gap:.6rem;align-items:center}</style></head>
<body class="nmp-page"><main class="nmp-main"><header class="nmp-page-header"><div class="nmp-page-header__text"><h1>Portal confirmations</h1>
<p class="nmp-page-header__lead">Finds the "we have received your application" emails that career portals send you, and offers to tick <strong>Applied online</strong>. Gmail is only read: no AI, no cost, and nothing is sent. No email found does not mean you did not apply, because some portals send none. <a href="/next-steps?show=apply-online">Back to Apply online</a></p></div></header>
${off ? `<p class="nmp-status nmp-status--warning" data-confirmations-off>${off}</p>` : ''}
<div class="nmp-card"><form id="confirmations-form"><button type="submit" class="nmp-button nmp-button--primary" id="confirmations-check"${off ? ' disabled' : ''}>Check Gmail for confirmations</button>
<label>Emails from the last <select id="confirmations-days">${view.days.map(d => `<option value="${d}"${(s?.days || 30) === d ? ' selected' : ''}>${d} days</option>`).join('')}</select></label></form><p id="confirmations-status" role="status" class="nmp-muted">${esc(summary)}</p></div>
<div data-confirmations>${group('strong', 'Ready to tick', 'The employer and the job title (or reference) fit one career-portal application.', view.strong, offered)}
${group('possible', 'Please check', 'The email names the employer only, fits more than one application, or the application\'s route is Not known. Where there is a choice, Most likely is the application you saved last before the email came. Ticking also sets the route to Career portal.', view.possible, offered)}
${group('rejections', 'Possible rejections', 'These belong to applications you have already ticked.', view.rejections, i => `<li class="nmp-card">${meta(i)}<p>${i.applications.map(a => esc(name(a)) + ': ' + outcomeLink(a)).join('<br>')}</p></li>`)}
${group('unmatched', 'Not matched', 'No saved application fits. Nothing changes. You can tick Applied online on the application page yourself.', view.unmatched, i => `<li>${meta(i)}</li>`)}
${s && !view.strong.length && !view.possible.length ? '<p class="nmp-status nmp-status--info" data-confirmations-empty>Nothing new to tick.</p>' : ''}</div>
</main><script type="module" src="/portal-confirmations-client.js" nonce="__SCRIPT_NONCE__"></script></body></html>`;
}

async function jsonBody(req) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) refuse('JSON required.', 415);
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > 4096) refuse('Request too large.', 413); chunks.push(Buffer.from(chunk)); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') || {}; } catch { return refuse('Valid JSON required.', 400); }
}

export function createPortalConfirmationsHandler({confirmations, onConfirmed = () => {}, sendJson, sendHtml, sendText}) {
  return async (req, res, url) => {
    const method = req.method || 'GET', route = url.pathname;
    if (method === 'GET' && route === '/portal-confirmations-client.js') { sendText(res, 200, await readFile(new URL('./portal-confirmations-client.js', import.meta.url), 'utf8'), {'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store'}); return true; }
    if (method === 'GET' && route === '/portal-confirmations') { sendHtml(res, 200, renderPortalConfirmationsPage(confirmations.view()), {'cache-control': 'no-store'}); return true; }
    if (!['/api/portal-confirmations/check', '/api/portal-confirmations/confirm'].includes(route)) return false;
    try {
      if (method !== 'POST') refuse('Use POST.', 405);
      const origin = req.headers.origin;
      if ((origin && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`) || req.headers['sec-fetch-site'] === 'cross-site') refuse('Use the Portal confirmations page of this app, on this computer.', 403);
      if (req.socket?.remoteAddress && !LOOPBACK.includes(req.socket.remoteAddress)) refuse('Loopback connection required.', 403);
      const body = await jsonBody(req);
      if (route.endsWith('/check')) { const v = await confirmations.scan({days: body.days}); sendJson(res, 200, {ok: true, strong: v.strong.length, possible: v.possible.length, unmatched: v.unmatched.length}); }
      else { const done = confirmations.confirm(body); onConfirmed(); sendJson(res, 200, {ok: true, ...done}); }
    } catch (error) { sendJson(res, error.statusCode || 500, {ok: false, error: error.statusCode ? error.message : 'Portal confirmations failed. Nothing was sent or changed in Gmail. Reload the page and try again.'}); }
    return true;
  };
}
