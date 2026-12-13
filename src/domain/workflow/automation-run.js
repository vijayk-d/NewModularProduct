// One automated application run: the steps in order, what each means, and the pure rules that decide what happens
// next. The run never sends email, never retries an external step, and stops for anything that needs a person.
// Agreed design: docs/automated-application-workflow.md.

export const AUTOMATION_STEPS = Object.freeze([
  {id: 'prepare', label: 'Choose role codes, evidence CV and job poster'},
  {id: 'generate', label: 'Generate application (organisation research and email domain run here)'},
  {id: 'repeat', label: 'Check for a repeat application'},
  {id: 'contacts', label: 'Open LinkedIn tabs and wait for contacts'},
  {id: 'scenarios', label: 'Tick suggested scenarios'},
  {id: 'polish', label: 'Polish cover letter (paid)'},
  {id: 'apply', label: 'Use proposal as current draft'},
  {id: 'keywords', label: 'Keywords check'},
  {id: 'save', label: 'Save the letter'},
  {id: 'queue', label: 'Queue job poster and organisation contacts'},
  {id: 'draft', label: 'Create Gmail drafts (nothing is sent)'},
  // Only for runs started with the send queue on before background drafting (run.sendQueue, no run.draftQueue).
  {id: 'approve', label: 'Approve for sending (you decide)'},
  {id: 'review', label: 'Complete: every email is a Gmail draft (nothing is sent)'}
]);
// The steps of this run. A run started with the background send queue on queues its drafts and finishes (run.draftQueue);
// the Approve step remains only for runs started before background drafting.
export function stepsFor(run) { return AUTOMATION_STEPS.filter(s => s.id !== 'approve' || (run?.sendQueue === true && run?.draftQueue !== true)); }

// A run older than this is not resumed: the page you left long ago is not continued by surprise.
export const RUN_MAX_AGE_MS = 6 * 60 * 60 * 1000;
export const CONTACT_WAIT_MS = 120 * 1000;

export function startRun({jobImportId = '', jobTitle = '', maxUsd, sendQueue = false, now = Date.now()} = {}) {
  const limit = Number(maxUsd);
  if (!Number.isFinite(limit) || limit < 0 || limit > 5) throw new Error('Enter a spending limit between $0 and $5.');
  return {version: 1, status: 'running', step: 'prepare', done: [], warnings: [], jobImportId: String(jobImportId), jobTitle: String(jobTitle),
    maxUsd: Math.round(limit * 1e6) / 1e6, spentUsd: 0, reviewId: '', startedAt: now, updatedAt: now, message: '', sendQueue: sendQueue === true, draftQueue: sendQueue === true};
}

export function isLive(run, now = Date.now()) {
  return Boolean(run && run.version === 1 && ['running', 'stopped'].includes(run.status) && now - Number(run.startedAt || 0) < RUN_MAX_AGE_MS);
}

// Whether a page belongs to the run. The run is kept in the browser, so every JobApp tab sees it; only its own pages show
// the full panel and do its steps. Before Generate it lives on the form (unless it shows another advert); once Generate was pressed, on the
// application page that loads; after that, on that application's pages only.
export function isRunPage(run, {reviewId = '', jobImportId = ''} = {}) {
  if (!run) return false;
  if (run.reviewId) return reviewId === run.reviewId;
  if (reviewId) return Boolean(run.generateSubmittedAt);
  // A blank form is the run's own form reloaded; a form showing another advert is not.
  return !jobImportId || !run.jobImportId || jobImportId === run.jobImportId;
}

// The step after this one is done; 'review' means the run is complete: every email is a Gmail draft, nothing sent.
export function completeStep(run, id, {now = Date.now(), warning = '', spentUsd = 0, queued, draftsQueued} = {}) {
  if (run.step !== id) return run;
  const ids = stepsFor(run).map(s => s.id);
  const next = ids[ids.indexOf(id) + 1] || 'review';
  const warnings = warning ? [...run.warnings, warning] : run.warnings;
  const done = [...run.done, id];
  const spent = Math.round((run.spentUsd + Number(spentUsd || 0)) * 1e6) / 1e6;
  // Paused by you while this step ran: it finishes, and the run waits before the next step for your changes.
  if (run.pausedByYou && run.status === 'stopped' && next !== 'review')
    return {...run, done, warnings, spentUsd: spent, step: next, status: 'stopped', updatedAt: now, message: pausedAfter(id)};
  return {...run, done, warnings, spentUsd: spent, step: next, pausedByYou: false, ...(queued != null ? {queued: Number(queued)} : {}), ...(draftsQueued != null ? {draftsQueued: Number(draftsQueued)} : {}),
    status: next === 'review' ? 'finished' : 'running', updatedAt: now, message: ''};
}

