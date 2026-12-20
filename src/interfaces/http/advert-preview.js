// The preview of a stored advert (home page and saved application page), and an "Open advert" link beside the
// Job advert URL field. Browser module; no network. Links open in a new tab and only https links are shown.

export const ADVERT_PREVIEW_CSS = `.advert-preview{border:1px solid #e2e8f0;border-radius:.5rem;padding:.75rem 1rem;margin:.75rem 0;background:#fff}
.advert-preview .ap-title{margin:0 0 .5rem;font-size:1.1rem}
.advert-preview dl{display:grid;grid-template-columns:max-content 1fr;gap:.3rem 1rem;margin:0 0 .6rem}
.advert-preview dt{font-weight:600;color:#334155}
.advert-preview dd{margin:0;overflow-wrap:anywhere}
.advert-preview .ap-hint{display:block;font-size:.85em;color:#64748b;font-weight:400}
.advert-preview .ap-links{display:flex;flex-wrap:wrap;gap:.4rem 1.2rem;margin:.4rem 0}
.advert-preview .ap-note{margin:.5rem 0;padding:.4rem .7rem;border-left:3px solid #a16207;background:#fefce8;color:#713f12}
.advert-preview details{margin:.5rem 0}
.advert-preview details>summary{cursor:pointer;font-weight:600}
.advert-preview .ap-use{margin-top:.4rem}
@media (max-width:640px){.advert-preview dl{grid-template-columns:1fr}.advert-preview dd{margin-bottom:.4rem}}
.stored-advert-actions{display:flex;flex-wrap:wrap;gap:.75rem 1.5rem;margin:.6rem 0}
.stored-advert-actions .sa-group{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center}
.stored-advert-actions .sa-group-label{flex-basis:100%;font-size:.85em;font-weight:600;color:#475569}
.advert-url-open{white-space:nowrap;align-self:center}
.advert-url-open[hidden]{display:none!important}`;

export function addAdvertPreviewStyle(doc) {
  if (doc.getElementById?.('advert-preview-style')) return;
  const css = doc.createElement('style');
  css.id = 'advert-preview-style';
  css.textContent = ADVERT_PREVIEW_CSS;
  doc.head?.appendChild(css);
}

// Only an https link is ever made clickable.
export function safeHttpsUrl(value) {
  try { const u = new URL(String(value || '').trim()); return u.protocol === 'https:' && !u.username && !u.password ? u.href : ''; } catch { return ''; }
}

function make(doc, tag, text, className) {
  const e = doc.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (className) e.className = className;
  return e;
}

function link(doc, url, label) {
  const a = make(doc, 'a', label);
  a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
  return a;
}

// The rows shown for an advert, in order: [label, value, hint?]. A value may be {url, text} for a link.
export function advertRows(r) {
  const advert = safeHttpsUrl(r.jobAdvertLink);
  const email = r.channel === 'recruiter-email';
  return [
    ...(advert ? [['Job advert', {url: advert, text: advert}]] : []),
    ['Advertised by', r.advertiser?.name || 'Not found', 'Not confirmed as the employer'],
    ['Location', r.location?.text || 'Not found'],
    ['Workplace', r.location?.workplaceType || 'Not found'],
    ['Working pattern', r.location?.workingPatternText || 'Not specified'],
    ['Description quality', r.extraction?.descriptionStatus === 'possibly-truncated' ? 'Possibly incomplete — expand/review' : 'Completeness not independently verified'],
    ...(r.pay?.text ? [['Rate or salary (from the email)', r.pay.text]] : []),
    ...(email && r.jobReference ? [['Agency reference', r.jobReference]] : []),
    ...(email ? [['Outreach email to the recruiter', r.gmailThread ? 'A reply in their Gmail thread ("' + (/^re:/i.test(r.gmailThread.subject || '') ? r.gmailThread.subject : 'Re: ' + (r.gmailThread.subject || '')) + '")' : 'A new email (not picked from Gmail)']] : [])
  ];
}

export function renderAdvertPreview(doc, r) {
  addAdvertPreviewStyle(doc);
  const box = make(doc, 'div', undefined, 'advert-preview');
  box.appendChild(make(doc, 'h3', r.jobTitle || 'Untitled advert', 'ap-title'));
  const dl = make(doc, 'dl');
  for (const [label, value, hint] of advertRows(r)) {
    const dt = make(doc, 'dt', label);
    if (hint) dt.appendChild(make(doc, 'span', hint, 'ap-hint'));
    const dd = make(doc, 'dd');
    if (value && typeof value === 'object') dd.appendChild(link(doc, value.url, value.text)); else dd.textContent = value;
    dl.append(dt, dd);
  }
  box.appendChild(dl);
  const links = make(doc, 'div', undefined, 'ap-links');
  const company = safeHttpsUrl(r.advertiser?.linkedinUrl), people = safeHttpsUrl(r.stakeholderPageUrl);
  if (company) links.appendChild(link(doc, company, 'Advertiser on LinkedIn'));
  if (people) links.appendChild(link(doc, people, 'Advertiser People page (derived, not checked)'));
  if (company || people) box.appendChild(links);
  const relationHint = /our client[^.\n]{0,160}|recruit(?:ing|ment)? on behalf of[^.\n]{0,160}/i.exec(r.jobDescriptionText || '');
  box.appendChild(make(doc, 'p', relationHint ? 'Suggested intermediary context (unconfirmed): ' + relationHint[0] + ' — choose the relationship explicitly.' : 'Advertiser relationship unknown — do not infer employer values.', 'ap-note'));
  if (r.jobPosters?.length) {
    const posters = make(doc, 'section', undefined, 'imported-job-posters');
    posters.appendChild(make(doc, 'h3', 'Job poster details — supplied by the advert'));
    for (const p of r.jobPosters) {
      const line = make(doc, 'p', p.fullName + ' — ' + p.headline + ' (unverified) ');
      const profile = safeHttpsUrl(p.linkedinUrl);
      if (profile) line.appendChild(link(doc, profile, 'Poster profile'));
      posters.appendChild(line);
    }
    box.appendChild(posters);
  }
  const details = make(doc, 'details'), text = make(doc, 'pre', r.jobDescriptionText || '');
  Object.assign(text.style, {whiteSpace: 'pre-wrap', maxHeight: '260px', overflow: 'auto'});
  details.append(make(doc, 'summary', 'Description preview'), text);
  box.appendChild(details);
  return box;
}

// An "Open advert" link at the end of the Job advert URL row (container): follows what is typed, shown only for an https link.
export function attachAdvertUrlOpener(doc, input, container) {
  if (!input || input.dataset?.advertUrlOpener) return null;
  addAdvertPreviewStyle(doc);
  input.dataset.advertUrlOpener = 'true';
  const a = link(doc, '#', 'Open ↗');
  a.setAttribute?.('aria-label', 'Open the job advert in a new tab');
  a.className = 'advert-url-open';
  a.dataset.advertUrlOpen = '';
  const sync = () => { const url = safeHttpsUrl(input.value); a.hidden = !url; if (url) { a.href = url; a.title = 'Open ' + url + ' in a new tab'; } };
  for (const type of ['input', 'change']) input.addEventListener?.(type, sync);
  if (container.style) container.style.flexWrap = 'wrap';
  container.append(a);
  sync();
  return a;
}
