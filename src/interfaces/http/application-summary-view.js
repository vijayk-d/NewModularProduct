// Application page heading: names the application (role and organisation) so each saved application is recognisable
// at the top of the page and in the browser tab. Pure string functions; the caller passes plain values.
const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);

const PAGE_LABEL = 'Application review';
const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const known = value => { const text = clean(value); return text && !/^not specified$/i.test(text) ? text : ''; };

export function applicationName({role = '', organisation = ''} = {}) {
  return [known(role), known(organisation)].filter(Boolean).join(' · ');
}

export function applicationPageTitle(values = {}) {
  const name = applicationName(values);
  return name ? `${name} — ${PAGE_LABEL}` : PAGE_LABEL;
}

export function renderApplicationHeading(values = {}) {
  const name = applicationName(values);
  if (!name) return `<h1>${PAGE_LABEL}</h1>`;
  return `<p class="application-heading__label">${PAGE_LABEL}</p><h1 class="application-heading">${escapeHtml(name)}</h1>`;
}
