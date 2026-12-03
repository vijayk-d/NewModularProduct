// Read-only: possible repeats of this application among your saved ones. Nothing is changed or sent.
import {readFile} from 'node:fs/promises';
import {findRepeatApplications} from '../../domain/workflow/repeat-application.js';

const ROUTE = /^\/api\/reviews\/([A-Za-z0-9_-]{1,100})\/repeats$/;
const facts = (id, r) => ({id, organisationName: r?.formData?.organisationName || '', jobTitle: r?.formData?.jobTitle || '', jobDescriptionText: r?.formData?.jobDescriptionText || '',
  jobAdvertLink: r?.formData?.jobAdvertLink || '', jobLocation: r?.formData?.jobLocation || '', savedAt: savedOn(r?.createdAt ?? r?.updatedAt)});
const savedOn = v => { const d = new Date(typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v); return v != null && Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : null; };

// Every saved application, read page by page (durable store) or directly (a plain Map in tests).
export function savedApplications(store) {
  const out = [];
  if (typeof store?.summaries === 'function') {
    for (let page = 1; page <= 200; page++) {
      const s = store.summaries({page, size: 100});
      for (const item of s.items || []) { try { const r = store.get(item.id); if (r) out.push(facts(item.id, r)); } catch {} }
      if (page >= (s.pages || 1)) break;
    }
  } else if (typeof store?.entries === 'function') for (const [id, r] of store.entries()) out.push(facts(id, r));
  return out;
}

export function createRepeatApplicationHandler({store, sendJson, sendText, outcomeFor = null}) {
  return async (req, res, url) => {
    const method = req.method || 'GET';
    if (method === 'GET' && url.pathname === '/repeat-application-controls.js') {
      sendText(res, 200, await readFile(new URL('./repeat-application-controls.js', import.meta.url), 'utf8'), {'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store'});
      return true;
    }
    const match = ROUTE.exec(url.pathname);
    if (!match || method !== 'GET') return false;
    try {
      const review = store.get(match[1]);
      if (!review) { sendJson(res, 404, {ok: false, error: 'Saved application not found.'}); return true; }
      const repeats = findRepeatApplications(facts(match[1], review), savedApplications(store)).map(m => {
        let outcome = null; try { outcome = outcomeFor ? outcomeFor(m.id) : null; } catch {}
        return {...m, outcome: outcome?.label || null};
      });
      sendJson(res, 200, {ok: true, repeats});
    } catch { sendJson(res, 500, {ok: false, error: 'Repeat check failed; nothing was changed.'}); }
    return true;
  };
}
