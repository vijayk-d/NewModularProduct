// Organisation contacts panel: collapsed while it has no contacts, open while it has some.
// Presentation only; no API calls or record writes.

// Pure rule. The panel only moves when the count crosses zero, and it never closes
// itself after the user opened it.
export function organisationContactsShouldOpen({ previousCount = 0, count = 0, open = false, userChoice = '' } = {}) {
  const had = previousCount > 0, has = count > 0;
  if (had === has) return Boolean(open);
  if (has) return true;
  return userChoice === 'open';
}

export function organisationContactsHeading(count) {
  return `(${Math.max(0, Number(count) || 0)})`;
}

// Counts people, not rows: one contact can have a row for each email candidate.
export function countOrganisationContacts(rows = []) {
  const seen = new Set();
  [...rows].forEach((row, index) => seen.add(row?.dataset?.contactId || row?.dataset?.clientKey || 'row:' + index));
  return seen.size;
}

function rowCount(details) {
  const body = details.querySelector('.organisation-contact-summary-body');
  return body ? countOrganisationContacts(body.rows) : 0;
}

export function syncOrganisationContacts(details) {
  if (!details) return;
  const count = rowCount(details);
  const previousCount = Number(details.dataset.contactCount || 0);
  const label = details.querySelector('.organisation-contact-count');
  if (label) label.textContent = organisationContactsHeading(count);
  const open = organisationContactsShouldOpen({ previousCount, count, open: details.open, userChoice: details.dataset.userChoice || '' });
  if (open !== details.open) details.open = open;
  details.dataset.contactCount = String(count);
}

export function attachOrganisationContactsCollapse(doc = globalThis.document) {
  const details = doc?.querySelector?.('details.organisation-contact-details');
  if (!details || details.dataset.collapseAttached) return details || null;
  details.dataset.collapseAttached = 'true';
  details.dataset.contactCount = String(rowCount(details));
  // A click (or Enter/Space) on the summary is the user's own choice; programmatic changes are not.
  details.querySelector(':scope > summary')?.addEventListener('click', () => {
    details.dataset.userChoice = details.open ? 'closed' : 'open';
  });
  const body = details.querySelector('.organisation-contact-summary-body');
  const Observer = doc.defaultView?.MutationObserver;
  if (body && Observer) new Observer(() => syncOrganisationContacts(details)).observe(body, { childList: true });
  syncOrganisationContacts(details);
  return details;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => attachOrganisationContactsCollapse(), { once: true });
  else attachOrganisationContactsCollapse();
}
