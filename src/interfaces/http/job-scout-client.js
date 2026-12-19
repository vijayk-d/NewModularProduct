// Job Scout page behaviour: run, rescore, dismiss, restore, mark an import opened, save preferences. Local calls only.
const status = document.getElementById('scout-status');
const say = text => { if (status) status.textContent = text; };
async function post(path, body) {
  const res = await fetch(path, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
  const data = await res.json().catch(() => ({ok: false, error: 'Unreadable response.'}));
  if (!res.ok || !data.ok) throw new Error(data.error || 'Job Scout request failed.');
  return data;
}
const reload = () => window.location.reload();

const form = document.getElementById('scout-run-form');
const aiBox = document.getElementById('scout-ai'), maxBox = document.getElementById('scout-max'), estimate = document.getElementById('scout-estimate');
aiBox?.addEventListener('change', async () => {
  if (!aiBox.checked) { estimate.textContent = ''; return; }
  try {
    const r = await (await fetch('/api/job-scout/ai-estimate')).json();
    estimate.textContent = r.ok && r.available ? `Estimate: $${Number(r.usd).toFixed(4)} for ${r.count} advert(s) (${r.model}). Skipped if above your limit; never retried.` : 'The AI second opinion is unavailable.';
  } catch { estimate.textContent = 'The estimate could not be read, so nothing will be spent.'; }
});
form?.addEventListener('submit', async event => {
  event.preventDefault();
  const button = document.getElementById('scout-run');
  button.disabled = true; say('Reading job alerts and scoring adverts…');
  try {
    const body = aiBox?.checked ? {ai: {maxUsd: Number(maxBox.value)}} : {};
    const r = await post('/api/job-scout/run', body);
    say(`Done: ${r.summary.found} advert(s) found, ${r.summary.added} new.`); reload();
  } catch (e) { say(e.message); button.disabled = false; }
});
document.getElementById('scout-rescore')?.addEventListener('click', async () => {
  say('Rescoring the listed adverts…');
  try { await post('/api/job-scout/run', {rescoreOnly: true}); reload(); } catch (e) { say(e.message); }
});

document.addEventListener('click', async event => {
  const dismiss = event.target.closest?.('[data-dismiss]'), restore = event.target.closest?.('[data-restore]'), open = event.target.closest?.('[data-import]');
  try {
    if (dismiss) { await post('/api/job-scout/dismiss', {key: dismiss.dataset.dismiss, dismissed: true}); reload(); }
    else if (restore) { await post('/api/job-scout/dismiss', {key: restore.dataset.restore, dismissed: false}); reload(); }
    // The advert opens in a new tab (the link itself); your advert reader imports it there. Job Scout only notes it.
    // From another job board there is no advert reader: you add the advert yourself with "Add an advert from any job site".
    else if (open) { await post('/api/job-scout/import-opened', {key: open.dataset.import}); say(open.hasAttribute('data-paste-import')
      ? 'Advert opened in a new tab. Copy it into JobApp with "Add an advert from any job site" on the New application page. Job Scout lists it under Already imported or applied at the next run or rescore.'
      : 'Advert opened in a new tab: use your advert reader there to import it. Job Scout marks it Imported once it arrives.'); }
  } catch (e) { say(e.message); }
});

document.getElementById('scout-preferences')?.addEventListener('submit', async event => {
  event.preventDefault();
  const f = event.target, v = name => f.elements.namedItem(name).value;
  try {
    // Board ticks are sent only when the page shows them, so a page without them keeps the boards ticked earlier.
    const boards = f.querySelector('[data-boards]') ? [...f.querySelectorAll('input[name="board"]:checked')].map(i => i.value) : undefined;
    await post('/api/job-scout/preferences', {places: v('places'), excludeTerms: v('excludeTerms'), minScore: Number(v('minScore')), patterns: {remote: Number(v('remote')), hybrid: Number(v('hybrid')), onsite: Number(v('onsite'))}, ...(boards ? {boards} : {})});
    say('Preferences saved. Rescore to apply them now.');
  } catch (e) { say(e.message); }
});
