// Job Scout boards beyond LinkedIn. Each one is read from its own alert emails (a fixed sender in the Python worker) and
// only when you tick it in Job Scout preferences. id is what preferences store; source is what each advert records.
export const JOB_BOARDS = Object.freeze([
  Object.freeze({id: 'careeralert', label: 'Career Alert', source: 'careeralert-alert', sender: 'alerts@careeralert.co.uk'})
]);

const SOURCE_LABELS = Object.freeze({'linkedin-alert': 'a LinkedIn job alert', 'careeralert-alert': 'a Career Alert email'});

// "From a LinkedIn job alert" / "From a Career Alert email" on each card.
export const sourceLabel = source => SOURCE_LABELS[source] || String(source || 'an unknown source');

// Only known board ids, each once, in the order given.
export function boardIdsOf(value) {
  const known = JOB_BOARDS.map(b => b.id);
  return [...new Set((Array.isArray(value) ? value : []).map(String).filter(id => known.includes(id)))];
}
