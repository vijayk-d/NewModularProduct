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
<style>body{font:15px/1.5 system-ui,sans-serif;background:#f5f7fb;color:#172033;margin:0}main{max-width:1100px;margin:auto;padding:24px}
.bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.bar button{font:inherit;padding:4px 12px;border-radius:6px;border:1px solid #94a3b8;background:#fff;cursor:pointer}
.line{font-weight:600;font-size:1.05rem}section{background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:12px 16px;margin:14px 0}h2{margin:0 0 6px;font-size:1.05rem}
table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #e2e8f0;padding:6px 8px;text-align:left;vertical-align:top}th{font-size:.85rem;color:#475569}
.state{border-radius:999px;padding:1px 9px;font-size:.82rem;font-weight:600;white-space:nowrap}.s-waiting{background:#e0f2fe;color:#075985}.s-sending{background:#dbeafe;color:#1e40af}
.s-sent{background:#dcfce7;color:#166534}.s-drafting{background:#dbeafe;color:#1e40af}.s-drafted{background:#ede9fe;color:#5b21b6}.s-held{background:#fef3c7;color:#92400e}.s-failed,.s-uncertain{background:#fee2e2;color:#991b1b}.muted{color:#475569;font-size:.9rem}
td button{font:inherit;font-size:.85rem;padding:1px 8px}h3{margin:10px 0 4px;font-size:.98rem}details.group{border-top:1px solid #e2e8f0;padding:6px 0}details.group>summary{cursor:pointer;font-weight:600}details.group table{margin-top:6px}.more{margin-top:6px;font:inherit;font-size:.85rem}</style></head><body><main>
<h1>Sending and drafting</h1>
<p class="muted">Emails you approved per application are sent here one at a time, in order, while you work on other applications. Gmail drafts you queued are made here too; a draft is never sent until you approve sending. Nothing is retried: a problem pauses the queue. An email changed after approval is held until you approve it again. <a href="/outreach-queue">Outreach queue</a></p>
<div class="bar"><span class="line" role="status" aria-live="polite" data-send-queue-line>Loading…</span>
<button type="button" data-send-queue-action="pause">Pause</button><button type="button" data-send-queue-action="resume">Resume</button>
<button type="button" data-send-queue-action="stop" title="Pause and take every waiting email off the send queue; the Outreach queue rows stay">Stop</button></div>
<p data-send-queue-error role="alert" class="muted"></p>
<section><h2>Needs you or still to do</h2><div data-send-queue-open></div></section>
<section data-send-queue-ready-section hidden><h2>Drafts ready to check</h2><p class="muted">Check these drafts in Gmail, then approve sending on the application.</p><div data-send-queue-ready></div></section>
<section><h2>Sent today</h2><div data-send-queue-today></div></section>
<section><h2>Earlier</h2><div data-send-queue-earlier></div><p class="muted" data-send-queue-keep>Sent emails leave this page after 30 days. They stay in the outreach history and in Gmail Sent.</p></section>
<details><summary>Recent events</summary><ul data-send-queue-events></ul></details>
</main><script type="module" src="/send-queue-page.js" nonce="__SCRIPT_NONCE__"></script></body></html>`;

async function readJson(req, limit = 64 * 1024) {
  let size = 0; const chunks = [];
  for await (const chunk of req) { size += chunk.length; if (size > limit) throw Object.assign(new Error('Request too large.'), {statusCode: 413}); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw Object.assign(new Error('Invalid JSON.'), {statusCode: 400}); }
}

export function createSendQueueHandler({sendQueue, sendJson, sendHtml}) {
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
        remove: () => sendQueue.remove(body), reapprove: () => sendQueue.reapprove(body)};
      if (!handlers[action]) { sendJson(res, 404, {ok: false, error: 'Not found.'}); return true; }
      sendJson(res, 200, {ok: true, ...handlers[action]()});
    } catch (error) {
      sendJson(res, error.statusCode || 500, {ok: false, error: error.statusCode ? error.message : 'The send queue could not do that. Reload the Sending page; nothing was sent.'});
    }
    return true;
  };
}
