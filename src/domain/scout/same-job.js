// Job Scout: the same job advertised on two boards (for example LinkedIn and Career Alert) shows as one card. Pure.
// Two adverts are the same job when the organisation and job title match, ignoring case, punctuation and company
// suffixes, and they arrived within SAME_JOB_DAYS of each other.
export const SAME_JOB_DAYS = 14;
const DAY = 86400000;
const SUFFIX = /\b(?:ltd|limited|plc|llp|inc|uk|the|group)\b/g;
const words = value => String(value || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').replace(SUFFIX, ' ').replace(/\s+/g, ' ').trim();

export function sameJobKey(advert) {
  const company = words(advert?.company), title = words(advert?.title);
  return company && title ? company + '|' + title : '';
}

// a, b: adverts with company, title, source and receivedAt (ISO). Different boards only: one board's own repeats are
// handled by its card key.
export function isSameJob(a, b) {
  const key = sameJobKey(a);
  if (!key || key !== sameJobKey(b) || a.source === b.source) return false;
  const gap = Math.abs(Date.parse(a.receivedAt || 0) - Date.parse(b.receivedAt || 0));
  return Number.isFinite(gap) && gap <= SAME_JOB_DAYS * DAY;
}
