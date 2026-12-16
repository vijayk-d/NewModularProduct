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

export function rulesSummary(s) {
  return `Ticking rules: up to ${s.recruiters} recruiter${s.recruiters === 1 ? '' : 's'}, ${s.decisionMakers} decision-maker${s.decisionMakers === 1 ? '' : 's'}${s.others ? `, ${s.others} other${s.others === 1 ? '' : 's'}` : ''}; skip anyone emailed in the last ${s.recentDays} day${s.recentDays === 1 ? '' : 's'}`;
}

// A small editor for the ticking rules, shown beside the summary. Saving applies to every application.
// Compact: the three numbers sit side by side and wrap on narrow screens; nothing is wider than the contacts section.
export function rulesEditor(doc, settings, {onSaved, fetchImpl = (...a) => fetch(...a)}) {
  const box = doc.createElement('details'); box.className = 'targeting-rules'; box.dataset.targetingRules = '';
  Object.assign(box.style, {border: '1px solid #d0d7de', borderRadius: '6px', padding: '6px 10px', margin: '6px 0 10px', maxWidth: '100%', boxSizing: 'border-box'});
  const summary = doc.createElement('summary'); summary.textContent = rulesSummary(settings); summary.style.cursor = 'pointer'; box.append(summary);
  const field = (label, name, value, max) => {
    const l = doc.createElement('label'); Object.assign(l.style, {display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '0'});
    const text = doc.createElement('span'); text.textContent = label; text.style.fontSize = '0.9em';
    const input = doc.createElement('input'); input.type = 'number'; input.min = '0'; input.max = String(max); input.name = name; input.value = String(value); input.style.width = '5em';
    l.append(text, input); return l;
  };
  const numbers = doc.createElement('div');
  Object.assign(numbers.style, {display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(12em, 1fr))', gap: '8px 16px'});
  numbers.append(field('Recruiters or talent', 'recruiters', settings.recruiters, 50), field('Decision-makers', 'decisionMakers', settings.decisionMakers, 50),
    field('Others (most senior first)', 'others', settings.others ?? 0, 50),
    field('Skip if emailed within (days)', 'recentDays', settings.recentDays, 365));
  const areas = doc.createElement('fieldset'); Object.assign(areas.style, {display: 'flex', flexWrap: 'wrap', gap: '4px 12px', margin: '0', padding: '4px 8px', minWidth: '0'});
  const legend = doc.createElement('legend'); legend.textContent = 'Your areas'; legend.style.fontSize = '0.9em'; areas.append(legend);
  for (const area of Object.keys(AREAS)) {
    const l = doc.createElement('label'), box2 = doc.createElement('input'); box2.type = 'checkbox'; box2.name = 'area'; box2.value = area; box2.checked = settings.areas.includes(area);
    l.append(box2, ' ' + (area === 'pmo' ? 'PMO' : area)); l.style.whiteSpace = 'nowrap'; areas.append(l);
  }
  const note = doc.createElement('small'); note.textContent = 'Limits per application; they apply to every application. Raise them to reach more people in the organisation; Others ticks the most senior of everyone who is not a recruiter or a decision-maker in your areas.';
  const save = doc.createElement('button'); save.type = 'button'; save.textContent = 'Save ticking rules'; save.style.width = 'auto';
  const status = doc.createElement('span'); status.setAttribute('role', 'status');
  const actions = doc.createElement('div'); Object.assign(actions.style, {display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 10px'}); actions.append(save, status);
  const wrap = doc.createElement('div'); Object.assign(wrap.style, {display: 'grid', gap: '8px', marginTop: '6px', minWidth: '0'}); wrap.append(numbers, areas, note, actions);
  box.append(wrap);
  save.addEventListener('click', async () => {
    const value = name => box.querySelector(`input[name="${name}"]`).value;
    const body = {recruiters: value('recruiters'), decisionMakers: value('decisionMakers'), others: value('others'), recentDays: value('recentDays'), areas: [...box.querySelectorAll('input[name="area"]:checked')].map(i => i.value)};
    save.disabled = true; status.textContent = 'Saving…';
    try {
      const response = await fetchImpl('/api/outreach-targeting/settings', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || 'The ticking rules were not saved.');
      status.textContent = 'Saved. Contacts ticked for you are worked out again; your own ticks are kept.';
      if (data.settings) summary.textContent = rulesSummary(data.settings);
      onSaved?.(data.settings);
    } catch (e) { status.textContent = e.message; } finally { save.disabled = false; }
  });
  return box;
}
