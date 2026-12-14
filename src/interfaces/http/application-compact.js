// Shorter application page (toggle application-page-compact, off by default; design: docs/application-page-layout-design.md, 5b).
// Finished sections and the polishing settings fold to a one-line summary with a button to open them. Folding only hides:
// every control stays in the page. CSS shows everything again while the Automate panel is on the page, so a run never
// meets a hidden control. The section you go to (rail, link with #section, Next step) always opens.
import {polishingSettingsSummary, finishedSectionSummary} from './application-summary-view.js';

export const COMPACT_FEATURE = 'application-page-compact';
export const compactEnabled = doc => String(doc.documentElement?.dataset?.nmpFeatures || '').split(/\s+/).includes(COMPACT_FEATURE);

const text = e => String(e?.textContent || '').replace(/\s+/g, ' ').trim();
const firstLine = e => String(e?.innerText ?? e?.textContent ?? '').split('\n').map(s => s.trim()).find(Boolean) || '';
const count = input => { try { const v = JSON.parse(input?.value || '[]'); return Array.isArray(v) ? v.length : 0; } catch { return 0; } };
function choiceLabel(form, name) {
  const input = form.querySelector(`input[type="radio"][name="${name}"]:checked`);
  if (!input) return '';
  const label = input.closest('label') || (input.id && form.ownerDocument.querySelector(`label[for="${input.id}"]`));
  // Choice cards name the option in <strong> and describe it in <small>; innerText has no line breaks once folded.
  return text(label?.querySelector('strong')) || firstLine(label);
}
function detail(section, label) {
  const strong = [...section.querySelectorAll('strong')].find(s => text(s) === label + ':');
  return strong ? text(strong.parentElement).slice(text(strong).length).trim() : '';
}

// Each foldable section: how to find it, whether it is finished, its summary line and the element that stays visible.
export const FOLDS = Object.freeze([
  {key: 'vacancy', find: doc => doc.querySelector('.panel--vacancy'),
    finished: s => !s.querySelector('.application-role-title-review[open]'),
    summary: s => finishedSectionSummary('vacancy', {role: detail(s, 'Role'), organisation: detail(s, 'Organisation'), location: detail(s, 'Location')})},
  {key: 'email', find: doc => doc.getElementById('email-domain-resolution'),
    finished: s => { const i = s.querySelector('#email-domain-input'); return Boolean(i?.value.trim()) && s.ownerDocument.activeElement !== i; },
    summary: s => finishedSectionSummary('email', {domain: s.querySelector('#email-domain-input')?.value})},
  {key: 'cv', find: doc => doc.querySelector('.panel--decision'),
    finished: s => { const v = text(s.querySelector('.cv-active-summary')).replace(/^Selected CV:\s*/, ''); return Boolean(v) && v !== 'Not available'; },
    summary: s => finishedSectionSummary('cv', {cv: text(s.querySelector('.cv-active-summary')).replace(/^Selected CV:\s*/, '')})},
  {key: 'tailored', find: doc => doc.getElementById('tailored-cv'),
    finished: s => Boolean(versionOption(s)),
    summary: s => finishedSectionSummary('tailored', {version: text(versionOption(s))})},
  {key: 'polishing', find: doc => doc.querySelector('.refinement-panel'), label: ['Change settings', 'Hide settings'],
    keep: s => s.querySelector('form button[type="submit"]'),
    // Settings stay open until the first polish, and whenever the form shows a warning.
    finished: s => Boolean(s.ownerDocument.querySelector('.refinement-proposal')) && !s.querySelector('form [role="alert"]:not(:empty), form [aria-invalid="true"]'),
    summary: s => { const f = s.querySelector('form'); if (!f) return '';
      const option = name => text(f.querySelector(`select[name="${name}"]`)?.selectedOptions?.[0]);
      return polishingSettingsSummary({relationship: choiceLabel(f, 'advertiserRelationship'), length: choiceLabel(f, 'letterLengthMode'), model: option('polishingModel'), tone: option('letterTone'),
        scenarios: count(f.querySelector('input[name="scenarioSelections"]')), references: count(f.querySelector('input[name="writingReferenceSelections"]')),
        webSearch: Boolean(f.querySelector('input[type="checkbox"][name="webSearchEnabled"]')?.checked)}); }}
]);
function versionOption(section) {
  const select = [...section.querySelectorAll('select')].find(s => [...s.options].some(o => /^Version \d/.test(o.text)));
  const usable = select ? [...select.options].filter(o => !o.disabled && /^Version \d/.test(o.text)) : [];
  return usable.find(o => o.selected) || usable[0] || null;
}

// Marks what folding hides: everything except the heading, the summary bar and the path to the element kept visible.
function markSettings(container, keep) {
  for (const child of container.children) {
    if (child.matches('h2,.compact-summary') || child === keep) continue;
    if (keep && child.contains(keep)) markSettings(child, keep);
    else if (!child.hasAttribute('data-compact-setting')) child.setAttribute('data-compact-setting', '');
  }
}

