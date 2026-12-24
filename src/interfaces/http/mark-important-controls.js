// Mark as important (docs/mark-as-important-design.md): a checkbox at the end of the cover letter toolbar. Ticked, the
// application's emails carry the high-importance flag (Outlook's red "!"). Shown only when the toggle is on.
export const IMPORTANT_HELP = 'Adds the high-importance flag that Outlook shows as a red !. Ticked by default for recruiters and unknown advertisers, not for direct employers.';

export function attachMarkImportantControls(doc = document, fetchImpl = fetch) {
  const toolbar = doc.querySelector('.rich-editor-toolbar[data-editor-target="cover-letter-draft"]');
  const id = doc.querySelector('input[name="reviewId"]')?.value;
  if (!toolbar || !id || toolbar.dataset.markImportantAttached) return null;
  toolbar.dataset.markImportantAttached = 'true';
  const url = '/api/reviews/' + encodeURIComponent(id) + '/mark-important';
  const label = doc.createElement('label');
  label.dataset.markImportant = '';
  label.title = IMPORTANT_HELP;
  label.hidden = true;
  label.style.cssText = 'align-items:center;gap:0.3rem;margin-left:0.5rem;font-weight:600;white-space:nowrap';
  const box = doc.createElement('input');
  box.type = 'checkbox';
  const status = doc.createElement('span');
  status.setAttribute('role', 'status');
  status.dataset.markImportantStatus = '';
  status.style.cssText = 'font-weight:400;font-size:0.85rem';
  label.append(box, ' Mark as important ', status);
  toolbar.append(label);

  const show = state => {
    box.checked = state.important === true;
    status.textContent = state.chosen ? '' : '(default)';
  };
  const ready = (async () => {
    try {
      const response = await fetchImpl(url, {cache: 'no-store'});
      const state = await response.json();
      if (!response.ok || !state.ok || !state.enabled) return;
      show(state);
      label.hidden = false;
      label.style.display = 'inline-flex';
    } catch { /* the checkbox stays hidden */ }
  })();
  box.addEventListener('change', async () => {
    box.disabled = true;
    try {
      const response = await fetchImpl(url, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({important: box.checked})});
      const state = await response.json().catch(() => ({}));
      if (!response.ok || !state.ok) throw new Error(state.error || 'The choice could not be saved.');
      show(state);
      status.textContent = box.checked ? 'Saved: emails will be marked important.' : 'Saved: not marked important.';
    } catch (error) {
      box.checked = !box.checked;
      status.textContent = error.message;
    } finally { box.disabled = false; }
  });
  return {label, box, ready};
}

if (typeof document !== 'undefined') {
  const start = () => attachMarkImportantControls();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once: true}); else start();
}
