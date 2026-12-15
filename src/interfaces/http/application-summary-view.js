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

// One-line summaries for the shorter application page (toggle application-page-compact). Plain text: the page
// script sets them with textContent. Missing values are left out rather than guessed.
const join = parts => parts.map(known).filter(Boolean).join(' · ');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function polishingSettingsSummary({relationship = '', length = '', model = '', tone = '', scenarios = 0, references = 0, webSearch = false} = {}) {
  const extra = [];
  if (scenarios > 0) extra.push(plural(scenarios, 'scenario', 'scenarios'));
  if (references > 0) extra.push(plural(references, 'reference example', 'reference examples'));
  if (webSearch) extra.push('web search on');
  return join([relationship, length, model.split(' — ')[0], tone && `${clean(tone)} tone`, ...extra]) || 'Default settings';
}

export function finishedSectionSummary(key, values = {}) {
  if (key === 'vacancy') return join([values.role, values.organisation, values.location]);
  if (key === 'email') return known(values.domain) ? `Email domain: ${clean(values.domain)}` : '';
  if (key === 'cv') return known(values.cv) ? `CV: ${clean(values.cv)}` : '';
  if (key === 'tailored') return known(values.version) ? `Tailored CV: ${clean(values.version)}` : '';
  if (key === 'contacts') {
    const linked = Math.max(0, Number(values.linked) || 0), available = Math.max(0, Number(values.available) || 0);
    if (!linked) return '';
    return [plural(linked, 'linked contact', 'linked contacts'), available ? `${available} imported, not linked` : ''].filter(Boolean).join(' · ');
  }
  if (key === 'organisation') return known(values.heading);
  if (key === 'history') return known(values.status) ? `Sent history: ${clean(values.status)}` : '';
  if (key === 'achievements') { const n = Math.max(0, Number(values.count) || 0); return n ? `${plural(n, 'achievement', 'achievements')} selected` : ''; }
  if (key === 'import') return known(values.job) ? `Imported advert: ${clean(values.job)}` : 'Imported advert';
  return '';
}