export function enhanceCompactPage(doc = document) {
  if (!compactEnabled(doc) || !doc.querySelector('.refinement-panel, .panel--vacancy')) return null;
  const chosen = new Map(); // key -> true (open) / false (folded) once you click; your choice wins until the page reloads
  const hash = () => String(doc.defaultView?.location?.hash || '').slice(1);
  const initialTarget = hash();
  function bar(section, fold) {
    let el = section.querySelector(':scope > .compact-summary');
    if (!el) {
      el = doc.createElement('div'); el.className = 'compact-summary'; el.dataset.compactFor = fold.key;
      const span = doc.createElement('span'); span.className = 'compact-summary__text';
      const button = doc.createElement('button'); button.type = 'button'; button.className = 'compact-summary__toggle';
      button.addEventListener('click', () => { chosen.set(fold.key, section.dataset.compactFold === 'folded'); refresh(); if (chosen.get(fold.key)) section.querySelector('[data-compact-setting]')?.scrollIntoView?.({block: 'nearest'}); });
      el.append(span, button);
      const heading = section.querySelector(':scope > h2');
      if (heading) heading.after(el); else section.prepend(el);
    }
    return el;
  }
  function refresh() {
    for (const fold of FOLDS) {
      const section = fold.find(doc);
      if (!section || section.hidden) continue;
      const finished = fold.finished(section);
      const targeted = initialTarget && (section.id === initialTarget || section.querySelector(`[id="${CSS.escape(initialTarget)}"]`));
      const open = chosen.has(fold.key) ? chosen.get(fold.key) : !finished || Boolean(targeted);
      const summary = fold.summary(section) || '';
      // A section with nothing to summarise stays as it is.
      if (!summary && !section.querySelector(':scope > .compact-summary')) continue;
      const el = bar(section, fold), span = el.firstChild, button = el.lastChild;
      const [show, hide] = fold.label || ['Show details', 'Hide details'];
      if (span.textContent !== summary) span.textContent = summary;
      const label = open ? hide : show;
      if (button.textContent !== label) button.textContent = label;
      button.setAttribute('aria-expanded', String(open));
      markSettings(section, fold.keep?.(section) || null);
      const state = open ? 'open' : 'folded';
      if (section.dataset.compactFold !== state) section.dataset.compactFold = state;
    }
  }
  // Going to a section (rail, Next step, in-page link) opens it first, so focus and scrolling land on visible controls.
  function openFor(id) {
    const target = id && doc.getElementById(id);
    if (!target) return;
    for (const fold of FOLDS) { const s = fold.find(doc); if (s && (s === target || s.contains(target)) && s.dataset.compactFold === 'folded') { chosen.set(fold.key, true); refresh(); } }
  }
  doc.addEventListener('click', event => { const a = event.target?.closest?.('a[href*="#"]'); if (!a) return; const url = new URL(a.href, doc.baseURI);
    if (url.pathname === doc.defaultView?.location?.pathname) openFor(decodeURIComponent(url.hash.slice(1))); }, true);
  doc.defaultView?.addEventListener('hashchange', () => openFor(hash()));
  const main = doc.querySelector('main'), win = doc.defaultView;
  refresh();
  if (main && win?.MutationObserver) { let timer = 0; new win.MutationObserver(() => { win.clearTimeout(timer); timer = win.setTimeout(() => { try { refresh(); } catch {} }, 200); }).observe(main, {childList: true, subtree: true}); }
  main?.addEventListener('change', () => { try { refresh(); } catch {} });
  main?.addEventListener('focusout', () => win?.setTimeout(() => { try { refresh(); } catch {} }, 0));
  showNextStep(doc);
  return {refresh, openFor};
}

// A slim line under the top bar with this application's next step, from the same list as the Next steps page.
export async function showNextStep(doc = document, fetchImpl = (...a) => fetch(...a)) {
  const reviewId = doc.querySelector('input[name="reviewId"]')?.value;
  const anchor = doc.querySelector('main .panel, main .workspace-vacancy-row');
  if (!reviewId || !anchor) return;
  let step = null;
  try { const data = await (await fetchImpl('/api/next-steps', {cache: 'no-store'})).json(); step = (data.steps || []).find(s => s.reviewId === reviewId) || null; } catch { return; }
  let strip = doc.querySelector('.compact-next');
  if (!step || step.level === 'green') { strip?.remove(); return; }
  if (!strip) { strip = doc.createElement('p'); strip.className = 'compact-next'; strip.setAttribute('role', 'status'); anchor.before(strip); }
  strip.dataset.level = step.level || '';
  strip.replaceChildren();
  const label = doc.createElement('strong'); label.textContent = 'Next step: ';
  const action = doc.createElement('span'); action.textContent = step.action || '';
  strip.append(label, action);
  if (step.href) { const go = doc.createElement('a'); go.href = step.href; go.textContent = 'Go'; strip.append(' ', go); }
}
