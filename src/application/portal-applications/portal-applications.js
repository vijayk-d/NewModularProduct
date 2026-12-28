// Career-portal applications: read and save one application's record, and give Next steps the list. Ports passed in:
// store {get, list, put}, or null when its database could not open; getReview(id); enabled(); now(). Nothing is sent.
import {EMPTY, PORTAL_ROUTES, applyChange, siteName} from '../../domain/portal-applications/portal-application.js';

const problem = (message, statusCode) => Object.assign(new Error(message), {statusCode});
const localDay = ms => { const d = new Date(ms); return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

export function createMemoryPortalApplicationsStore() {
  const rows = new Map();
  return {get: id => rows.get(String(id)) || null, list: () => [...rows.values()], put(row) { rows.set(String(row.reviewId), row); return row; }, close() {}};
}

export function createPortalApplications({store, getReview, enabled = () => false, now = () => Date.now()}) {
  const requireReady = reviewId => {
    if (!store) throw problem('Career-portal tracking is unavailable: its local database could not open. Restart JobApp; if it persists, open the System check.', 503);
    if (!getReview(reviewId)) throw problem('Saved application not found. Reload the page.', 404);
  };
  const view = row => ({...EMPTY, ...(row || {}), site: siteName(row?.url || ''), routes: PORTAL_ROUTES, today: localDay(now())});
  return {
    enabled: () => Boolean(enabled()),
    get(reviewId) { requireReady(reviewId); return view(store.get(reviewId)); },
    save(reviewId, change) {
      if (!enabled()) throw problem('Career-portal applications is switched off. Switch it on in Settings > Features, then restart JobApp.', 403);
      requireReady(reviewId);
      const next = applyChange(store.get(reviewId), change, {today: localDay(now())});
      return view(store.put({...next, reviewId: String(reviewId), updatedAt: new Date(now()).toISOString()}));
    },
    // reviewId -> record, for Next steps. Empty when the feature is off or its store is unavailable.
    byReview() { return enabled() && store ? new Map(store.list().map(r => [r.reviewId, r])) : new Map(); }
  };
}
