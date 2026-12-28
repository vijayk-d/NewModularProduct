// Career-portal applications (docs/portal-applications-design.md): one application's record and its page script.
// Local, same-origin JSON only. The portal link is stored and shown; it is never fetched.
import {readFile} from 'node:fs/promises';

const ROUTE = /^\/api\/reviews\/([A-Za-z0-9_-]{1,100})\/portal-application$/;
const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const refuse = (message, statusCode) => { throw Object.assign(new Error(message), {statusCode}); };

async function jsonBody(req) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) refuse('JSON required.', 415);
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > 8192) refuse('Request too large.', 413); chunks.push(Buffer.from(chunk)); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { return refuse('Valid JSON required.', 400); }
}

export function createPortalApplicationsHandler({portals, sendJson, sendText}) {
  return async (req, res, url) => {
    const method = req.method || 'GET';
    if (method === 'GET' && url.pathname === '/portal-applications-client.js') {
      sendText(res, 200, await readFile(new URL('./portal-applications-client.js', import.meta.url), 'utf8'), {'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store'});
      return true;
    }
    const m = ROUTE.exec(url.pathname);
    if (!m) return false;
    try {
      if (method === 'GET') { sendJson(res, 200, portals.enabled() ? {ok: true, enabled: true, ...portals.get(m[1])} : {ok: true, enabled: false}); return true; }
      if (method !== 'POST') refuse('Use GET or POST.', 405);
      const origin = req.headers.origin;
      if ((origin && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`) || req.headers['sec-fetch-site'] === 'cross-site') refuse('Use the application page of this app, on this computer.', 403);
      if (req.socket?.remoteAddress && !LOOPBACK.includes(req.socket.remoteAddress)) refuse('Loopback connection required.', 403);
      sendJson(res, 200, {ok: true, enabled: true, ...portals.save(m[1], await jsonBody(req))});
    } catch (error) {
      sendJson(res, error.statusCode || 500, {ok: false, error: error.statusCode ? error.message : 'The career-portal details could not be saved. Reload the page and try again.'});
    }
    return true;
  };
}