const pausedAfter = id => 'Paused by you after ' + stepLabel(id) + '. Make your changes, then Continue automation.';

// Your Pause: the step already running finishes (it is never cut off halfway), then the run waits for Continue automation.
export function pauseRun(run, {now = Date.now()} = {}) {
  if (run.status !== 'running') return run;
  return {...run, status: 'stopped', pausedByYou: true, updatedAt: now,
    message: 'Paused by you. ' + stepLabel(run.step) + ' finishes first if it has started; then make your changes and Continue automation.'};
}

// A stop keeps everything done so far; Continue automation picks up at the same step. No automatic retry.
// A step's own stop (it needs you) replaces a pause, so Continue then answers that step's question.
export function stopRun(run, reason, {now = Date.now()} = {}) {
  return {...run, status: 'stopped', pausedByYou: false, message: String(reason || 'Stopped.'), updatedAt: now};
}
export function continueRun(run, {now = Date.now()} = {}) {
  return run.status === 'stopped' ? {...run, status: 'running', pausedByYou: false, message: '', updatedAt: now} : run;
}
export function skipStep(run, id, reason, options = {}) {
  return completeStep(run, id, {...options, warning: reason});
}

// A paid step runs only when its estimate fits what is left of the approved amount.
export function costAllowed(run, estimateUsd) {
  const e = Number(estimateUsd);
  if (!Number.isFinite(e) || e < 0) return {ok: false, reason: 'The cost estimate could not be read, so nothing was spent.'};
  const left = Math.max(0, run.maxUsd - run.spentUsd);
  return e <= left + 1e-9 ? {ok: true} : {ok: false, reason: `The estimate ($${e.toFixed(4)}) is above what is left of your approved $${run.maxUsd.toFixed(2)}, so nothing was spent.`};
}

// Evidence CV and role codes: the CV whose best twelve statements share most advert terms, plus any role close to it.
// scores: [{roleCode, relevance: [numbers per statement]}].
// The evidence CV is the highest ATS-scored CV that has evidence statements (the CV the review page ranks first).
// Without an ATS ranking, the CV whose statements best match the advert is used, as before.
export function chooseCvs(scores = [], {close = 0.8, max = 3, ats = null} = {}) {
  const ranked = scores.map(s => ({roleCode: s.roleCode, score: [...(s.relevance || [])].map(Number).filter(Number.isFinite).sort((a, b) => b - a).slice(0, 12).reduce((n, x) => n + x, 0)}))
    .filter(s => s.roleCode).sort((a, b) => b.score - a.score);
  if (!ranked.length || ranked[0].score <= 0) return {evidenceCv: '', roleCodes: [], ranked, basis: 'none'};
  const top = ranked[0].score, close_ = ranked.filter(s => s.score >= top * close).map(s => s.roleCode);
  const withEvidence = new Set(ranked.filter(s => s.score > 0).map(s => s.roleCode));
  const atsTop = (Array.isArray(ats) ? ats : []).filter(a => Number.isFinite(Number(a?.score))).find(a => withEvidence.has(a.roleCode));
  if (!atsTop) return {evidenceCv: ranked[0].roleCode, roleCodes: close_.slice(0, max), ranked, basis: 'evidence'};
  return {evidenceCv: atsTop.roleCode, roleCodes: [atsTop.roleCode, ...close_.filter(c => c !== atsTop.roleCode)].slice(0, max), ranked, basis: 'ats', atsScore: Number(atsTop.score)};
}

// Contacts are settled once new ones have arrived (more than the first count, which is what was already there) and
// the count has held for two checks, or the wait is over. Contacts already linked do not end the wait early.
export function contactsSettled(counts = [], startedAt, now = Date.now(), wait = CONTACT_WAIT_MS) {
  const n = counts.length;
  if (n >= 3 && counts[n - 1] > counts[0] && counts[n - 1] === counts[n - 2] && counts[n - 2] === counts[n - 3]) return {settled: true, timedOut: false};
  return now - startedAt >= wait ? {settled: true, timedOut: true} : {settled: false, timedOut: false};
}

