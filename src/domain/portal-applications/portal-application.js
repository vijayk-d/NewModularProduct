// Career-portal applications (docs/portal-applications-design.md): whether an application must also be made on a career
// portal, and whether you have made it. Pure rules: the date is passed in; nothing is fetched, inferred or sent.
export const PORTAL_ROUTES = Object.freeze([
  {id: 'unknown', label: 'Not known'},
  {id: 'portal', label: 'Career portal'},
  {id: 'none', label: 'Not a career portal (for example Easy Apply)'}
]);
export const MAX_URL = 2048, MAX_REFERENCE = 100;
export const EMPTY = Object.freeze({route: 'unknown', url: '', applied: false, appliedOn: '', reference: '', confirmedBy: ''});
const FIELDS = ['route', 'url', 'applied', 'appliedOn', 'reference'];

const fail = message => { throw Object.assign(new Error(message), {statusCode: 400, code: 'PORTAL_APPLICATION_INVALID'}); };

// The portal's address: https, no sign-in details in it, and not LinkedIn itself. Empty clears it.
export function portalUrl(value) {
  if (typeof value !== 'string') fail('Paste the career portal address as text.');
  const text = value.trim();
  if (!text) return '';
  if (text.length > MAX_URL) fail(`The career portal address is too long (over ${MAX_URL} characters). Paste a shorter link to the same advert.`);
  let url; try { url = new URL(text); } catch { fail('Paste the full career portal address, starting with https://.'); }
  if (url.protocol !== 'https:') fail('The career portal address must start with https://.');
  if (url.username || url.password) fail('Remove the user name and password from the career portal address.');
  if (/(^|\.)linkedin\.com$/i.test(url.hostname)) fail('This is a LinkedIn address. Click Apply on the advert, then paste the address of the career portal it opens.');
  return url.href;
}
export const siteName = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

function appliedDate(value, today) {
  const date = String(value || '');
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + 'T00:00:00Z') : null;
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) fail('Enter the date you applied as a real calendar date.');
  if (date > today) fail('The date you applied cannot be in the future.');
  if (date < '2020-01-01') fail('The date you applied is too far in the past.');
  return date;
}

// One change you made, checked and merged into what is saved. today: this PC's date, YYYY-MM-DD.
export function applyChange(current, change, {today}) {
  if (!change || typeof change !== 'object' || Array.isArray(change) || !Object.keys(change).length || Object.keys(change).some(k => !FIELDS.includes(k))) fail('Unsupported change. Reload the page and try again.');
  const next = {...EMPTY, ...(current || {})};
  if ('route' in change) {
    if (!PORTAL_ROUTES.some(r => r.id === change.route)) fail('Choose one of: ' + PORTAL_ROUTES.map(r => r.label).join(', ') + '.');
    next.route = change.route;
  }
  if ('url' in change) {
    next.url = portalUrl(change.url);
    if (next.url && !('route' in change)) next.route = 'portal'; // a portal link means it is a portal application
  }
  if ('reference' in change) {
    if (typeof change.reference !== 'string') fail('Enter the reference as text.');
    const text = change.reference.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim();
    if (text.length > MAX_REFERENCE) fail(`Keep the reference to ${MAX_REFERENCE} characters.`);
    next.reference = text;
  }
  if ('applied' in change) {
    if (typeof change.applied !== 'boolean') fail('Tick or untick Applied online.');
    if (change.applied && next.route !== 'portal') fail('Set the route to Career portal first, then tick Applied online.');
    next.applied = change.applied;
    next.appliedOn = change.applied ? appliedDate(change.appliedOn || next.appliedOn || today, today) : '';
    next.confirmedBy = change.applied ? 'you' : '';
    delete next.confirmation; // your own tick or untick replaces an email's
  } else if ('appliedOn' in change) {
    if (!next.applied) fail('Tick Applied online first, then set the date.');
    next.appliedOn = appliedDate(change.appliedOn, today);
  }
  return next;
}

// Your click on a portal's confirmation email: only its ID, sender domain and date are kept, never its text.
export function confirmByEmail(current, {messageId, senderDomain, receivedOn}, {today}) {
  if (!messageId || !/^[a-z0-9.-]+$/i.test(senderDomain || '')) fail('That confirmation email could not be recorded. Check Gmail again.');
  const next = {...EMPTY, ...(current || {}), route: 'portal'};
  if (next.applied) fail('Applied online is already ticked for this application.');
  return {...next, applied: true, appliedOn: appliedDate(receivedOn, today), confirmedBy: 'email', confirmation: {messageId: String(messageId), senderDomain, receivedOn}};
}

// Email comes first: the online application is due once an email has gone out, until you tick it or the outcome moves on.
export function applyOnlineDue({portal = null, emailed = false, outcome = null} = {}) {
  if (!portal || portal.route !== 'portal' || portal.applied || !emailed) return false;
  return !outcome?.outcome || ['no_reply', 'recruiter_replied'].includes(outcome.outcome);
}
