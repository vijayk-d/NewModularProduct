// How a LinkedIn advert is applied to, as read by the advert reader from its Apply button (docs/portal-applications-design.md,
// Part 2). Pure rules. The reader never clicks the button; anything it does not recognise is Not known, never a guess.
import {PORTAL_ROUTES, portalUrl} from './portal-application.js';

const refuse = message => { throw Object.assign(new Error(message), {statusCode: 400, code: 'JOB_IMPORT_REJECTED'}); };

// The optional applyRoute of an import: {route, url}, or null when an older reader sent none.
// An unusable address is left out rather than refusing the advert: you can paste it on the application page.
export function advertRoute(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k => !['route', 'url'].includes(k)) || !PORTAL_ROUTES.some(r => r.id === value.route)) refuse('Unsupported apply route. Install the latest LinkedIn advert reader, then extract the job again.');
  let url = '';
  if (value.route === 'portal' && value.url) { try { url = portalUrl(value.url); } catch { url = ''; } }
  return {route: value.route, url};
}

// A later reading replaces the earlier one, but "not known" or a missing address never wipes out what was found before.
export function mergeAdvertRoute(before, found) {
  if (!found || found.route === 'unknown') return before || null;
  return {route: found.route, url: found.route === 'portal' ? found.url || (before?.route === 'portal' ? before.url : '') || '' : ''};
}
