// Career portal section on the application page (docs/portal-applications-design.md). Shown only when the toggle is on.
// You set the route, paste the portal link and tick Applied online; each change saves by itself. Nothing is sent.
const el = (doc, tag, props = {}, children = []) => {
  const node = doc.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k === 'text') node.textContent = v; else if (k === 'class') node.className = v; else node.setAttribute(k, v); }
  for (const c of children) node.append(c);
  return node;
};
const shortDate = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'});
export function portalSummary(state) {
  if (state.detected) return state.route === 'none' ? 'LinkedIn shows Easy Apply for this advert, so there is no career portal. Change it below if that is wrong.'
    : 'LinkedIn shows that this advert is applied for on a career portal. Not applied online yet.' + (state.url ? '' : ' Click Apply on the advert, then paste the address it opens below.');
  if (state.route === 'none') return 'Not a career-portal application.';
  if (state.route !== 'portal') return 'Not known: choose the route, or paste the career portal link.';
  return state.applied ? `Applied online on ${shortDate(state.appliedOn)}${state.confirmedBy === 'email' ? `, confirmed by an email from ${state.confirmation?.senderDomain || 'the portal'}` : ''}.` : 'Career portal: not applied online yet.';
}

export function attachPortalApplication(doc = document, fetchImpl = fetch) {
  const id = doc.querySelector('input[name="reviewId"]')?.value;
  if (!id || doc.getElementById('portal-application')) return null;
  const api = '/api/reviews/' + encodeURIComponent(id) + '/portal-application';
  const current = el(doc, 'p', {'data-portal-current': ''});
  const route = el(doc, 'select', {id: 'portal-route'});
  const link = el(doc, 'input', {id: 'portal-url', type: 'url', maxlength: '2048', placeholder: 'https://'});
  const open = el(doc, 'a', {target: '_blank', rel: 'noreferrer noopener', 'data-portal-open': ''});
  const applied = el(doc, 'input', {id: 'portal-applied', type: 'checkbox'});
  const date = el(doc, 'input', {id: 'portal-applied-on', type: 'date'});
  const reference = el(doc, 'input', {id: 'portal-reference', type: 'text', maxlength: '100', placeholder: 'Optional'});
  const message = el(doc, 'p', {role: 'status', 'aria-live': 'polite', 'data-portal-message': ''});
  const linkRow = el(doc, 'div', {class: 'outcome-form'}, [el(doc, 'label', {for: 'portal-url', text: 'Career portal link'}), link, open]);
  const appliedRow = el(doc, 'div', {class: 'outcome-form'}, [el(doc, 'label', {}, [applied, ' Applied online'])]);
  const detailRow = el(doc, 'div', {class: 'outcome-form'}, [el(doc, 'label', {for: 'portal-applied-on', text: 'Date applied'}), date, el(doc, 'label', {for: 'portal-reference', text: 'Reference'}), reference]);
  const panel = el(doc, 'details', {class: 'questions-panel', 'data-portal-panel': ''}, [
    el(doc, 'summary', {}, [el(doc, 'h2', {id: 'portal-application-title', text: 'Career portal'})]),
    el(doc, 'p', {class: 'outcome-note', text: 'For adverts whose Apply button opens a career portal. Email first, then apply online with the same letter and CV: Export pack makes the career-portal copy. Recorded only here, on this PC.'}),
    current, el(doc, 'div', {class: 'outcome-form'}, [el(doc, 'label', {for: 'portal-route', text: 'How to apply'}), route]), linkRow, appliedRow, detailRow, message]);
  const section = el(doc, 'section', {class: 'review-section application-outcome', id: 'portal-application', 'aria-labelledby': 'portal-application-title'}, [panel]);

  function render(state) {
    if (!route.options.length) for (const r of state.routes) route.append(el(doc, 'option', {value: r.id, text: r.label}));
    current.textContent = portalSummary(state);
    route.value = state.route; applied.checked = state.applied; date.max = state.today;
    link.value = state.url; date.value = state.appliedOn; reference.value = state.reference;
    linkRow.hidden = state.route === 'none'; appliedRow.hidden = state.route !== 'portal'; detailRow.hidden = state.route !== 'portal' || !state.applied;
    for (const row of [linkRow, appliedRow, detailRow]) row.style.display = row.hidden ? 'none' : '';
    open.hidden = !state.url; if (state.url) { open.href = state.url; open.textContent = `Open career portal (${state.site})`; } else open.removeAttribute('href');
  }
  let saved = null;
  const request = async body => {
    const r = await fetchImpl(api, body === undefined ? {cache: 'no-store'} : {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data.ok) throw new Error(data.error || 'The career-portal details could not be saved. Reload the page and try again.');
    return data;
  };
  const controls = [route, link, applied, date, reference];
  // One save at a time. A refused change goes back to what is saved, except a link, which stays so that you can correct it.
  const save = async change => {
    for (const c of controls) c.disabled = true;
    message.textContent = 'Saving…';
    try { saved = await request(change); render(saved); message.textContent = 'Saved.'; }
    catch (error) { const typed = link.value; render(saved); if ('url' in change) link.value = typed; message.textContent = error.message; }
    finally { for (const c of controls) c.disabled = false; }
  };
  route.addEventListener('change', () => save({route: route.value}));
  link.addEventListener('change', () => save({url: link.value}));
  applied.addEventListener('change', () => save({applied: applied.checked}));
  date.addEventListener('change', () => save({appliedOn: date.value}));
  reference.addEventListener('change', () => save({reference: reference.value}));

  const ready = (async () => {
    let state; try { state = await request(); } catch (error) { state = {enabled: true, failed: error.message}; }
    if (!state.enabled) return;
    const outcome = doc.getElementById('application-outcome'), anchor = doc.querySelector('.workspace-vacancy-row') || doc.getElementById('email-domain-resolution') || doc.querySelector('.panel--vacancy');
    if (outcome) outcome.before(section); else if (anchor?.parentNode) anchor.after(section); else (doc.querySelector('main') || doc.body).append(section);
    if (state.failed) { current.textContent = state.failed; for (const c of controls) c.disabled = true; panel.open = true; return; }
    saved = state; render(state);
    // Open while the online application is still to do, or when Next steps sent you here.
    panel.open = (state.route === 'portal' && !state.applied) || doc.defaultView?.location?.hash === '#portal-application';
    if (doc.defaultView?.location?.hash === '#portal-application') section.scrollIntoView();
  })();
  return {section, ready};
}

if (typeof document !== 'undefined') {
  const start = () => attachPortalApplication();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once: true}); else start();
}
