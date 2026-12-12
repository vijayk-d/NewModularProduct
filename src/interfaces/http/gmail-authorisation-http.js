// POST /maintenance/gmail/reauthorise: the System check page's "Re-authorise Gmail" button.
// Only from this app's own page on this computer. Answers with a redirect to Google's sign-in page.
const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

// Plain form POSTs can arrive with Origin null outside development: accept null only with Sec-Fetch-Site: same-origin.
export function isOwnPageOnThisComputer(req) {
  const origin = req.headers.origin, host = req.headers.host, site = req.headers['sec-fetch-site'];
  const sameOrigin = origin === `http://${host}` || (origin === 'null' && site === 'same-origin');
  if (!sameOrigin || (site && site !== 'same-origin')) return false;
  return LOOPBACK.includes(req.socket?.remoteAddress);
}

const page = (title, message) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;color:#172033}</style></head>
<body><h1>${esc(title)}</h1><p role="alert">${esc(message)}</p><p><a href="/system-check">Back to System check</a></p></body></html>`;

export function createGmailAuthorisationHandler({authorisation, sendHtml}) {
  return async (req, res, url) => {
    if (url.pathname !== '/maintenance/gmail/reauthorise') return false;
    if ((req.method || 'GET') !== 'POST') { sendHtml(res, 405, page('Re-authorise Gmail', 'Use the Re-authorise Gmail button on the System check page.')); return true; }
    if (!isOwnPageOnThisComputer(req)) { sendHtml(res, 403, page('Re-authorise Gmail', 'Re-authorising Gmail needs this app open on this computer. Open the System check page here and use its button.')); return true; }
    if (!authorisation) { sendHtml(res, 503, page('Re-authorise Gmail', 'Re-authorising from the app is unavailable in this configuration. Use the Maintenance page command instead.')); return true; }
    try {
      const {url: signIn} = await authorisation.start({returnTo: `http://${req.headers.host}/system-check`});
      res.writeHead(303, {location: signIn, 'cache-control': 'no-store'});
      res.end();
    } catch (error) {
      sendHtml(res, 400, page('Re-authorise Gmail', error?.message || 'Re-authorising Gmail could not start.'));
    }
    return true;
  };
}
