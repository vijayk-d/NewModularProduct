// Shows a warning at the top of the application page when the same role looks like it was saved before
// (another LinkedIn ID, a repost or an agency copy). It only informs; nothing is blocked or changed.
export async function attachRepeatWarning(doc = document, fetchImpl = fetch) {
  const reviewId = doc.querySelector('input[name="reviewId"]')?.value;
  if (!reviewId || doc.getElementById('repeat-application-warning')) return null;
  let data;
  try { const r = await fetchImpl('/api/reviews/' + encodeURIComponent(reviewId) + '/repeats', {cache: 'no-store'}); data = await r.json(); if (!r.ok || !data.ok) return null; } catch { return null; }
  if (!data.repeats?.length) return null;
  const box = doc.createElement('div');
  box.id = 'repeat-application-warning'; box.className = 'notice repeat-application-warning'; box.setAttribute('role', 'status'); box.dataset.repeatWarning = '';
  Object.assign(box.style, {border: '1px solid #e0b252', background: '#fff8e6', padding: '8px 12px', margin: '8px 0', borderRadius: '6px'});
  const head = doc.createElement('strong');
  head.textContent = data.repeats.length === 1 ? 'You may have applied for this role before:' : 'You may have applied for this role before (' + data.repeats.length + ' possible matches):';
  const list = doc.createElement('ul'); list.style.margin = '4px 0 0';
  for (const m of data.repeats) {
    const li = doc.createElement('li'), a = doc.createElement('a');
    a.href = '/applications/' + encodeURIComponent(m.id);
    a.textContent = (m.jobTitle || 'Untitled role') + (m.organisationName ? ' at ' + m.organisationName : '');
    li.append(a, doc.createTextNode((m.savedAt ? ', saved ' + m.savedAt : '') + (m.outcome ? ', outcome: ' + m.outcome : '') + ' (' + m.reasons.join(', ') + ').'));
    list.append(li);
  }
  const hint = doc.createElement('p'); hint.style.margin = '4px 0 0';
  hint.textContent = 'Check before you send. Applying again can be right (a new route, or months later); this is only a warning.';
  box.append(head, list, hint);
  const main = doc.querySelector('main') || doc.body;
  main.prepend(box);
  return box;
}
if (typeof document !== 'undefined') {
  const start = () => attachRepeatWarning();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once: true}); else start();
}
