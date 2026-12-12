// POST /api/outreach-targeting/data   {reviewId, emails}  → whether targeting is on, its settings, the advert title and
//                                                           the send history of those addresses (read only).
// GET  /api/outreach-targeting/settings                    → the ticking limits and your areas.
// POST /api/outreach-targeting/settings                    → save them (from this app's own page only).
import {readFile} from 'node:fs/promises';
import {AREAS} from '../../domain/outreach-targeting/targeting-rules.js';

// The browser module and the pure rules it imports (served read-only).
const ASSETS = new Map([
  ['/outreach-targeting-client.js', './outreach-targeting-client.js'],
  ['/domain/outreach-targeting/targeting-rules.js', '../../domain/outreach-targeting/targeting-rules.js']
]);

const sameOrigin = req => {
  const origin = req.headers.origin, site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return false;
  return origin === `http://${req.headers.host}` || (origin === 'null' && site === 'same-origin') || (!origin && site === 'same-origin');
};

async function readJson(req, limit = 64 * 1024) {
  let size = 0; const chunks = [];
  for await (const chunk of req) { size += chunk.length; if (size > limit) throw Object.assign(new Error('Request too large.'), {statusCode: 413}); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw Object.assign(new Error('Invalid JSON.'), {statusCode: 400}); }
}

export function createOutreachTargetingHandler({targeting, sendJson}) {
  return async (req, res, url) => {
    const asset = ASSETS.get(url.pathname);
    if (asset && (req.method || 'GET') === 'GET') {
      res.writeHead(200, {'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff'});
      res.end(await readFile(new URL(asset, import.meta.url), 'utf8'));
      return true;
    }
    if (!url.pathname.startsWith('/api/outreach-targeting/')) return false;
    if (!targeting) { sendJson(res, 503, {ok: false, error: 'Outreach targeting is unavailable in this configuration.'}); return true; }
    try {
      if (url.pathname === '/api/outreach-targeting/data' && req.method === 'POST') {
        if (!sameOrigin(req)) { sendJson(res, 403, {ok: false, error: 'Use this app’s own page.'}); return true; }
        const body = await readJson(req);
        const reviewId = String(body?.reviewId || '');
        if (!reviewId) { sendJson(res, 400, {ok: false, error: 'reviewId is required.'}); return true; }
        sendJson(res, 200, {ok: true, ...targeting.forReview(reviewId, Array.isArray(body.emails) ? body.emails : [])});
        return true;
      }
      if (url.pathname === '/api/outreach-targeting/settings' && req.method === 'GET') {
        sendJson(res, 200, {ok: true, settings: targeting.settings(), areas: Object.keys(AREAS)});
        return true;
      }
      if (url.pathname === '/api/outreach-targeting/settings' && req.method === 'POST') {
        if (!sameOrigin(req)) { sendJson(res, 403, {ok: false, error: 'Change the ticking rules from this app’s own page.'}); return true; }
        sendJson(res, 200, {ok: true, settings: targeting.saveSettings(await readJson(req))});
        return true;
      }
      sendJson(res, 404, {ok: false, error: 'Not found.'});
    } catch (error) {
      sendJson(res, error.statusCode || 500, {ok: false, error: error.statusCode ? error.message : 'Outreach targeting failed. Reload the page and try again.'});
    }
    return true;
  };
}
