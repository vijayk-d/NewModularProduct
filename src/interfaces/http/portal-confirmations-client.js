// Portal confirmations page: Check Gmail, and one click per email to tick Applied online. One request per click; no retries.
const status = document.getElementById('confirmations-status');
const NOTE = 'jobapp.portalConfirmations.note';
const say = text => { status.textContent = text; };
try { const note = sessionStorage.getItem(NOTE); if (note) { sessionStorage.removeItem(NOTE); say(note + ' ' + status.textContent); } } catch { /* the page still shows the result */ }

async function post(path, body) {
  const r = await fetch(path, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.ok) throw new Error(d.error || 'JobApp did not answer. Reload the page and try again.');
  return d;
}
const reloadWith = text => { try { if (text) sessionStorage.setItem(NOTE, text); } catch { /* shown once only */ } location.reload(); };

document.getElementById('confirmations-form').addEventListener('submit', async event => {
  event.preventDefault();
  const button = document.getElementById('confirmations-check');
  button.disabled = true; say('Reading Gmail (read-only)…');
  try { await post('/api/portal-confirmations/check', {days: Number(document.getElementById('confirmations-days').value)}); reloadWith(''); }
  catch (error) { say(error.message); button.disabled = false; }
});

document.querySelector('[data-confirmations]').addEventListener('click', async event => {
  const button = event.target.closest('[data-confirm]');
  if (!button) return;
  const item = button.closest('[data-message-id]'), reviewId = item.dataset.reviewId || item.querySelector('[data-choose]')?.value;
  if (!reviewId) { say('Choose the application first, then tick.'); item.querySelector('[data-choose]')?.focus(); return; }
  button.disabled = true;
  try {
    const done = await post('/api/portal-confirmations/confirm', {messageId: item.dataset.messageId, reviewId});
    reloadWith('Applied online is ticked.' + (done.possibleRejection ? ' If the email is a rejection, use Record the outcome below.' : ''));
  } catch (error) { say(error.message); button.disabled = false; }
});
