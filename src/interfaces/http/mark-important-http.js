// Mark as important (docs/mark-as-important-design.md): the toolbar checkbox's state and save route, and its browser
// module. Local same-origin only. It saves one field of the application (formData.markAsImportant); nothing is sent.
import {readFile} from 'node:fs/promises';
import {importanceState} from '../../domain/outreach/mark-important.js';

const ROUTE = /^\/api\/reviews\/([A-Za-z0-9_-]{1,100})\/mark-important$/;

async function jsonBody(req) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw Object.assign(new Error('JSON required.'), {statusCode: 415});
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > 4096) throw Object.assign(new Error('Request too large.'), {statusCode: 413}); chunks.push(Buffer.from(chunk)); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw Object.assign(new Error('Valid JSON required.'), {statusCode: 400}); }
}

const view = (enabled, review) => ({ok: true, enabled, ...importanceState(review?.formData || {})});

// store: the saved applications (get/set); enabled(): the mark-as-important toggle.
export function createMarkImportantHandler({store, enabled = () => false, sendJson, sendText}) {
  return async (req, res, url) => {
    const method = req.method || 'GET';
    if (method === 'GET' && url.pathname === '/mark-important-controls.js') {
      sendText(res, 200, await readFile(new URL('./mark-important-controls.js', import.meta.url), 'utf8'), {'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store'});
      return true;
    }
    const m = ROUTE.exec(url.pathname);
    if (!m) return false;
    try {
      if (method === 'GET') {
        const review = store.get(m[1]);
        if (!review) { sendJson(res, 404, {ok: false, error: 'Saved application not found.'}); return true; }
        sendJson(res, 200, view(Boolean(enabled()), review)); return true;
      }
      if (method !== 'POST') { sendJson(res, 405, {ok: false, error: 'Use GET or POST.'}); return true; }
      const origin = req.headers.origin;
      if ((origin && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`) || req.headers['sec-fetch-site'] === 'cross-site') {
        sendJson(res, 403, {ok: false, error: 'Use the application page of this app, on this computer.'}); return true;
      }
      if (!enabled()) { sendJson(res, 403, {ok: false, error: 'Mark as important is switched off. Switch it on in Settings > Features, then restart JobApp.'}); return true; }
      const body = await jsonBody(req);
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => k !== 'important') || !(typeof body.important === 'boolean' || body.important === null)) {
        sendJson(res, 400, {ok: false, error: 'Send {"important": true}, {"important": false} or {"important": null} for the default.'}); return true;
      }
      const review = store.get(m[1]);
      if (!review) { sendJson(res, 404, {ok: false, error: 'Saved application not found. Reload the page.'}); return true; }
      const formData = {...(review.formData || {})};
      if (body.important === null) delete formData.markAsImportant; else formData.markAsImportant = body.important;
      store.set(m[1], {...review, formData});
      sendJson(res, 200, view(true, store.get(m[1])));
    } catch (error) {
      sendJson(res, error.statusCode || 500, {ok: false, error: error.statusCode ? error.message : 'The choice could not be saved. Reload the page and try again.'});
    }
    return true;
  };
}
