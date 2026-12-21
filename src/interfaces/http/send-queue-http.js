// Background send queue: the Sending page (/sending), its scripts, and the JSON API under /api/send-queue.
// Changes are accepted only from this app's own pages on this computer.
import {readFile} from 'node:fs/promises';

const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
export function isOwnPage(req) {
  const origin = req.headers.origin, site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return false;
  const same = origin === `http://${req.headers.host}` || (origin === 'null' && site === 'same-origin');
  return same && LOOPBACK.includes(req.socket?.remoteAddress);
}

const ASSETS = new Map([['/send-queue-page.js', './send-queue-page.js'], ['/send-queue-note.js', './send-queue-note.js']]);

export const SENDING_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sending and drafting</title>
<style>.line{font-weight:600;font-size:1.05rem}.nmp-card h3{margin:10px 0 4px;font-size:.98rem}
.state{border-radius:999px;padding:1px 9px;font-size:.82rem;font-weight:600;white-space:nowrap}.s-waiting{background:#e0f2fe;color:#075985}.s-sending{background:#dbeafe;color:#1e40af}
.s-sent{background:#dcfce7;color:#166534}.s-drafting{background:#dbeafe;color:#1e40af}.s-drafted{background:#ede9fe;color:#5b21b6}.s-held{background:#fef3c7;color:#92400e}.s-failed,.s-uncertain{background:#fee2e2;color:#991b1b}
.muted{color:var(--nmp-muted);font-size:.9rem}td .nmp-button{min-height:32px;padding:2px 10px;font-size:.85rem}
details.group{border-top:1px solid var(--nmp-line);padding:6px 0}details.group>summary{cursor:pointer;font-weight:600}details.group .nmp-table-wrap{margin-top:6px}.more{margin-top:8px}</style></head><body class="nmp-page"><main class="nmp-main">
<header class="nmp-page-header"><div class="nmp-page-header__text"><h1>Sending and drafting</h1>
<p class="nmp-page-header__lead">Emails you approved per application are sent here one at a time, in order, while you work on other applications. Gmail drafts you queued are made here too; a draft is never sent until you approve sending. Nothing is retried: a problem pauses the queue. An email changed after approval is held until you approve it again. <a href="/outreach-queue">Outreach queue</a></p></div>
<div class="nmp-page-header__actions"><button type="button" class="nmp-button" data-send-queue-action="pause">Pause</button><button type="button" class="nmp-button nmp-button--primary" data-send-queue-action="resume">Resume</button>
<button type="button" class="nmp-button nmp-button--danger" data-send-queue-action="stop" title="Pause and take every waiting email off the send queue; the Outreach queue rows stay">Stop</button></div></header>
<div class="nmp-status nmp-status--info"><span class="line" role="status" aria-live="polite" data-send-queue-line>Loading…</span></div>
<p data-send-queue-error role="alert" class="nmp-status nmp-status--error"></p>
<section class="nmp-card"><h2>Needs you or still to do</h2><div data-send-queue-open></div></section>
<section class="nmp-card" data-send-queue-ready-section hidden><h2>Drafts ready to check</h2><p class="muted">Check these drafts in Gmail, then approve sending on the application. Sent or deleted some in Gmail yourself? Check Gmail finds out and records it; it only reads Gmail.</p>
<p><button type="button" class="nmp-button" data-send-queue-check-all title="Read-only: checks every draft listed here once (at most 25 at a time). Nothing is sent.">Check all in Gmail</button></p>
<p class="nmp-status nmp-status--info" data-send-queue-check role="status" aria-live="polite" hidden></p><div data-send-queue-ready></div></section>
<section class="nmp-card"><h2>Sent today</h2><div data-send-queue-today></div></section>
<section class="nmp-card"><h2>Earlier</h2><div data-send-queue-earlier></div><p class="muted" data-send-queue-keep>Sent emails leave this page after 30 days. They stay in the outreach history and in Gmail Sent.</p></section>
<details class="nmp-card nmp-card--fold"><summary>Recent events</summary><ul data-send-queue-events></ul></details>
</main><script type="module" src="/send-queue-page.js" nonce="__SCRIPT_NONCE__"></script></body></html>`;

async function readJson(req, limit = 64 * 1024) {
  let size = 0; const chunks = [];
  for await (const chunk of req) { size += chunk.length; if (size > limit) throw Object.assign(new Error('Request too large.'), {statusCode: 413}); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw Object.assign(new Error('Invalid JSON.'), {statusCode: 400}); }
}

// draftCheck (optional): Check Gmail and Remove from list for "Drafts ready to check" (check-drafts.js).
export function createSendQueueHandler({sendQueue, draftCheck = null, sendJson, sendHtml}) {
  return async (req, res, url) => {
    const p = url.pathname, method = req.method || 'GET';
    if (ASSETS.has(p) && method === 'GET') {
      res.writeHead(200, {'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff'});
      res.end(await readFile(new URL(ASSETS.get(p), import.meta.url), 'utf8'));
      return true;
    }
    if (p === '/sending' && method === 'GET') { sendHtml(res, 200, SENDING_PAGE); return true; }
    if (p !== '/api/send-queue' && !p.startsWith('/api/send-queue/')) return false;
    if (!sendQueue) { sendJson(res, method === 'GET' && p === '/api/send-queue' ? 200 : 503, method === 'GET' && p === '/api/send-queue' ? {ok: true, enabled: false} : {ok: false, error: 'The send queue is unavailable in this configuration.'}); return true; }
    try {
      if (method === 'GET' && p === '/api/send-queue') { sendJson(res, 200, {ok: true, ...sendQueue.status()}); return true; }
      if (method === 'GET' && p === '/api/send-queue/day') { sendJson(res, 200, {ok: true, ...sendQueue.day({day: url.searchParams.get('day'), offset: url.searchParams.get('offset')})}); return true; }
      if (method === 'GET' && p === '/api/send-queue/draft-preview') { sendJson(res, 200, {ok: true, ...sendQueue.draftPreview(String(url.searchParams.get('reviewId') || ''))}); return true; }
      if (method === 'GET' && p === '/api/send-queue/preview') { sendJson(res, 200, {ok: true, ...sendQueue.preview(String(url.searchParams.get('reviewId') || ''))}); return true; }
      if (method !== 'POST') { sendJson(res, 405, {ok: false, error: 'Use POST.'}); return true; }
      if (!isOwnPage(req)) { sendJson(res, 403, {ok: false, error: 'Use the Sending page or the application page of this app, on this computer.'}); return true; }
      const body = await readJson(req);
      const action = p.slice('/api/send-queue/'.length);
      const handlers = {approve: () => sendQueue.approve(body), 'queue-drafts': () => sendQueue.queueDrafts(body), pause: () => sendQueue.pause(), resume: () => sendQueue.resume(), stop: () => sendQueue.stop(),
        remove: () => sendQueue.remove(body), reapprove: () => sendQueue.reapprove(body), 'try-again': () => sendQueue.tryAgain(body),
        ...(draftCheck ? {'check-drafts': async () => { const checked = await draftCheck.check(body); return {...sendQueue.status(), checked}; },
          'remove-gone-draft': () => { const done = draftCheck.removeGone(body); return {...sendQueue.status(), checked: done}; }} : {})};
      if (!handlers[action]) { sendJson(res, 404, {ok: false, error: 'Not found.'}); return true; }
      sendJson(res, 200, {ok: true, ...(await handlers[action]())});
    } catch (error) {
      sendJson(res, error.statusCode || 500, {ok: false, error: error.statusCode ? error.message : 'The send queue could not do that. Reload the Sending page; nothing was sent.'});
    }
    return true;
  };
}
