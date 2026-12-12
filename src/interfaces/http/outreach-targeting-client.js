// Outreach targeting on the application page: which imported contacts are ticked for you, why, and their send history.
// Only when "Targeted contact ticks" is on; otherwise the contact list keeps its previous behaviour.
import {targetingPlan, summaryText, AREAS} from '../../domain/outreach-targeting/targeting-rules.js';

export async function fetchTargeting(reviewId, emails, fetchImpl = (...a) => fetch(...a)) {
  try {
    const response = await fetchImpl('/api/outreach-targeting/data', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({reviewId, emails})});
    const data = await response.json();
    return response.ok && data.ok && data.enabled ? data : null;
  } catch { return null; }
}

const isJobPoster = row => /^job-poster-/.test(String(row.contactId || ''));

// rows: the resolved email rows of the available contacts (one or more per person). The person's address is the first row with one.
export function planForRows(rows, data, now = Date.now()) {
  const people = new Map();
  for (const r of rows) {
    if (!r.contactId) continue;
    const current = people.get(r.contactId);
    if (!current || (!current.email && r.email)) people.set(r.contactId, {contactId: r.contactId, role: r.role, email: r.email || '', emailSource: r.emailSource || r.source || '', isJobPoster: isJobPoster(r)});
  }
  const history = new Map(Object.entries(data?.history || {}).map(([email, entries]) => [email, entries]));
  const result = targetingPlan([...people.values()], {jobTitle: data?.jobTitle || '', settings: data?.settings, history, now});
  return {...result, emailFor: id => people.get(id)?.email || ''};
}

export function noteFor(entry) {
  if (!entry) return '';
  return [entry.reason, entry.history?.text].filter(Boolean).join(' ');
}

export function summaryFor(result) { return summaryText(result.summary); }

// A small editor for the ticking rules, shown beside the summary. Saving applies to every application.
export function rulesEditor(doc, settings, {onSaved, fetchImpl = (...a) => fetch(...a)}) {
  const box = doc.createElement('details'); box.className = 'targeting-rules'; box.dataset.targetingRules = '';
  const summary = doc.createElement('summary'); summary.textContent = 'Ticking rules'; box.append(summary);
  const field = (label, name, value, max) => {
    const l = doc.createElement('label'); l.textContent = label + ' ';
    const input = doc.createElement('input'); input.type = 'number'; input.min = '0'; input.max = String(max); input.name = name; input.value = String(value); input.style.width = '4.5em';
    l.append(input); return l;
  };
  const areas = doc.createElement('fieldset'); const legend = doc.createElement('legend'); legend.textContent = 'Your areas'; areas.append(legend);
  for (const area of Object.keys(AREAS)) {
    const l = doc.createElement('label'), box2 = doc.createElement('input'); box2.type = 'checkbox'; box2.name = 'area'; box2.value = area; box2.checked = settings.areas.includes(area);
    l.append(box2, ' ' + (area === 'pmo' ? 'PMO' : area)); l.style.marginRight = '10px'; areas.append(l);
  }
  const save = doc.createElement('button'); save.type = 'button'; save.textContent = 'Save ticking rules';
  const status = doc.createElement('span'); status.setAttribute('role', 'status'); status.style.marginLeft = '8px';
  const fields = [field('Recruiters or talent ticked per application', 'recruiters', settings.recruiters, 50), field('Decision-makers ticked per application', 'decisionMakers', settings.decisionMakers, 50),
    field('Not ticked if emailed within (days)', 'recentDays', settings.recentDays, 365)];
  const wrap = doc.createElement('div'); wrap.style.display = 'grid'; wrap.style.gap = '6px'; wrap.append(...fields, areas, save);
  wrap.lastElementChild.after(status);
  box.append(wrap);
  save.addEventListener('click', async () => {
    const value = name => box.querySelector(`input[name="${name}"]`).value;
    const body = {recruiters: value('recruiters'), decisionMakers: value('decisionMakers'), recentDays: value('recentDays'), areas: [...box.querySelectorAll('input[name="area"]:checked')].map(i => i.value)};
    save.disabled = true; status.textContent = 'Saving…';
    try {
      const response = await fetchImpl('/api/outreach-targeting/settings', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || 'The ticking rules were not saved.');
      status.textContent = 'Saved. Contacts ticked for you are worked out again; your own ticks are kept.';
      onSaved?.(data.settings);
    } catch (e) { status.textContent = e.message; } finally { save.disabled = false; }
  });
  return box;
}
