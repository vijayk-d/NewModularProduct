import { randomUUID } from 'node:crypto';

// Post/Redirect/Get for an application's actions. A browser form submit for any application action (Polish, Apply, research, CV choice, contacts, role title) is answered with a redirect to
// the application's own address, /applications/<id>, so the address bar always names the application and refreshing
// never resubmits the form. The page the action produced (with its one-off warnings and focus) is held here in memory
// and served once on that redirect; after that the address shows the saved application from the database.
// Scripts and tests that post with fetch get the page directly, exactly as before.

export const AFTER_ACTION_ROUTES = new Set([
  '/cover-letter-refinement', '/cover-letter-refinement/apply', '/cover-letter-refinement/reassess-length',
  '/organisation-research', '/review-cv-selection', '/review-role-title', '/recruiter-contacts/link'
]);
const REVIEW_ID = /^[A-Za-z0-9_-]{1,100}$/;

export function isBrowserNavigation(request) {
  const h = request?.headers || {};
  return h['sec-fetch-mode'] === 'navigate' && (h['sec-fetch-dest'] || 'document') === 'document';
}

export function applicationAddress(reviewId, token = '') {
  return '/applications/' + encodeURIComponent(reviewId) + (token ? '?view=' + encodeURIComponent(token) : '');
}

// Tells the page's scripts which action has just finished, as the action's own address did before the redirect.
export function markAfterAction(html, route) {
  if (!AFTER_ACTION_ROUTES.has(route)) return html;
  return String(html).replace(/<html\b/i, `<html data-after-action="${route}"`);
}

export function createAfterActionPages({ maxPages = 20, ttlMs = 10 * 60 * 1000, now = () => Date.now(), newToken = () => randomUUID() } = {}) {
  const pages = new Map();
  const prune = () => {
    const t = now();
    for (const [k, v] of pages) if (v.expiresAt <= t) pages.delete(k);
    while (pages.size > maxPages) pages.delete(pages.keys().next().value);
  };
  return {
    keep(reviewId, route, html) {
      if (!REVIEW_ID.test(String(reviewId || '')) || !AFTER_ACTION_ROUTES.has(route)) return '';
      const token = newToken();
      pages.set(token, { reviewId: String(reviewId), route, html: String(html), expiresAt: now() + ttlMs });
      prune();
      return token;
    },
    // Served once: a refresh shows the saved application instead.
    take(reviewId, token) {
      prune();
      const page = pages.get(String(token || ''));
      if (!page || page.reviewId !== String(reviewId)) return null;
      pages.delete(String(token));
      return { route: page.route, html: page.html };
    },
    get size() { prune(); return pages.size; }
  };
}

