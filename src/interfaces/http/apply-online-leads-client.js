// Apply-online leads page: Scan for leads and the card buttons. Each click is one request; nothing retries.
const status = document.getElementById('leads-status');
const NOTE = 'jobapp.applyOnlineLeads.note';
const say = text => { if (status) status.textContent = text; };
try { const note = sessionStorage.getItem(NOTE); if (note) { say(note); sessionStorage.removeItem(NOTE); } } catch { /* no saved message */ }

async function post(path, body) {
  const r = await fetch(path, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
  const d = await r.json().catch(() => ({ok: false, error: 'JobApp did not answer. Reload the page.'}));
  if (!r.ok || !d.ok) throw new Error(d.error || 'That did not work. Reload the page and try again.');
  return d;
}
const reloadWith = text => { try { sessionStorage.setItem(NOTE, text); } catch { /* shown once only */ } location.reload(); };

export function scanSummary(s) {
  if (!s) return '';
  const parts = [s.onlyReplied ? `${s.threadsAvailable} sent email(s) got a reply in the last ${s.days} day(s); read ${s.threadsRead} of them.`
    : `Read the replies to ${s.threadsRead} of ${s.threadsAvailable} sent email(s) from the last ${s.days} day(s) (and up to 60 days before).`,
    s.leadReplies ? `${s.leadReplies} reply(ies) asked you to apply online; ${s.newLeads} new lead(s).` : 'No new reply asked you to apply online.'];
  if (s.limited) parts.push(s.onlyReplied ? 'Gmail listed more replies than one scan reads; scan a shorter period to see the rest.' : 'Only the newest 100 sent emails were read.');
  if (s.stopped) parts.push(s.stopped);
  return parts.join(' ');
}

document.getElementById('leads-scan-form')?.addEventListener('submit', async event => {
  event.preventDefault();
  const button = document.getElementById('leads-scan');
  button.disabled = true;
  say('Reading Gmail (read-only)…');
  try { const d = await post('/api/apply-online-leads/scan', {days: Number(document.getElementById('leads-days').value)}); reloadWith(scanSummary(d.scan)); }
  catch (e) { say(e.message); button.disabled = false; }
});

document.querySelector('[data-leads]')?.addEventListener('click', async event => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const id = button.closest('[data-lead]')?.dataset.lead;
  button.disabled = true;
  try { await post('/api/apply-online-leads/update', {id, action: button.dataset.action}); reloadWith('Saved.'); }
  catch (e) { say(e.message); button.disabled = false; }
});

document.querySelector('[data-leads]')?.addEventListener('change', async event => {
  const input = event.target.closest('input[data-check-again]');
  if (!input || !input.value) return;
  try { await post('/api/apply-online-leads/update', {id: input.closest('[data-lead]')?.dataset.lead, action: 'check-again', date: input.value}); say('Check-again date saved: ' + input.value + '.'); }
  catch (e) { say(e.message); }
});
