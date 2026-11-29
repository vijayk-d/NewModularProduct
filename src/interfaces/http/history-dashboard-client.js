// Application dashboard (read-only). Totals, charts and the first page of each list come from /api/dashboard;
// Previous and Next ask /api/dashboard/list for one more page, so long lists never load in full.
const $ = id => document.getElementById(id);
const node = (tag, text) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; return e; };
const SVG = 'http://www.w3.org/2000/svg';
const svgNode = (tag, attrs = {}, text) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); if (text !== undefined) e.textContent = text; return e; };
let preview = null, filterTimer = null;
const pages = {};

async function api(url) {
  const r = await fetch(url, {cache: 'no-store'}), d = await r.json();
  if (!r.ok || d.ok !== true) throw Error(d.error || 'Dashboard unavailable');
  return d;
}

function card(container, value, label) {
  const box = node('div'); box.className = 'card';
  box.append(node('strong', value), node('span', label));
  container.append(box);
}

const shortDate = iso => iso ? new Date(iso).toLocaleString('en-GB', {day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'}) : 'Not recorded';

// Renderers for each paged list: one table row per item.
const renderers = {
  'vacancies': r => [r.organisation || 'Not identified', r.role || 'Not identified', r.activity, String(r.eventCount), r.lastActivity || 'Not recorded', r.outcome ? r.outcome.label + ' (' + r.outcome.occurredOn + ')' : '—'],
  'follow-ups': f => [f.organisation || 'Not identified', f.role || 'Not identified', f.lastActivity, String(f.daysSince)],
  'click-applications': a => [a.organisation || (a.saved ? 'Not identified' : 'Application no longer saved'), a.role || '—', String(a.total), String(a.advert), String(a.profile), String(a.recipients), shortDate(a.lastAt)]
};
const bodies = {'vacancies': 'vacancies', 'follow-ups': 'follow-ups', 'click-applications': 'click-applications'};

function showPage(list, page) {
  pages[list] = page;
  const body = $(bodies[list]);
  body.replaceChildren();
  for (const item of page.items) { const tr = node('tr'); for (const value of renderers[list](item)) tr.append(node('td', value)); body.append(tr); }
  if (!page.items.length) { const tr = node('tr'), td = node('td', list === 'follow-ups' ? 'No follow-ups due.' : list === 'click-applications' ? 'No counted clicks yet.' : 'No matching vacancy groups.'); td.colSpan = body.closest('table').querySelectorAll('th').length; tr.append(td); body.append(tr); }
  const pager = document.querySelector('[data-pager="' + list + '"]');
  pager.querySelector('[data-page-label]').textContent = 'Page ' + page.page + ' of ' + page.pages;
  pager.querySelector('[data-prev]').disabled = page.page <= 1;
  pager.querySelector('[data-next]').disabled = page.page >= page.pages;
  if (list === 'vacancies') {
    const shown = page.items.length ? (page.offset + 1) + '–' + (page.offset + page.items.length) : '0';
    $('row-count').textContent = 'Showing ' + shown + ' of ' + page.total + ' matching vacancy groups. Filter affects this table, not overall totals.';
  }
}

async function goTo(list, offset) {
  const page = pages[list];
  const params = new URLSearchParams({list, offset: String(Math.max(0, offset)), limit: String(page?.limit || 50)});
  if (list === 'vacancies' && $('filter').value.trim()) params.set('q', $('filter').value.trim());
  try { showPage(list, await api('/api/dashboard/list?' + params)); }
  catch (e) { $('status').textContent = e.message; }
}

for (const list of Object.keys(renderers)) {
  const pager = document.querySelector('[data-pager="' + list + '"]');
  pager.querySelector('[data-prev]').onclick = () => goTo(list, (pages[list]?.offset || 0) - (pages[list]?.limit || 50));
  pager.querySelector('[data-next]').onclick = () => goTo(list, (pages[list]?.offset || 0) + (pages[list]?.limit || 50));
}
$('filter').addEventListener('input', () => { clearTimeout(filterTimer); filterTimer = setTimeout(() => goTo('vacancies', 0), 250); });

// Bar chart in plain SVG. stacked: one bar per period with the series on top of each other; otherwise grouped bars.
function barChart(container, {data, labelOf, series, stacked = false, title}) {
  container.replaceChildren();
  const W = 720, H = 240, left = 40, right = 10, top = 10, bottom = 34, plotW = W - left - right, plotH = H - top - bottom;
  const totals = data.map(d => stacked ? series.reduce((n, s) => n + d[s.key], 0) : Math.max(0, ...series.map(s => d[s.key])));
  const max = Math.max(1, ...totals), step = Math.max(1, Math.ceil(max / 4)), axisMax = step * 4;
  const sum = series.map(s => s.label + ' ' + data.reduce((n, d) => n + d[s.key], 0)).join(', ');
  const svg = svgNode('svg', {viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': title + '. Totals: ' + sum + '.'});
  for (let v = 0; v <= axisMax; v += step) {
    const y = top + plotH - (v / axisMax) * plotH;
    svg.append(svgNode('line', {x1: left, x2: W - right, y1: y, y2: y, stroke: '#dde3ec'}), svgNode('text', {x: left - 6, y: y + 4, 'text-anchor': 'end'}, String(v)));
  }
  const slot = plotW / data.length, barW = stacked ? slot * 0.6 : (slot * 0.75) / series.length;
  data.forEach((d, i) => {
    const x0 = left + i * slot + (slot - (stacked ? barW : barW * series.length)) / 2;
    let base = top + plotH;
    series.forEach((s, j) => {
      const h = (d[s.key] / axisMax) * plotH;
      const x = stacked ? x0 : x0 + j * barW, y = stacked ? base - h : top + plotH - h;
      if (h > 0) { const rect = svgNode('rect', {x, y, width: Math.max(1, barW - 1), height: h, fill: s.colour, 'data-series': s.key}); rect.append(svgNode('title', {}, labelOf(d) + ': ' + d[s.key] + ' ' + s.label.toLowerCase())); svg.append(rect); }
      if (stacked) base -= h;
    });
    svg.append(svgNode('text', {x: left + i * slot + slot / 2, y: H - 12, 'text-anchor': 'middle'}, labelOf(d)));
  });
  const legend = node('div'); legend.className = 'legend';
  for (const s of series) { const item = node('span'), swatch = node('i'); swatch.style.background = s.colour; item.append(swatch, document.createTextNode(s.label)); legend.append(item); }
  container.append(legend, svg);
}
const monthLabel = m => new Date(m + '-01T00:00:00Z').toLocaleString('en-GB', {month: 'short', timeZone: 'UTC'}) + ' ' + m.slice(2, 4);
const weekLabel = w => new Date(w + 'T00:00:00Z').toLocaleString('en-GB', {day: 'numeric', month: 'short', timeZone: 'UTC'});

const totalLabels = [['savedReviews', 'Saved application records'], ['confirmedEmails', 'Confirmed outreach emails'], ['externalSubmissions', 'User-recorded external submissions'], ['distinctIdentifiedVacancies', 'Distinct identified vacancies'], ['queuedRecords', 'Queue records'], ['uncertainOperations', 'Uncertain operations'], ['unidentifiedActivity', 'Unidentified activity records']];

function drawClicks(c) {
  $('click-cards').replaceChildren();
  if (!c.available && !c.totals.clicks) $('clicks-note').textContent = 'Link-click checking is not set up (LINK_TRACKING_BASE_URL and LINK_TRACKING_READ_KEY). Totals show clicks already saved on this PC, if any.';
  else $('clicks-note').textContent = 'Clicks on tracked links in emails sent by JobApp, from the last check' + (c.checkedAt ? ' (' + shortDate(c.checkedAt) + ')' : '') + '. Scanner checks, clicks within a minute of sending and people who opted out are not counted. Use "Check link clicks" on an application to fetch new clicks.';
  for (const [value, label] of [[c.totals.clicks, 'Counted clicks'], [c.totals.advert, 'Advert link clicks'], [c.totals.profile, 'Profile link clicks'], [c.totals.applications, 'Applications with clicks'], [c.totals.recipients, 'People who clicked'], [c.totals.last7Days, 'Clicks in the last 7 days'], [c.totals.last30Days, 'Clicks in the last 30 days']]) card($('click-cards'), String(value), label);
  barChart($('clicks-chart'), {data: c.byWeek, labelOf: d => weekLabel(d.week), stacked: true, title: 'Counted link clicks per week, last 12 weeks',
    series: [{key: 'advert', label: 'Advert link', colour: '#2563eb'}, {key: 'profile', label: 'Profile link', colour: '#7c3aed'}]});
}

$('refresh').onclick = async () => {
  $('refresh').disabled = true; $('status').textContent = 'Reading local stored history…';
  try {
    const d = await api('/api/dashboard');
    $('outcome-cards').replaceChildren();
    for (const o of d.outcomeCounts || []) card($('outcome-cards'), String(o.count), o.label);
    $('outcome-note').dataset.recorded = String(d.outcomesRecorded || 0);
    $('preview').disabled = d.source !== 'development';
    if (d.source !== 'development') $('preview-status').textContent = 'Cross-environment reconciliation preview is available in development only.';
    $('cards').replaceChildren();
    for (const [key, label] of totalLabels) card($('cards'), d.metrics[key] === null ? 'Unavailable' : String(d.metrics[key]), label);
    card($('cards'), d.databaseBytes === null ? 'Unavailable' : (d.databaseBytes / 1048576).toFixed(2) + ' MiB', 'Database/WAL/SHM disk size');
    $('coverage').textContent = Object.entries(d.coverage).map(([k, v]) => k + ': ' + v.status + (v.complete ? '' : ' (incomplete/not checked)')).join(' | ') + ' | Data-quality issues: ' + d.issues.length + '. Missing history never means never applied.';
    barChart($('activity-chart'), {data: d.charts.activityByMonth, labelOf: m => monthLabel(m.month), title: 'Applications and outreach per month, last 12 months',
      series: [{key: 'prepared', label: 'Saved applications', colour: '#2563eb'}, {key: 'emails', label: 'Confirmed emails', colour: '#0f8a7a'}, {key: 'submissions', label: 'Recorded submissions', colour: '#b45309'}]});
    drawClicks(d.clicks);
    showPage('click-applications', d.lists.clickApplications);
    showPage('follow-ups', d.lists.followUps);
    $('follow-up-note').textContent = d.lists.followUps.total ? (d.lists.followUps.total + ' application(s) with a confirmed email and no later activity for ' + d.followUpDays + '+ days (up to 60). Reminder only: no email is created or sent.') : 'No follow-ups due. Shows confirmed emails with no later activity for ' + d.followUpDays + '–60 days.';
    if ($('filter').value.trim()) await goTo('vacancies', 0); else showPage('vacancies', d.lists.vacancies);
    $('notice').textContent = d.notice;
    $('status').textContent = 'Dashboard refreshed: ' + d.source + ' · ' + d.capturedAt;
  } catch (e) { $('status').textContent = e.message; }
  finally { $('refresh').disabled = false; }
};

function showMatches(page) {
  $('preview-matches').replaceChildren();
  for (const m of page.items) $('preview-matches').append(node('p', [m.organisation, m.role, m.level, m.reason].join(' | ')));
  $('preview-pager').hidden = page.pages <= 1;
  const pager = document.querySelector('[data-pager="preview-matches"]');
  pager.querySelector('[data-page-label]').textContent = 'Page ' + page.page + ' of ' + page.pages;
  pager.querySelector('[data-prev]').disabled = page.page <= 1;
  pager.querySelector('[data-next]').disabled = page.page >= page.pages;
  pages['preview-matches'] = page;
}
async function previewPage(offset) {
  try { const p = await api('/api/dashboard/reconciliation-preview?offset=' + Math.max(0, offset)); showMatches(p.matchesPage); }
  catch (e) { $('preview-status').textContent = e.message; }
}
{
  const pager = document.querySelector('[data-pager="preview-matches"]');
  pager.querySelector('[data-prev]').onclick = () => previewPage((pages['preview-matches']?.offset || 0) - 50);
  pager.querySelector('[data-next]').onclick = () => previewPage((pages['preview-matches']?.offset || 0) + 50);
}

$('preview').onclick = async () => {
  $('preview').disabled = true; preview = null; $('download').disabled = true;
  $('preview-status').textContent = 'Reading development and production history for comparison only…';
  try {
    const p = await api('/api/dashboard/reconciliation-preview'); preview = p;
    $('preview-counts').replaceChildren();
    for (const [env, m] of Object.entries(p.environmentMetrics || {})) $('preview-counts').append(node('p', env + ': ' + (m.confirmedEmails === null ? 'unavailable' : m.confirmedEmails) + ' confirmed outreach emails; ' + (m.savedReviews === null ? 'unavailable' : m.savedReviews) + ' saved review records.'));
    const labels = {newConfirmedHistoryCandidates: 'Development receipts not represented in production', alreadyRepresentedReceipts: 'Receipts already represented in production', conflicts: 'Provider-identity conflicts requiring review', uncertainOrReservedDevelopmentOperations: 'Uncertain/reserved development operations—do not retry', developmentReviewsWithPriorProductionActivity: 'Development reviews matching production history', manualDevelopmentSubmissions: 'User-recorded development submissions—not imported'};
    for (const [key, value] of Object.entries(p.counts)) $('preview-counts').append(node('p', (labels[key] || key) + ': ' + value));
    showMatches(p.matchesPage);
    $('preview-status').textContent = 'DRY RUN ONLY. Production unchanged. ' + (p.blockers.length ? 'Review blockers: ' + p.blockers.join(' ') : 'No structural blocker detected in these stored snapshots; this is NOT import approval.') + ' ' + p.notice;
    $('download').disabled = false;
  } catch (e) { $('preview-status').textContent = e.message; }
  finally { $('preview').disabled = false; }
};

$('download').onclick = () => {
  if (!preview) return;
  if (!confirm('Download PRIVATE reconciliation metadata? It may contain organisation, role, sender/recipient and provider identifiers. Do not commit it or upload full history. No database changes will occur.')) return;
  const {matchesPage, ...full} = preview;
  const url = URL.createObjectURL(new Blob([JSON.stringify(full, null, 2)], {type: 'application/json'})), a = node('a');
  a.href = url; a.download = 'private-history-reconciliation-preview.json'; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

$('refresh').click();
