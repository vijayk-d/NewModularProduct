// Career-portal applications: read and save one application's record, and give Next steps the list. Ports passed in:
// store {get, list, put}, or null when its database could not open; getReview(id); enabled(); now(). Nothing is sent.
import {advertRoute, mergeAdvertRoute} from '../../domain/portal-applications/advert-route.js';
import {EMPTY, PORTAL_ROUTES, applyChange, confirmByEmail, siteName} from '../../domain/portal-applications/portal-application.js';

const problem = (message, statusCode) => Object.assign(new Error(message), {statusCode});
const localDay = ms => { const d = new Date(ms); return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

export function createMemoryPortalApplicationsStore() {
  const rows = new Map();
  return {get: id => rows.get(String(id)) || null, list: () => [...rows.values()], put(row) { rows.set(String(row.reviewId), row); return row; }, close() {}};
}

export function createMemoryAdvertRoutesStore() {
  const rows = new Map();
  return {get: id => rows.get(String(id)) || null, list: () => [...rows.values()], put(row) { rows.set(String(row.jobId), row); return row; }, close() {}};
}

// advertRoutes {get, list, put}: what the LinkedIn reader found, per job; null when its database could not open.
// jobIdOf(review): the LinkedIn job an application came from, or ''. applications(): [{reviewId, jobId}] for Next steps.
export function createPortalApplications({store, getReview, enabled = () => false, now = () => Date.now(), advertRoutes = null, jobIdOf = () => '', applications = () => []}) {
  const requireReady = reviewId => {
    if (!store) throw problem('Career-portal tracking is unavailable: its local database could not open. Restart JobApp; if it persists, open the System check.', 503);
    if (!getReview(reviewId)) throw problem('Saved application not found. Reload the page.', 404);
  };
  // Used only until you save something for the application yourself: your own choice always wins.
  const fromAdvert = found => found ? {...EMPTY, route: found.route, url: found.url} : null;
  const detectedFor = reviewId => { const jobId = jobIdOf(getReview(reviewId)); return jobId && advertRoutes ? fromAdvert(advertRoutes.get(jobId)) : null; };
  const view = (row, detected = null) => { const r = row || detected; return {...EMPTY, ...(r || {}), detected: !row && Boolean(detected), site: siteName(r?.url || ''), routes: PORTAL_ROUTES, today: localDay(now())}; };
  return {
    enabled: () => Boolean(enabled()),
    get(reviewId) { requireReady(reviewId); const row = store.get(reviewId); return view(row, row ? null : detectedFor(reviewId)); },
    save(reviewId, change) {
      if (!enabled()) throw problem('Career-portal applications is switched off. Switch it on in Settings > Features, then restart JobApp.', 403);
      requireReady(reviewId);
      const next = applyChange(store.get(reviewId) || detectedFor(reviewId), change, {today: localDay(now())});
      return view(store.put({...next, reviewId: String(reviewId), updatedAt: new Date(now()).toISOString()}));
    },
    confirmByEmail(reviewId, evidence) {
      requireReady(reviewId);
      const next = confirmByEmail(store.get(reviewId) || detectedFor(reviewId), evidence, {today: localDay(now())});
      return view(store.put({...next, reviewId: String(reviewId), updatedAt: new Date(now()).toISOString()}));
    },
    // reviewId -> record, for Next steps. Empty when the feature is off or its store is unavailable.
    byReview() {
      if (!enabled() || !store) return new Map();
      const rows = new Map(), found = new Map((advertRoutes?.list() || []).map(r => [r.jobId, r]));
      if (found.size) for (const a of applications()) if (found.has(a.jobId)) rows.set(String(a.reviewId), fromAdvert(found.get(a.jobId)));
      for (const r of store.list()) rows.set(r.reviewId, r);
      return rows;
    },
    // Checks what the reader sent before the advert is stored; null when there is nothing to keep.
    readAdvertRoute: advertRoute,
    recordAdvertRoute(jobId, found) {
      if (!enabled() || !advertRoutes || !found) return null;
      const before = advertRoutes.get(jobId), next = mergeAdvertRoute(before, found);
      if (!next || (before && before.route === next.route && before.url === next.url)) return before;
      return advertRoutes.put({jobId: String(jobId), foundAt: new Date(now()).toISOString(), route: next.route, url: next.url});
    }
  };
}
