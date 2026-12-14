// Page kit helpers (docs/ui-layout-design.md): small, pure HTML builders for the shared page header, status message,
// card and table. Every text value is escaped; values passed as `html` are trusted markup the caller has built.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const STATUS = Object.freeze({
  info: { icon: 'ℹ', label: 'Information' },
  success: { icon: '✓', label: 'Done' },
  warning: { icon: '!', label: 'Warning' },
  error: { icon: '✕', label: 'Problem' },
});

// title, an optional one-line lead, and actions (trusted HTML, usually buttons or links).
export function renderPageHeader({ title, lead = '', actionsHtml = '' } = {}) {
  return `<header class="nmp-page-header"><div class="nmp-page-header__text"><h1>${esc(title)}</h1>${lead ? `<p class="nmp-page-header__lead">${esc(lead)}</p>` : ''}</div>`
    + `${actionsHtml ? `<div class="nmp-page-header__actions">${actionsHtml}</div>` : ''}</header>`;
}

// level: info, success, warning or error. Errors that block are announced at once (role="alert"); the rest politely.
export function renderStatus({ level = 'info', text = '', id = '' } = {}) {
  const kind = Object.hasOwn(STATUS, level) ? level : 'info';
  const role = kind === 'error' ? 'alert' : 'status';
  return `<div class="nmp-status nmp-status--${kind}" role="${role}"${id ? ` id="${esc(id)}"` : ''}>`
    + `<span class="nmp-status__icon" aria-hidden="true">${STATUS[kind].icon}</span><span><span class="nmp-visually-hidden">${STATUS[kind].label}: </span>${esc(text)}</span></div>`;
}

// A card with a heading. folded: a <details> card that starts closed (open: true starts it open).
export function renderCard({ title = '', bodyHtml = '', fold = false, open = false, id = '' } = {}) {
  const idAttr = id ? ` id="${esc(id)}"` : '';
  if (fold) return `<details class="nmp-card nmp-card--fold"${idAttr}${open ? ' open' : ''}><summary>${esc(title)}</summary>${bodyHtml}</details>`;
  return `<section class="nmp-card"${idAttr}>${title ? `<h2>${esc(title)}</h2>` : ''}${bodyHtml}</section>`;
}

// columns: [{key, label, numeric}]; rows: objects with those keys (plain text). stack: rows become cards on a phone.
export function renderTable({ caption = '', columns = [], rows = [], stack = false, empty = 'Nothing to show yet.' } = {}) {
  if (!rows.length) return `<p class="nmp-muted">${esc(empty)}</p>`;
  const cls = (c) => (c.numeric ? ' class="nmp-num"' : '');
  const head = columns.map((c) => `<th scope="col"${cls(c)}>${esc(c.label)}</th>`).join('');
  const body = rows.map((r) => `<tr>${columns.map((c) => `<td${cls(c)} data-label="${esc(c.label)}">${esc(r[c.key])}</td>`).join('')}</tr>`).join('');
  return `<div class="nmp-table-wrap"><table class="nmp-table${stack ? ' nmp-table--stack' : ''}">${caption ? `<caption>${esc(caption)}</caption>` : ''}<thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}
