// LinkedIn's global people search matches the organisation name anywhere on a profile, so it also returns people who
// only mention the organisation (a past job, a client, a group). Contacts from that search are kept only when their
// visible role names the organisation. The company People tab lists the company's own people and is not filtered.

const SUFFIXES = new Set(['the', 'ltd', 'limited', 'plc', 'llp', 'llc', 'inc', 'co', 'company', 'group', 'uk', 'holdings']);
const words = value => String(value ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);

// The organisation a global people search was for: the first comma-separated keyword, as the app builds the search.
// Empty when the address is not a global people search, or LinkedIn's current-company filter already scopes it.
export function peopleSearchOrganisation(sourceUrl) {
  let url;
  try { url = new URL(String(sourceUrl || '')); } catch { return ''; }
  if (!/(^|\.)linkedin\.com$/i.test(url.hostname) || !/^\/search\/results\/people(?:\/|$)/.test(url.pathname)) return '';
  if (url.searchParams.get('currentCompany')) return '';
  return String(url.searchParams.get('keywords') || '').split(',')[0].trim();
}

// True when the role text names the organisation, ignoring case, punctuation and suffixes such as Ltd, plc or Group.
export function roleNamesOrganisation(role, organisation) {
  const all = words(organisation), core = all.filter(w => !SUFFIXES.has(w));
  const name = core.length ? core : all;
  if (!name.length) return true;
  const text = words(role);
  for (let i = 0; i + name.length <= text.length; i++) if (name.every((w, k) => text[i + k] === w)) return true;
  return false;
}