// After the contacts wait: what the contact bridge sent since the tabs opened (receipts kept by the app) against what
// this application shows. Problems need you (a tab sent nothing, contacts filed under another email domain); notes
// are checks worth a look (more sent than shown).
export function contactImportGaps({receipts = [], tabsOpened = 0, expectedDomain = '', shown = 0} = {}) {
  const list = (Array.isArray(receipts) ? receipts : []).filter(r => r && Number.isFinite(Number(r.sent)));
  const domain = String(expectedDomain || '').trim().toLowerCase();
  const sum = (rows, key) => rows.reduce((n, r) => n + (Number(r[key]) || 0), 0);
  const elsewhere = list.filter(r => domain && String(r.emailDomain || '').trim().toLowerCase() !== domain);
  const here = list.filter(r => !elsewhere.includes(r));
  const problems = [], notes = [];
  const tabsSent = new Set(list.map(r => r.sourceUrl || '')).size;
  if (tabsOpened > 0 && tabsSent < tabsOpened) problems.push(`Only ${tabsSent} of ${tabsOpened} LinkedIn tab(s) sent contacts. Look at each LinkedIn tab for a few seconds (the contact bridge imports only while a tab is visible, within 3 minutes of opening), or press Import on it.`);
  if (!domain && list.length) problems.push(`This application has no email domain saved, so the ${sum(list, 'sent')} contact(s) the bridge sent (domain ${[...new Set(list.map(r => r.emailDomain || 'none'))].join(', ')}) may not belong to it. Save the organisation's email domain, then press Import on the LinkedIn tabs again.`);
  if (elsewhere.length) {
    const domains = [...new Set(elsewhere.map(r => r.emailDomain || 'none'))].join(', ');
    problems.push(`${sum(elsewhere, 'sent')} contact(s) were imported under the email domain ${domains}, not this application's ${domain}. Save ${domain} on this page, then press Import on those LinkedIn tabs again.`);
  }
  const received = sum(here, 'total');
  if (domain && received > Number(shown || 0)) notes.push(`The contact bridge sent ${received} contact(s) for ${domain}, but this application shows ${Number(shown || 0)}. Click Refresh contacts and check the list.`);
  return {problems, notes, sent: sum(list, 'sent'), received, shown: Number(shown || 0), tabsSent};
}

// After the drafts: the run's emails are dealt with once at least one queue row is sent and none is still waiting to
// be drafted or sent (rows sent one at a time, from another tab or from the standalone queue all count).
export function sendingSettled(items = []) {
  const rows = Array.isArray(items) ? items : [];
  const sent = rows.filter(i => i?.status === 'sent').length;
  const waiting = rows.filter(i => ['new', 'drafted'].includes(i?.status)).length;
  return {settled: sent > 0 && waiting === 0, sent, waiting};
}

export function stepLabel(id) { return AUTOMATION_STEPS.find(s => s.id === id)?.label || id; }

// ---- Diagnostics: what happened in the run, kept with it, so a stop or a slow step can be explained and improved.
export const LOG_LIMIT = 150;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// Email addresses are masked: the report is for finding faults, not for contact details.
export const redact = text => String(text ?? '').replace(EMAIL, '[email]').replace(/\s+/g, ' ').trim().slice(0, 400);
export function logEvent(run, {kind = 'info', text = '', step} = {}, now = Date.now()) {
  if (!run) return run;
  const entry = {t: now, step: step || run.step, kind: String(kind), text: redact(text)};
  return {...run, log: [...(run.log || []), entry].slice(-LOG_LIMIT)};
}
export function diagnosticsReport(run, {page = '', userAgent = '', appVersion = ''} = {}) {
  if (!run) return 'No automation run in this browser.';
  const time = t => new Date(t).toISOString().slice(11, 19);
  const lines = [
    'JobApp automation diagnostics',
    `Status: ${run.status} · step: ${run.step} · started ${new Date(run.startedAt).toISOString()} · last update ${new Date(run.updatedAt || run.startedAt).toISOString()}`,
    `Done: ${run.done.join(', ') || 'none'}`,
    `Message: ${redact(run.message) || 'none'}`,
    `Approved $${Number(run.maxUsd).toFixed(2)} · estimated so far $${Number(run.spentUsd).toFixed(4)}`,
    `Page: ${redact(page)}${appVersion ? ' · app ' + appVersion : ''}${userAgent ? ' · ' + redact(userAgent).slice(0, 120) : ''}`,
    ...(run.warnings.length ? ['Warnings:', ...run.warnings.map(w => '- ' + redact(w))] : []),
    'Events (oldest first, UTC):',
    ...(run.log || []).map(e => `${time(e.t)} [${e.step}] ${e.kind}: ${e.text}`)
  ];
  return lines.join('\n');
}

// A step keeps working while the run is running, and also after your Pause until that step has finished.
export function isWorking(run) {
  return Boolean(run) && (run.status === 'running' || (run.status === 'stopped' && run.pausedByYou === true));
}

// The queue rows of one application, as the draft step sees them: rows still to draft (new, or a failed draft that
// is safe to retry, the same rule as the queue's Draft button), rows with a Gmail draft, and rows already sent.
export function queueDraftState(items = []) {
  const rows = Array.isArray(items) ? items.filter(Boolean) : [];
  return {
    toDraft: rows.filter(i => i.status === 'new' || (i.status === 'draft_failed' && i.safeToRetry === true)).length,
    drafted: rows.filter(i => i.status === 'drafted').length,
    sent: rows.filter(i => i.status === 'sent').length
  };
}
