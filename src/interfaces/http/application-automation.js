// Automate: one advert from the form to Gmail drafts, using the page's own controls, and a pause before sending.
// It never sends, never retries an external step, and stops (keeping what is done) whenever something needs you.
// The run is remembered in this browser so it carries on across the page loads that Generate and Polish cause.
import {stepsFor, startRun, isLive, isRunPage, completeStep, stopRun, pauseRun, isWorking, continueRun, skipStep, costAllowed, chooseCvs, contactsSettled, contactImportGaps, sendingSettled, queueDraftState, stepLabel, logEvent, diagnosticsReport} from '../../domain/workflow/automation-run.js';
import {approveStep, queueDraftsStep, attachApproveCompletion, watchSendQueue, sendQueueOn, finishedText} from './automation-send-queue.js';
import {completionCue, sentCue, createSoundCues, readSoundChoice, saveSoundChoice, SOUND_CHOICES} from './automation-sound.js';

export const RUN_KEY = 'jobapp.automation.run';
const DEFAULT_LIMIT_KEY = 'jobapp.automation.limitUsd';

// Reads the outreach queue's status line after the draft step clicked Draft. The queue reports
// "N draft(s) created; M error(s)" with a line per row. A Send batch you started yourself writes
// "Batch finished: N confirmed sent …" (or "Background run …: N sent of T") to the same line, so
// the automation must never call that "nothing was sent". The automation itself never sends.
export function draftOutcome(statusText) {
  const result = String(statusText || ''), flat = result.replace(/\s+/g, ' ').trim();
  const counts = /(\d+) draft\(s\) created; (\d+) error\(s\)/.exec(result);
  if (counts) {
    if (Number(counts[2]) === 0) return {kind: 'done', created: Number(counts[1])};
    const first = result.split('\n').slice(1).find(line => !/: draft /.test(line)) || '';
    return {kind: 'failed', text: `${counts[1]} draft(s) created, ${counts[2]} failed: ${first.replace(/^[^:]+:\s*/, '').slice(0, 250)} Nothing was sent. Fix this, then use Retry draft in the queue (automation does not retry).`};
  }
  const batch = /Batch finished: (\d+) confirmed sent/.exec(flat) || /Background run \w+: (\d+) sent of/.exec(flat);
  if (batch) return {kind: 'sent', sent: Number(batch[1]), text: `The automation created no drafts: a Send batch you started ran in this queue at the same time and ${batch[1]} email(s) were confirmed sent. See Batch results and Sent history. Rows already sent need no draft; the automation sent nothing itself. Draft any rows still waiting from the queue, or finish here.`};
  return {kind: 'error', text: 'Gmail drafts were not created: ' + flat.slice(0, 300) + ' The automation sent nothing.'};
}

export function createAutomation(doc = document, {fetchImpl = (...a) => fetch(...a), wait = ms => new Promise(r => setTimeout(r, ms)), now = () => Date.now(), sound = null} = {}) {
  const store = doc.defaultView.localStorage;
  const cues = sound || createSoundCues(doc.defaultView, store);
  const read = () => { try { return JSON.parse(store.getItem(RUN_KEY) || 'null'); } catch { return null; } };
  // A completed step, the end of the run or a stop that needs you plays a subtle cue (see automation-sound.js).
  const write = run => { const before = read(); if (run) run = {...run, updatedAt: now()}; try { if (run) store.setItem(RUN_KEY, JSON.stringify(run)); else store.removeItem(RUN_KEY); } catch {} try { cues.play(completionCue(before, run)); } catch {} render(); return run; };
  const $ = s => doc.querySelector(s);
  const note = (kind, text) => { const r = read(); if (r) write(logEvent(r, {kind, text}, now())); };
  // Letter tone: a tone you picked on this application stays. Otherwise automation uses the coin-toss draw (if you tossed
  // for this application) or the tone advisor's suggestion, and marks the polish so tuning does not count it as your choice.
  const TONE_NAMES = {'problem-solver': 'Problem solver', professional: 'Professional and evidence-led', confident: 'Confident and direct', warm: 'Warm and conversational',
    concise: 'Concise and understated', executive: 'Executive and strategic', consultative: 'Consultative and problem-solving', collaborative: 'Collaborative leadership', technical: 'Technical and delivery-focused'};
  function chooseLetterTone(form) {
    const select = form.querySelector('select[name="letterTone"]'), advice = doc.querySelector('[data-tone-advice]');
    if (!select) return;
    form.querySelector('input[name="toneSetBy"]')?.remove();
    const name = v => TONE_NAMES[v] || v;
    if (select.dataset.selectionExplicit === 'true') { note('info', 'Letter tone kept as you chose: ' + name(select.value)); return; }
    const drawn = doc.querySelector('[data-tone-toss-result]')?.dataset.toneTossDrawn || '';
    const target = drawn || advice?.dataset.toneAdvicePrimary || '';
    if (!target || ![...select.options].some(o => o.value === target)) { note('info', 'No tone suggestion on this page; Letter tone left as ' + name(select.value)); return; }
    if (select.value !== target) { select.value = target; changed(select); }
    const marker = doc.createElement('input'); marker.type = 'hidden'; marker.name = 'toneSetBy'; marker.value = 'automation'; form.append(marker);
    note('info', 'Letter tone set to ' + name(target) + (drawn ? ' (your coin toss)' : ' (suggested, ' + (advice?.dataset.toneAdviceConfidence || '') + ' confidence)'));
  }
  const live = () => { const r = read(); return Boolean(r && isLive(r, now()) && isWorking(r)); };
  const reviewId = () => $('input[name="reviewId"]')?.value || '';
  const pageIds = () => ({reviewId: reviewId(), jobImportId: doc.getElementById('application-form')?.elements?.namedItem?.('jobImportId')?.value || ''});
  const form = () => doc.getElementById('application-form');
  async function api(url, body) {
    const r = await withTimeout(fetchImpl(url, body === undefined ? {cache: 'no-store'} : {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)}), 90000, 'A local request took more than 90 seconds.');
    const d = await r.json(); if (!r.ok || d.ok === false) throw new Error(d.error || 'Local request failed.'); return d;
  }
  // A promise that gives up after ms, so no step can hang the run silently.
  function withTimeout(promise, ms, message) { let t; return Promise.race([promise, new Promise((_, reject) => { t = setTimeout(() => reject(new Error(message)), ms); })]).finally(() => clearTimeout(t)); }
  // The editor counts as changed after other page features touch it; save first so leaving the page never waits on the
  // browser's "Leave site?" question, which would freeze the run.
  async function saveIfUnsaved() {
    const b = [...doc.querySelectorAll('.application-save-bar button')].find(x => /^Save application$/i.test(x.textContent.trim()));
    const status = () => b?.closest('.application-save-bar')?.querySelector('[role="status"]')?.textContent || '';
    if (!b || !/Unsaved/.test(status())) return true;
    b.click(); await wait(300);
    return Boolean(await until(() => !b.disabled && !/Saving application|Unsaved|Local edits remain/.test(status()), 20000));
  }
  async function until(test, ms, step = 500) { const g = generation, end = now() + ms; while (now() < end) { const v = test(); if (v) return v; if (!isWorking(read()) || g !== generation) return null; await wait(step); } return test(); }
  const changed = el => el.dispatchEvent(new (doc.defaultView.Event)('change', {bubbles: true}));

  // ---- Progress panel: every step with its state, the reason for a stop, and Stop / Continue automation.
  let panel, soundLabel, stepBusy = false, lastStatus = '';
  // The panel's own layout, remembered in this browser: minimised, see-through, and where you dragged it.
  const PANEL_KEY = 'jobapp.automation.panel';
  const panelPrefs = () => { try { const v = JSON.parse(store.getItem(PANEL_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
  const savePanelPrefs = change => { try { store.setItem(PANEL_KEY, JSON.stringify({...panelPrefs(), ...change})); } catch {} };
  const win = doc.defaultView;
  // Keeps at least part of the panel on screen, so it can always be dragged back.
  function placePanel(x, y) {
    const w = panel.offsetWidth || 380, h = panel.offsetHeight || 60, vw = win.innerWidth || 1280, vh = win.innerHeight || 800;
    const left = Math.max(0, Math.min(Number(x) || 0, vw - Math.min(w, 120))), top = Math.max(0, Math.min(Number(y) || 0, vh - 40));
    Object.assign(panel.style, {left: left + 'px', top: top + 'px', right: 'auto', bottom: 'auto'});
    return {x: left, y: top};
  }
  function dockPanel() { Object.assign(panel.style, {left: 'auto', top: 'auto', right: '16px', bottom: '16px'}); }
  // See-through: faded until you point at it or tab into it; always solid when the run needs you.
  function applyOpacity() {
    if (!panel) return;
    const run = read(), needsYou = run?.status === 'stopped' && !run.pausedByYou;
    const active = panel.matches?.(':hover') || panel.contains?.(doc.activeElement);
    panel.style.opacity = panelPrefs().seeThrough && !needsYou && !active ? '0.35' : '1';
  }
  function attachDrag(bar) {
    bar.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.target.closest?.('button')) return;
      const rect = panel.getBoundingClientRect(), dx = event.clientX - rect.left, dy = event.clientY - rect.top;
      let moved = null;
      const move = e => { moved = placePanel(e.clientX - dx, e.clientY - dy); };
      const up = () => { doc.removeEventListener('pointermove', move); doc.removeEventListener('pointerup', up); if (moved) savePanelPrefs({x: moved.x, y: moved.y}); };
      doc.addEventListener('pointermove', move); doc.addEventListener('pointerup', up);
      event.preventDefault();
    });
    // Double-click the title bar: back to the bottom-right corner.
    bar.addEventListener('dblclick', event => { if (event.target.closest?.('button')) return; dockPanel(); savePanelPrefs({x: null, y: null}); });
  }
  // On another application's page (or another tab) only a small note with a link: the run is not this page's.
  let elsewhere;
  function renderElsewhere(run) {
    panel?.remove(); panel = null;
    if (!elsewhere) {
      elsewhere = doc.createElement('aside'); elsewhere.id = 'automation-elsewhere'; elsewhere.setAttribute('role', 'status');
      Object.assign(elsewhere.style, {position: 'fixed', right: '16px', bottom: '16px', zIndex: '2147483000', maxWidth: 'min(360px,92vw)', background: '#eff6ff',
        border: '1px solid #93c5fd', borderRadius: '999px', padding: '4px 12px', font: '12px/1.4 system-ui,sans-serif', color: '#1e3a8a'});
      doc.body.append(elsewhere);
    }
    const state = run.status === 'finished' ? 'finished' : run.status === 'stopped' ? 'stopped' : 'running';
    const text = doc.createElement('span');
    text.textContent = `Automation ${state}${run.jobTitle ? ' for ' + run.jobTitle : ''}` + (run.reviewId ? ' ' : ' in the tab where you started it.');
    const parts = [text];
    if (run.reviewId) {
      const link = doc.createElement('a'); link.href = '/applications/' + encodeURIComponent(run.reviewId); link.textContent = 'Open its application'; link.dataset.automationOpen = '';
      parts.push(link);
    }
    elsewhere.replaceChildren(...parts);
  }

  function render() {
    const run = read();
    if (!isLive(run, now()) && run?.status !== 'finished') { panel?.remove(); panel = null; elsewhere?.remove(); elsewhere = undefined; return; }
    if (!isRunPage(run, pageIds())) { renderElsewhere(run); return; }
    elsewhere?.remove(); elsewhere = undefined;
    if (!panel) {
      panel = doc.createElement('aside'); panel.id = 'automation-panel'; panel.setAttribute('role', 'region'); panel.setAttribute('aria-label', 'Automation progress');
      Object.assign(panel.style, {position: 'fixed', right: '16px', bottom: '16px', zIndex: '2147483000', width: 'min(380px,92vw)', maxHeight: '70vh', overflowY: 'auto',
        background: '#fff', border: '2px solid #1e40af', borderRadius: '10px', padding: '10px 12px', boxShadow: '0 6px 20px rgba(0,0,0,.2)', font: '13px/1.4 system-ui,sans-serif'});
      doc.body.append(panel);
      const saved = panelPrefs();
      if (Number.isFinite(saved.x) && Number.isFinite(saved.y)) placePanel(saved.x, saved.y);
      for (const ev of ['mouseenter', 'mouseleave', 'focusin', 'focusout']) panel.addEventListener(ev, () => setTimeout(applyOpacity, 0));
      win.addEventListener?.('resize', () => { const p = panelPrefs(); if (panel && Number.isFinite(p.x) && Number.isFinite(p.y)) placePanel(p.x, p.y); });
    }
    // A stop that needs you, or the end of the run, opens a minimised panel again.
    if (run.status !== lastStatus && (run.status === 'finished' || (run.status === 'stopped' && !run.pausedByYou)) && lastStatus) savePanelPrefs({minimised: false});
    lastStatus = run.status;
    const prefs = panelPrefs();
    const index = stepsFor(run).findIndex(s => s.id === run.step);
    const list = doc.createElement('ol'); list.style.margin = '6px 0'; list.style.paddingLeft = '20px';
    stepsFor(run).forEach((s, i) => {
      const li = doc.createElement('li'), state = run.done.includes(s.id) ? 'done' : s.id === run.step ? (run.status === 'stopped' ? 'stopped' : run.status === 'finished' ? 'done' : 'running') : i > index ? 'waiting' : 'skipped';
      li.dataset.automationStep = s.id; li.dataset.state = state;
      li.textContent = ({done: '✓ ', running: '▶ ', stopped: '■ ', waiting: '', skipped: '– '})[state] + s.label;
      if (state === 'running' || state === 'stopped') li.style.fontWeight = '600';
      if (state === 'done') li.style.color = '#166534';
      list.append(li);
    });
    // Paused while a step in this tab is still working: it finishes first, and Continue waits until it has.
    const pausing = run.status === 'stopped' && run.pausedByYou === true && stepBusy;
    const head = doc.createElement('strong'); head.textContent = run.status === 'finished' ? finishedText(run) : pausing ? 'Pausing: finishing ' + stepLabel(run.step) + '…' : run.status === 'stopped' ? (run.pausedByYou ? 'Automation paused' : 'Automation stopped') : 'Automation running';
    const message = doc.createElement('p'); message.dataset.automationMessage = ''; message.setAttribute('role', 'status'); message.style.margin = '4px 0';
    message.textContent = run.message || (run.status === 'running' ? 'Working on: ' + stepLabel(run.step) + '. Pause any time: this step finishes first.' : '');
    const cost = doc.createElement('p'); cost.style.margin = '4px 0'; cost.textContent = `Approved for paid steps: $${run.maxUsd.toFixed(2)} · estimated so far: $${run.spentUsd.toFixed(4)} · last update ${new Date(run.updatedAt || now()).toLocaleTimeString('en-GB')}`;
    // Title bar: drag to move; minimise and see-through buttons.
    const bar = doc.createElement('div'); bar.dataset.automationBar = '';
    Object.assign(bar.style, {display: 'flex', alignItems: 'center', gap: '6px', cursor: 'move', userSelect: 'none', touchAction: 'none'});
    bar.title = 'Drag to move. Double-click to put it back in the corner.';
    head.style.flex = '1';
    const barButton = (text, label, pressed, fn) => { const b = doc.createElement('button'); b.type = 'button'; b.textContent = text; b.setAttribute('aria-label', label); b.title = label;
      if (pressed !== null) b.setAttribute('aria-pressed', String(pressed)); b.style.cssText = 'padding:0 6px;min-width:26px;line-height:20px;cursor:pointer'; b.addEventListener('click', fn); return b; };
    const see = barButton('◐', 'See-through: fade the panel until you point at it', Boolean(prefs.seeThrough), () => { savePanelPrefs({seeThrough: !panelPrefs().seeThrough}); render(); });
    const min = barButton(prefs.minimised ? '▢' : '–', prefs.minimised ? 'Expand the automation panel' : 'Minimise the automation panel', null, () => { savePanelPrefs({minimised: !panelPrefs().minimised}); render(); });
    min.dataset.automationMinimise = '';
    // Minimised: one line with the state and the current step, so it hides almost nothing.
    let line = null;
    if (prefs.minimised && run.status !== 'finished') {
      line = doc.createElement('span'); line.dataset.automationSummary = ''; line.style.cssText = 'font-size:12px;color:#334155';
      line.textContent = 'Step ' + (index + 1) + ' of ' + stepsFor(run).length + ': ' + stepLabel(run.step);
    }
    bar.append(...[head, line, see, min].filter(Boolean));
    attachDrag(bar);
    panel.style.width = prefs.minimised ? 'auto' : 'min(380px,92vw)';
    panel.style.maxWidth = '92vw';
    if (prefs.minimised) {
      panel.replaceChildren(bar);
      applyOpacity();
      return;
    }
    const children = [bar, message, list, cost];
    if (run.warnings.length) { const w = doc.createElement('ul'); w.dataset.automationWarnings = ''; for (const t of run.warnings) { const li = doc.createElement('li'); li.textContent = t; w.append(li); } children.push(doc.createTextNode('To review:'), w); }
    const actions = doc.createElement('div'); actions.style.display = 'flex'; actions.style.gap = '6px'; actions.style.flexWrap = 'wrap';
    const button = (text, fn) => { const b = doc.createElement('button'); b.type = 'button'; b.textContent = text; b.addEventListener('click', fn); actions.append(b); return b; };
    if (run.status === 'running') { const p = button('Pause', () => write(pauseRun(read(), {now: now()}))); p.title = 'The step already running finishes, then the run waits so you can make changes. Continue automation carries on.'; }
    if (run.status === 'stopped') {
      // Continue after a step's own question answers it (acknowledged); after your Pause it simply carries on.
      const c = button('Continue automation', () => { const r = read(); write({...continueRun(r, {now: now()}), acknowledged: r.pausedByYou ? r.acknowledged : r.step}); go(); });
      if (pausing) { c.disabled = true; c.title = 'Waiting for ' + stepLabel(run.step) + ' to finish.'; }
      button('End automation', () => write(null));
    }
    if (run.status === 'finished') button('Close', () => write(null));
    const report = () => diagnosticsReport(read(), {page: doc.defaultView.location.pathname, userAgent: doc.defaultView.navigator.userAgent});
    const copy = button('Copy diagnostics', async () => {
      try { await doc.defaultView.navigator.clipboard.writeText(report()); copy.textContent = 'Diagnostics copied'; }
      catch { const area = doc.createElement('textarea'); area.value = report(); area.rows = 8; area.style.width = '100%'; area.readOnly = true; panel.append(area); area.select(); }
    });
    copy.dataset.automationDiagnostics = '';
    // Sound for completed steps: remembered in this browser; the change itself makes no sound.
    // Built once and moved into each render, so an open list is not rebuilt while the run updates.
    if (!soundLabel) {
      soundLabel = doc.createElement('label'); soundLabel.style.display = 'flex'; soundLabel.style.gap = '4px'; soundLabel.style.alignItems = 'center'; soundLabel.textContent = 'Sound ';
      const select = doc.createElement('select'); select.dataset.automationSound = ''; select.setAttribute('aria-label', 'Sound when a step completes');
      for (const [value, text] of SOUND_CHOICES) { const o = doc.createElement('option'); o.value = value; o.textContent = text; select.append(o); }
      select.value = readSoundChoice(store); select.addEventListener('change', () => saveSoundChoice(store, select.value));
      soundLabel.append(select);
    }
    actions.append(soundLabel);
    children.push(actions);
    if (run.log?.length) {
      const what = doc.createElement('details'); what.dataset.automationLog = '';
      const sum = doc.createElement('summary'); sum.textContent = 'What happened (latest ' + Math.min(8, run.log.length) + ')';
      const ul = doc.createElement('ul'); ul.style.paddingLeft = '18px';
      for (const e of run.log.slice(-8)) { const li = doc.createElement('li'); li.textContent = new Date(e.t).toLocaleTimeString('en-GB') + ' ' + e.kind + ': ' + e.text; ul.append(li); }
      what.append(sum, ul); children.push(what);
    }
    panel.replaceChildren(...children);
    applyOpacity();
  }

  // ---- The Automate button on the application form.
  function attachStart() {
    const f = form(); if (!f || f.dataset.automationAttached) return; f.dataset.automationAttached = 'true';
    const actions = f.querySelector('.form-actions'); if (!actions) return;
    const automate = doc.createElement('button'); automate.type = 'button'; automate.textContent = 'Automate'; automate.dataset.automate = '';
    automate.title = 'Prepare and generate this application, polish the letter, find contacts and create Gmail drafts. Stops before sending.';
    // The spending limit sits beside the button: set it, press Automate, and the run starts (no extra prompt).
    const box = doc.createElement('span'); box.dataset.automationApproval = ''; box.className = 'automation-inline';
    box.style.cssText = 'display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap';
    const limit = doc.createElement('input'); limit.type = 'number'; limit.min = '0'; limit.max = '5'; limit.step = '0.01'; limit.id = 'automation-limit'; limit.style.width = '5.5em';
    try { limit.value = store.getItem(DEFAULT_LIMIT_KEY) || '0.10'; } catch { limit.value = '0.10'; }
    const label = doc.createElement('label'); label.htmlFor = 'automation-limit'; label.textContent = 'Spend limit (USD):';
    limit.title = 'Paid step: Polish cover letter, using the model and estimate shown on the application page. If an estimate is above this amount, automation stops and nothing more is spent. Nothing is sent: it ends with Gmail drafts for you to review.';
    label.title = limit.title;
    const start = automate; start.dataset.automationStart = '';
    const status = doc.createElement('p'); status.setAttribute('role', 'status'); status.dataset.automationStartStatus = '';
    // CVs are yours to choose by default: the run uses the evidence CV and role codes on the form. Tick to let it choose.
    const autoCv = doc.createElement('input'); autoCv.type = 'checkbox'; autoCv.id = 'automation-auto-cv'; autoCv.checked = false;
    const autoCvLabel = doc.createElement('label'); autoCvLabel.htmlFor = 'automation-auto-cv'; autoCvLabel.textContent = 'Choose CVs automatically';
    autoCvLabel.title = autoCv.title = 'Unticked (default): automation uses the CV for evidence and attachment, and the role codes, that you chose on this form. Ticked: automation compares your CVs with the advert and chooses them.';
    box.append(label, limit, autoCv, autoCvLabel, automate);
    actions.append(box); actions.after(status);
    start.addEventListener('click', async () => {
      const jobImportId = f.elements.namedItem('jobImportId')?.value || '';
      if (!jobImportId || f.dataset.pendingReviewedAdvert) { status.textContent = 'Choose an imported advert first, and wait until its details are applied to the form.'; return; }
      try {
        // A recruiter's emailed advert (internal link on recruiter-email.invalid): the recruiter is the contact, no LinkedIn search.
        let emailAdvert = false; try { emailAdvert = new URL(f.elements.namedItem('jobAdvertLink')?.value || '').hostname === 'recruiter-email.invalid'; } catch {}
        const run = {...startRun({jobImportId, jobTitle: f.elements.namedItem('jobTitle')?.value || '', maxUsd: limit.value, sendQueue: await sendQueueOn(), now: now()}), emailAdvert, autoCv: autoCv.checked === true};
        try { store.setItem(DEFAULT_LIMIT_KEY, String(limit.value)); } catch {}
        status.textContent = ''; write(run); go();
      } catch (e) { status.textContent = e.message; }
    });
  }

  // Puts the evidence CV in the form and waits until its statements are loaded, then finishes Prepare.
  async function loadEvidence(run, f, evidenceCv, who) {
    const cv = doc.getElementById('achievement-cv');
    if (!cv) return stop('The evidence CV choice is not on this page.');
    // Loaded means the form holds this CV's code and source hash. When the box already shows the CV (the form remembers
    // your last choice) a change event does nothing and Load achievements can be disabled, so it is chosen again.
    const code = f.elements.namedItem('achievementCvRoleCode'), hash = f.elements.namedItem('achievementSourceHash');
    const loaded = () => code?.value === evidenceCv && Boolean(hash?.value) && Boolean(doc.querySelector('#achievement-options input[type="checkbox"], #achievement-options p'));
    write({...read(), message: 'Loading the evidence statements from ' + evidenceCv + '…'});
    if (cv.value !== evidenceCv) { cv.value = evidenceCv; changed(cv); note('info', 'Evidence CV set to ' + evidenceCv); }
    else if (!loaded()) { cv.value = ''; changed(cv); cv.value = evidenceCv; changed(cv); note('info', 'Evidence CV already chosen; loading its statements'); }
    else note('info', 'Evidence CV already loaded');
    const ready = await until(loaded, 30000);
    if (!ready) return stop(who + ' (' + evidenceCv + ') did not finish loading its evidence: ' + (doc.getElementById('achievement-status')?.textContent || 'no message') + ' Check the CV, then Continue automation.');
    note('info', (doc.getElementById('achievement-status')?.textContent || '').slice(0, 120));
    const poster = f.elements.namedItem('importJobPosters');
    if (poster && !poster.disabled) poster.checked = true;
    return done(run, 'prepare');
  }

  // ---- Steps. Each returns nothing when done (the run moves on) and stops the run itself when it needs you.
  const steps = {
    approve: run => approveStep({doc, run, reviewId: reviewId(), stop}), // background send queue only (automation-send-queue.js)
    async prepare(run) {
      const f = form(); if (!f) return stop('The application form is not on this page.');
      const jd = f.elements.namedItem('jobDescriptionText')?.value || '';
      if (run.autoCv !== true) {
        // Your choice: keep the CV and role codes on the form exactly as you set them, and only make sure its evidence is loaded.
        const cv = doc.getElementById('achievement-cv');
        if (!cv) return stop('The evidence CV choice is not on this page.');
        if (!cv.value) return ask('choose the CV for evidence and attachment (and tick its role codes) on the form. To let automation choose, End automation, tick "Choose CVs automatically" and press Automate again.', cv);
        const ticked = [...(doc.getElementById('preferred-role-list')?.querySelectorAll('input[type="checkbox"]:checked') || [])].map(b => b.value);
        note('info', 'Your choice: evidence CV ' + cv.value + '; role codes ' + (ticked.join(', ') || 'none ticked'));
        return loadEvidence(run, f, cv.value, 'Your chosen CV');
      }
      if (!jd.trim()) return stop('The advert has no job description, so the CV cannot be chosen.');
      const {roles} = await api('/api/preparation/options');
      const scores = [];
      const usable = (roles || []).filter(r => r.hasDocument !== false);
      note('info', usable.length + ' CV(s) to compare' + ((roles || []).length > usable.length ? ' (' + ((roles || []).length - usable.length) + ' without a document skipped)' : ''));
      for (const [i, role] of usable.entries()) {
        write({...read(), message: 'Reading CV ' + (i + 1) + ' of ' + usable.length + ' (' + role.roleCode + ') to choose the best match…'});
        const t0 = now();
        try { const {catalogue} = await api('/api/preparation/achievements', {roleCode: role.roleCode, jobDescriptionText: jd}); const rel = (catalogue.candidates || []).map(c => c.relevance || 0); scores.push({roleCode: role.roleCode, relevance: rel}); note('info', role.roleCode + ': ' + rel.length + ' statement(s) read in ' + (now() - t0) + 'ms'); }
        catch (e) { note('warning', role.roleCode + ' could not be read: ' + e.message); }
      }
      // The evidence CV is the one the review page ranks first by ATS score (among CVs with evidence statements).
      const value = name => f.elements.namedItem(name)?.value || '';
      let ats = null;
      try { ats = (await api('/api/preparation/cv-ranking', {jobDescriptionText: jd, jobTitle: value('jobTitle'), organisationName: value('organisationName'), location: value('jobLocation')})).ranked; note('info', 'ATS ranking: ' + (ats || []).slice(0, 4).map(r => r.roleCode + '=' + r.score).join(', ')); }
      catch (e) { note('warning', 'ATS ranking unavailable (' + e.message + '); choosing by evidence match instead'); }
      const choice = chooseCvs(scores, {ats});
      note('info', 'Chosen: evidence CV ' + (choice.evidenceCv || 'none') + '; role codes ' + (choice.roleCodes.join(', ') || 'none') + '; top scores ' + choice.ranked.slice(0, 4).map(r => r.roleCode + '=' + r.score).join(', ') + (choice.basis === 'ats' ? '; chosen by highest ATS score (' + choice.atsScore + ')' : choice.basis === 'evidence' ? '; chosen by best evidence match' : ''));
      if (!choice.evidenceCv) return stop('No CV matches this advert well enough to choose one. Choose the role codes and CV yourself, then Continue automation.');
      const list = doc.getElementById('preferred-role-list');
      for (const box of list?.querySelectorAll('input[type="checkbox"]') || []) { const want = choice.roleCodes.includes(box.value); if (box.checked !== want) { box.checked = want; changed(box); } }
      return loadEvidence(run, f, choice.evidenceCv, 'The chosen CV');
    },
    async generate(run) {
      const f = form();
      if (f) {
        // Back on the form after a submit means it did not generate (for example a field needs attention): never submit twice.
        if (run.generateSubmittedAt) return stop('Generate application did not complete. Check the form, then press Generate application yourself, or End automation.');
        const submit = f.querySelector('button[type="submit"]');
        write({...read(), generateSubmittedAt: now(), message: 'Generating the application. This page will reload.'});
        // Generating can take well over 15 seconds (organisation research), so judge the submit itself: once the browser sends the form, the next page carries on.
        let sent = null; const onSubmit = e => win.setTimeout(() => { sent = !e.defaultPrevented; }, 0); doc.addEventListener('submit', onSubmit); f.requestSubmit(submit);
        await until(() => sent !== null, 15000); doc.removeEventListener('submit', onSubmit); if (sent) return 'navigating';
        if (doc.getElementById('application-form') === f) { const bad = f.querySelector(':invalid'); if (bad) { write({...read(), generateSubmittedAt: 0}); return stop('Generate application did not start: ' + ((bad.labels?.[0]?.textContent || bad.name || 'a field').replace(/\s+/g, ' ').trim().slice(0, 80)) + ' needs attention (' + bad.validationMessage + '). Fix it, then Continue automation.'); } const why = [doc.getElementById('achievement-status')?.textContent, f.querySelector('.stored-advert-pending-notice:not([hidden])')?.textContent].filter(Boolean).join(' '); write({...read(), generateSubmittedAt: 0}); return stop('Generate application did not start. ' + (why ? 'The form says: ' + why.slice(0, 200) + ' ' : '') + 'Check the form, then Continue automation.'); }
        return 'navigating';
      }
      if (!reviewId()) return stop('The application page did not load after Generate application.');
      write({...read(), reviewId: reviewId()});
      return done(read(), 'generate');
    },
    async repeat(run) {
      const role = roleNeeded();
      if (role) return ask(ROLE_REASON, role);
      if (run.acknowledged === 'repeat') return done(run, 'repeat');
      const d = await api('/api/reviews/' + encodeURIComponent(reviewId()) + '/repeats');
      if (d.repeats?.length) return ask('this looks like a role you saved before (see the highlighted warning). To apply anyway, carry on; otherwise click End automation.', $('#repeat-application-warning'));
      return done(run, 'repeat');
    },
    async contacts(run) {
      if (run.emailAdvert) return skip(run, 'contacts', 'Recruiter email advert: the recruiter from the email is the contact, so no LinkedIn search was run.');
      // Only the company People tab: the global LinkedIn people search also finds people who merely mention the organisation.
      // That button stays on the page for you to use yourself.
      const buttons = [...doc.querySelectorAll('[data-open-search-tabs]')].filter(b => /Company People/i.test(b.dataset.openSearchTabsTitle || b.textContent));
      const titleAsName = $('[data-organisation-is-job-title]');
      if (!buttons.length && titleAsName && run.acknowledged !== 'contacts') return ask('the Organisation name is the same as the job title, so the company People tab cannot be found. Correct the organisation name and add its LinkedIn company URL in the form, then generate again; or carry on with only the job poster.', titleAsName);
      if (!buttons.length) return skip(run, 'contacts', 'No company People tab for this organisation; only the job poster is used.');
      // The tabs open once per run: Continue automation, a timeout or a page reload waits for contacts without reopening them.
      // When the browser blocked them (pop-ups not allowed, often after the page reloaded), Continue automation opens the rest:
      // that click is yours, so the browser lets the tabs open.
      if (run.contactTabsBlocked || (run.acknowledged !== 'contacts' && !run.contactTabsOpenedAt)) {
        for (const box of doc.querySelectorAll('[data-auto-import-tabs]')) if (!box.checked) { box.checked = true; changed(box); }
        // A run resuming on page load can get here before review-page.js connects the buttons; a click then opens nothing.
        if (!await until(() => buttons.every(b => b.dataset.tabsAttached === 'true'), 10000)) return stop('The LinkedIn tab buttons were not ready on this page, so no tab was opened. Reload the page, then click Continue automation.');
        write({...read(), contactTabsOpenedAt: now(), contactTabsBlocked: false});
        for (const b of buttons) b.click();
        const blocked = buttons.filter(b => b.dataset.openSearchTabsBlocked === 'true');
        if (blocked.length) {
          write({...read(), contactTabsBlocked: true});
          return stop('The browser blocked the LinkedIn tabs (pop-ups are not allowed for this site), so no contacts can arrive. Click Continue automation to open them, or allow pop-ups for this site in the address bar so they open on their own next time.');
        }
      }
      const tabsOpened = buttons.reduce((n, b) => { try { return n + JSON.parse(b.dataset.openSearchTabs || '[]').length; } catch { return n; } }, 0);
      // What the bridge sent since the tabs opened against what this application shows (see contactImportGaps).
      const checkGaps = async () => {
        try {
          const c = await api('/api/recruiter-contacts/import-check?reviewId=' + encodeURIComponent(reviewId()) + '&since=' + encodeURIComponent(read()?.contactTabsOpenedAt || 0));
          const g = contactImportGaps({receipts: c.receipts, tabsOpened, expectedDomain: c.expectedDomain, shown: c.shown});
          note('info', `Contact check: bridge sent ${g.sent} from ${g.tabsSent} of ${tabsOpened} tab(s); ${g.received} for this organisation; ${g.shown} shown.`);
          return g;
        } catch (e) { note('info', 'Contact check unavailable: ' + (e?.message || e)); return null; }
      };
      const finish = (gaps, extra = []) => {
        const warning = [...extra, ...(gaps?.notes || [])].join(' ');
        write(completeStep(read(), 'contacts', {now: now(), warning}));
        try { doc.defaultView.focus(); } catch {}
        doc.querySelector('.refresh-imported-contacts-button')?.click();
        return wait(1500).then(() => 'next');
      };
      // You chose Continue after the contact check asked: check once more, then carry on with what is here.
      if (run.contactGapAsked && run.acknowledged === 'contacts') { const g = await checkGaps(); return finish(g, g?.problems || []); }
      const startedAt = now(), counts = [], mine = generation;
      write({...read(), message: 'LinkedIn tabs are open. Waiting for the contact bridge to import contacts (up to 2 minutes)…'});
      for (;;) {
        if (!isWorking(read()) || generation !== mine) return 'stopped';
        try { const d = await api('/api/recruiter-contacts/linking?reviewId=' + encodeURIComponent(reviewId())); counts.push((d.linked || d.linkedContacts || []).length + (d.unlinked || d.unlinkedContacts || d.contacts || []).length); } catch { counts.push(counts.at(-1) || 0); }
        const s = contactsSettled(counts, startedAt, now());
        if (s.settled) {
          const total = counts.at(-1) || 0;
          // Checked even when nothing arrived: contacts filed under another email domain show here as none at all.
          const gaps = await checkGaps();
          if (s.timedOut && !total && !gaps?.problems.some(p => /email domain/i.test(p))) {
            write(skipStep(read(), 'contacts', 'No organisation contacts arrived from the LinkedIn tabs within 2 minutes. The contact bridge imports only while a tab is visible, so look at each LinkedIn tab (and check the bridge is on); contacts that arrive later are still queued.', {now: now()}));
            try { doc.defaultView.focus(); } catch {} // back to this tab once the LinkedIn tabs are done
            doc.querySelector('.refresh-imported-contacts-button')?.click();
            await wait(1500);
            return 'next';
          }
          if (gaps?.problems.length) {
            write({...read(), contactGapAsked: true});
            try { doc.defaultView.focus(); } catch {}
            doc.querySelector('.refresh-imported-contacts-button')?.click();
            return ask('the contacts look incomplete. ' + gaps.problems.join(' ') + ' Fix that, or carry on with the contacts already here.', doc.querySelector('.refresh-imported-contacts-button')?.closest('section, details') || null);
          }
          return finish(gaps);
        }
        await wait(5000);
      }
    },
    async scenarios(run) {
      const only = await until(() => [...doc.querySelectorAll('[data-scenario-picker] button')].find(b => b.textContent.trim() === 'Tick suggested only'), 20000);
      if (!only) return skip(run, 'scenarios', 'No suggested scenarios for this advert; the letter uses your CV evidence.');
      only.click();
      const settled = await until(() => (only.closest('form')?.dataset.scenarioSelectionState || 'ready') !== 'loading', 20000);
      if (!settled) return stop('The scenario selection is still loading. Wait a moment, then Continue automation.');
      return done(read(), 'scenarios');
    },
    async polish(run) {
      const role = roleNeeded();
      if (role) return ask(ROLE_REASON, role);
      const f = $('form[action="/cover-letter-refinement"]');
      if (!f) return stop('Polish cover letter is not available on this page.');
      chooseLetterTone(f);
      const r = await fetchImpl('/cover-letter-refinement/estimate', {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams(new FormData(f)).toString()});
      const est = await r.json();
      if (r.status === 409 && /APPLICATION_ROLE_CONFIRMATION_REQUIRED|Confirm the application role/i.test((est.code || '') + ' ' + (est.error || ''))) return ask(ROLE_REASON, roleNeeded() || $('details.application-role-title-review'));
      if (!r.ok || !est.ok) return stop((est.error || 'The polishing cost estimate failed.') + ' Nothing was spent.');
      const select = f.querySelector('[name="polishingModel"]'), chosen = select?.dataset.selectionExplicit === 'true' ? select.value : est.recommendedModel;
      const model = (est.models || []).find(m => m.id === chosen) || (est.models || []).find(m => m.id === select?.value);
      const allowed = costAllowed(read(), model?.estimatedTokenCostUsd);
      if (!allowed.ok) return stop(allowed.reason + ' Polish by hand, or raise the amount with a new run.');
      if (!(await saveIfUnsaved())) return stop('The letter has unsaved changes that did not save. Save the application, then Continue automation.');
      const button = f.querySelector('button[type="submit"]');
      // The page checks the cost itself (on load and after the scenario ticks); a Polish click during that check is refused.
      if (!(await until(() => !button.disabled, 30000))) return stop('The page is still checking the polishing cost. Wait a moment, then Continue automation.');
      await wait(400);
      if (!(await until(() => !button.disabled, 30000))) return stop('The page is still checking the polishing cost. Wait a moment, then Continue automation.');
      const before = read();
      write(completeStep(read(), 'polish', {now: now(), spentUsd: model.estimatedTokenCostUsd}));
      write({...read(), message: 'Polishing with ' + (model.label || model.id) + '. This can take up to a minute; the page will reload.'});
      f.requestSubmit(button);
      const beside = () => f.querySelector('[data-polishing-run-summary]')?.textContent || '';
      const started = await until(() => /^Polishing with/.test(beside()) ? 'started' : /Still checking|No polishing call was made|Cancelled/.test(beside()) ? 'refused' : '', 30000, 250);
      if (started === 'started') return 'navigating';
      write({...read(), step: 'polish', done: before.done, spentUsd: before.spentUsd, status: 'running'});
      note('warning', 'Polish was not started by the page: ' + (beside() || 'no response within 30s'));
      return stop('Polishing did not start: ' + (beside().replace(/\s+/g, ' ').trim().slice(0, 200) || 'the page did not respond.') + ' Nothing was spent. Continue automation to try the Polish click again.');
    },
    async apply(run) {
      const f = await until(() => doc.getElementById('apply-refinement-form'), 5000);
      if (!f) return stop($('[data-rejected-quality-proposal]') ? 'The polished letter was over the length limit and was not applied. Review it on this page, then Continue automation.' : 'Polishing did not return a proposal to use. Check the message on this page, then Continue automation.');
      if (f.dataset.overLength === 'true' && run.acknowledged !== 'apply') return ask('the polished letter is over the word limit. Check its length and shorten it on this page if you want to. To use it, carry on.', doc.getElementById('proposed-cover-letter'));
      if (!(await saveIfUnsaved())) return stop('The letter has unsaved changes that did not save. Save the application, then Continue automation.');
      write(completeStep(read(), 'apply', {now: now()}));
      f.requestSubmit(f.querySelector('button[type="submit"]'));
      return 'navigating';
    },
    async keywords(run) {
      const b = await until(() => $('[data-keyword-check]'), 10000);
      if (!b) return skip(run, 'keywords', 'The Keywords check was not available.');
      b.click();
      const panelEl = () => doc.querySelector('[data-keyword-panel]');
      const finished = await until(() => { const t = panelEl()?.textContent || ''; return t && !/Reading what the advert asks for/.test(t) ? t : null; }, 90000, 1000);
      if (!finished) return stop('The Keywords check did not finish. Run it yourself, then Continue automation.');
      return done(read(), 'keywords', {warning: 'Check the Keywords list for essential requirements the letter does not mention.'});
    },
    async save(run) {
      const b = [...doc.querySelectorAll('.application-save-bar button')].find(x => /^Save application$/i.test(x.textContent.trim()));
      if (!b) return stop('Save application is not on this page.');
      b.click();
      const status = () => b.closest('.application-save-bar')?.querySelector('[role="status"]')?.textContent || '';
      // Nothing to save leaves the status as it was; a save in progress, unsaved edits or an error are not done.
      await wait(300);
      const ok = await until(() => !b.disabled && !/Saving application|Unsaved|Local edits remain/.test(status()), 20000);
      if (!ok) return stop('Saving did not confirm. Save the application yourself, then Continue automation.');
      return done(read(), 'save');
    },
    async queue(run) {
      // tickAll: every row with an email (contacts linked to this application). Otherwise only the page's own ticks are kept.
      const pick = (body, tickAll = true) => { let n = 0; for (const tr of body?.rows || []) { const box = tr.querySelector('[type="checkbox"]'), email = tr.querySelector('.candidate-email')?.value || ''; if (!box) continue; const want = /@/.test(email) && (tickAll || box.checked); if (box.checked !== want) { box.checked = want; changed(box); } if (want) n++; } return n; };
      const refresh = $('.refresh-imported-contacts-button');
      if (refresh) {
        write({...read(), message: 'Refreshing contacts…'});
        refresh.click(); await wait(500);
        await until(() => !refresh.disabled, 30000); await wait(1000);
      }
      let queued = 0;
      // New contacts from the LinkedIn tabs are in the available table; the page ticks decision-makers and recruiters for you.
      const linkForm = $('form[action="/recruiter-contacts/link"]'), linkButton = linkForm?.querySelector('[type="submit"]');
      const available = [...($('.available-imported-contacts-body')?.rows || [])].filter(tr => tr.querySelector('[type="checkbox"]')?.checked);
      if (linkButton && available.length) {
        for (const tr of available) { const box = tr.querySelector('[type="checkbox"]'); if (!/@/.test(tr.querySelector('.candidate-email')?.value || '')) { box.checked = false; changed(box); } }
        if (available.some(tr => tr.querySelector('[type="checkbox"]').checked)) {
          const status = () => linkForm.parentElement?.querySelector('.simple-contact-status')?.textContent || '';
          write({...read(), message: 'Linking selected contacts and adding them to the queue…'});
          linkForm.requestSubmit(linkButton); queued++;
          await wait(500);
          await until(() => !linkButton.disabled && !/^Saving/.test(status()), 60000);
          note('info', 'Link and add selected to queue: ' + status().slice(0, 200));
          await wait(1000);
        }
      } else note('info', 'No ticked contacts in the available table to link.');
      const linked = $('.linked-imported-contacts-body'), organisation = $('.organisation-contact-summary-body');
      const press = async (button, body, tickAll) => {
        if (!button || !pick(body, tickAll)) return;
        const status = (body.closest('section')?.querySelector('.organisation-contact-status')) || null;
        button.click(); queued++;
        await until(() => !button.disabled && !/Saving/.test(status?.textContent || ''), 30000);
      };
      await press([...doc.querySelectorAll('.linked-contact-actions button')].find(b => b.textContent.trim() === 'Queue selected linked contacts'), linked);
      // Organisation contacts can be dozens of company people with guessed addresses: only those the page ticked are queued.
      await press($('[data-org-queue]'), organisation, false);
      if (!queued) return stop(run.warnings?.some(w => /No organisation contacts arrived/.test(w))
        ? 'No contact with an email address to queue yet. If the LinkedIn tabs are still open, look at each one for a few seconds: the contact bridge only imports while a tab is visible. Then Continue automation.'
        : 'No contact with an email address to queue. Add or check a contact email on this page, then Continue automation.');
      return done(read(), 'queue');
    },
    async draft(run) {
      if (run.draftQueue) return queueDraftsStep({run, reviewId: reviewId(), api, stop, ask, done, limit: DRAFT_LIMIT}); // background drafting
      const all = await until(() => $('.queue-select-all'), 15000);
      const draft = $('[data-queue-action="draft-direct"]');
      if (!all || !draft) return stop('The outreach queue is not on this page.');
      try { draft.closest('section')?.scrollIntoView({block: 'start'}); } catch {}
      const rows = section => section?.querySelectorAll('.outreach-queue-checkbox').length || 0;
      const queueSection = draft.closest('section');
      const section = queueSection;
      const statusText = () => (section?.querySelector('.outreach-queue-status') || section?.querySelector('[role="status"]'))?.textContent || '';
      // While a Send batch (or a Draft you started) runs, the queue disables its buttons and ignores a Draft click: say so rather than wait on it.
      if (draft.disabled) return stop('The outreach queue is busy (' + (statusText().replace(/\s+/g, ' ').trim().slice(0, 200) || 'another queue action is running') + '). Wait until it finishes and check Batch results, then Continue automation. The automation sent nothing.');
      // Rows already drafted or sent (for example, drafting carried on after a stop) need nothing more from this step.
      let state = null;
      try { state = queueDraftState((await api('/api/outreach-queue?reviewId=' + encodeURIComponent(reviewId()))).items); } catch (e) { note('warning', 'Queue rows could not be read (' + e.message + '); drafting the rows on this page'); }
      if (state && state.toDraft === 0) {
        if (state.drafted + state.sent === 0) return stop('No queue row of this application is waiting for a Gmail draft. Check the outreach queue, then Continue automation. The automation sent nothing.');
        note('info', 'Nothing left to draft: ' + state.drafted + ' row(s) have a Gmail draft, ' + state.sent + ' sent');
        return done(read(), 'draft', {warning: state.drafted ? 'Review each Gmail draft (recipient, subject, CV) before sending; the automation never sends.' : ''});
      }
      const waiting = state ? state.toDraft : rows(queueSection);
      if (waiting > DRAFT_LIMIT && run.acknowledged !== 'draft') return ask('the outreach queue for this application has ' + waiting + ' rows to draft, more than ' + DRAFT_LIMIT + '. Remove the rows you do not want (or tick only the ones to draft and click Draft yourself). To draft every row on this page, carry on.', queueSection);
      if (!all.checked) { all.checked = true; changed(all); }
      await wait(300);
      draft.click();
      await until(() => /Creating draft/.test(statusText()), 5000);
      // Each Gmail draft can take half a minute, so there is no fixed total: the step waits while the queue reports
      // progress ("Creating draft 5 of 22") and stops only when nothing has moved for DRAFT_STALL_MS.
      let last = statusText(), movedAt = now();
      const finished = await until(() => {
        const t = statusText();
        if (t !== last) { last = t; movedAt = now(); }
        if (!/Creating draft/.test(t) && !draft.disabled) return 'finished';
        return now() - movedAt > DRAFT_STALL_MS ? 'stalled' : null;
      }, STEP_LIMIT_MS.draft - 60000, 1000);
      if (finished !== 'finished') return stop('Gmail drafts are still being created (' + (statusText().replace(/\s+/g, ' ').trim().slice(0, 120) || 'no progress shown') + '), with no progress for ' + Math.round(DRAFT_STALL_MS / 60000) + ' minutes. Check the outreach queue; when it has finished, Continue automation. Nothing was sent.');
      const outcome = draftOutcome(statusText());
      if (outcome.kind !== 'done') return stop(outcome.text);
      // Complete only once every queue row of this application has its Gmail draft (or was already sent).
      let after = null;
      try { after = queueDraftState((await api('/api/outreach-queue?reviewId=' + encodeURIComponent(reviewId()))).items); } catch (e) { note('warning', 'Queue rows could not be re-read (' + e.message + ')'); }
      if (after && after.toDraft > 0) return stop(after.toDraft + ' queue row(s) of this application still have no Gmail draft. Check the outreach queue (Draft them, or remove the rows you do not want), then Continue automation. Nothing was sent.');
      return done(read(), 'draft', {warning: 'Review each Gmail draft (recipient, subject, CV) before sending; the automation never sends.'});
    }
  };
  const stop = reason => { if (!read()) return 'ended'; write(logEvent(stopRun(read(), reason, {now: now()}), {kind: 'stop', text: reason}, now())); return 'stopped'; };
  // A decision only you can make: stop, open and point at the control, and say what to do. Continue automation resumes.
  const ask = (reason, el) => {
    if (el) { if (el.tagName === 'DETAILS') el.open = true; el.style.outline = '3px solid #d97706'; el.style.outlineOffset = '4px'; try { el.scrollIntoView({block: 'center'}); } catch {} }
    return stop('Your decision is needed: ' + reason + ' Then click Continue automation.');
  };
  const roleNeeded = () => [...doc.querySelectorAll('details.application-role-title-review')].find(d => /confirmation required/i.test(d.querySelector('summary')?.textContent || ''));
  const ROLE_REASON = 'the saved job title and the advert title differ. Choose the title to use and click Confirm application role (highlighted on this page).';
  // The part of the page each step works on: it is scrolled into view and its heading takes keyboard focus,
  // so you can follow the run without moving the cursor. Input fields and the letter editor are never focused.
  const STEP_AREA = {
    prepare: ['#preferred-role-list', '#achievement-cv'], generate: ['.form-actions'], repeat: ['#repeat-application-warning'],
    contacts: ['[data-open-search-tabs]'], scenarios: ['[data-scenario-picker]'], polish: ['form[action="/cover-letter-refinement"]'],
    apply: ['#apply-refinement-form', '#proposed-cover-letter'], keywords: ['[data-keyword-check]'], save: ['#cover-letter-draft'],
    queue: ['.available-imported-contacts-body', '.linked-imported-contacts-body'], draft: ['.queue-select-all'], approve: ['[data-send-queue-panel]', '.queue-select-all'], review: ['.queue-select-all']
  };
  const showStep = id => {
    const el = (STEP_AREA[id] || []).map(sel => doc.querySelector(sel)).find(Boolean); if (!el) return;
    const area = el.closest('section, details, fieldset, .panel') || el;
    const heading = area.querySelector('h2, h3, legend, summary') || area;
    try { area.scrollIntoView({block: 'start', behavior: 'smooth'}); } catch {}
    if (!/^(INPUT|TEXTAREA|SELECT)$/.test(heading.tagName) && !heading.isContentEditable) {
      if (!heading.hasAttribute('tabindex') && !/^(SUMMARY|A|BUTTON)$/.test(heading.tagName)) heading.setAttribute('tabindex', '-1');
      try { heading.focus({preventScroll: true}); } catch {}
    }
  };
  const done = (run, id, options = {}) => { if (!read()) return 'ended'; write(completeStep(read(), id, {now: now(), ...options})); return 'next'; };
  const skip = (run, id, reason) => { if (!read()) return 'ended'; write(skipStep(read(), id, reason, {now: now()})); return 'next'; };

  // Each go() has its own generation; Continue automation starts a new one and any older loop ends at its next check.
  let generation = 0;
  // Drafting takes about 10 seconds a row, so a long queue needs time: the draft step waits up to 30 minutes.
  const STEP_LIMIT_MS = {prepare: 120000, contacts: 180000, keywords: 120000, draft: 3600000};
  async function go() {
    const mine = ++generation;
    {
      for (;;) {
        const run = read();
        if (mine !== generation || !isLive(run, now()) || run.status !== 'running') break;
        if (!isRunPage(run, pageIds())) break; // another application's page, or another tab: leave it alone
        const step = steps[run.step]; if (!step) break;
        write(logEvent({...run, message: ''}, {kind: 'start', text: stepLabel(run.step)}, now()));
        showStep(run.step);
        const began = now();
        let outcome;
        stepBusy = true;
        try { outcome = await withTimeout(step(run), STEP_LIMIT_MS[run.step] || 60000, 'This step took longer than expected.'); }
        catch (e) { note('error', (e?.message || String(e)) + (e?.stack ? ' | ' + String(e.stack).split('\n').slice(1, 3).join(' ') : '')); outcome = mine === generation ? stop(e.message + ' Nothing was retried; Continue automation tries this step once more when you are ready.') : 'stopped'; }
        finally { stepBusy = false; try { render(); } catch {} }
        note('end', run.step + ' → ' + outcome + ' after ' + Math.round((now() - began) / 1000) + 's');
        if (outcome !== 'next') break;
      }
    }
  }

  // Once you have sent the drafts of a finished run, announce the result and end the automation.
  // A Send batch, a finished background send or a confirmed schedule ends it at once. One email sent from its own
  // row, or emails sent from another tab, end it once no queue row of the application is still waiting.
  function attachSentAnnouncement() {
    if (doc.__automationSentListener) return; doc.__automationSentListener = true;
    // Sending ends a run that has reached its drafts: finished, or waiting at the draft step (for example stopped
    // there, or paused) when you sent the emails yourself. A run still on an earlier step keeps going.
    const finishedHere = () => { const run = read(); return run && (run.status === 'finished' || run.step === 'draft' || run.step === 'approve') && !(run.reviewId && reviewId() && run.reviewId !== reviewId()) ? run : null; };
    const end = detail => { try { cues.play(sentCue(detail)); } catch {} write(null); };
    let checking = false;
    async function checkQueue() {
      const run = finishedHere(), id = run && (run.reviewId || reviewId());
      if (!id || checking) return;
      checking = true;
      try { const {items} = await api('/api/outreach-queue?reviewId=' + encodeURIComponent(id)); const s = sendingSettled(items); if (s.settled && finishedHere()) end({sent: s.sent}); }
      catch { /* a local read only; the run simply stays finished */ }
      finally { checking = false; }
    }
    doc.addEventListener('nmp-emails-sent', event => {
      if (!finishedHere()) return;
      const detail = event.detail || {};
      if (detail.source === 'row') { checkQueue(); return; }
      end(detail);
    });
    doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') checkQueue(); });
    doc.defaultView?.addEventListener?.('focus', () => { checkQueue(); });
    return checkQueue;
  }

  return {attachStart, attachSentAnnouncement, render, go, read, write, steps};
}

// Watches the page while a run is going: script errors, unhandled failures, and app requests that fail or are slow.
// Only the request method, path, status and error text are kept (no letter text or query strings); emails are masked.
export function observePage(doc, automation, {now = () => Date.now()} = {}) {
  const win = doc.defaultView;
  if (!win || win.__automationObserver) return; win.__automationObserver = true;
  const live = () => { const r = automation.read(); return isWorking(r); };
  const note = (kind, text) => { if (live()) { const r = automation.read(); automation.write(logEvent(r, {kind, text}, now())); } };
  win.addEventListener('error', e => note('page-error', (e.message || 'Script error') + (e.filename ? ' at ' + String(e.filename).replace(/^https?:\/\/[^/]+/, '') + ':' + e.lineno : '')));
  win.addEventListener('unhandledrejection', e => note('page-error', 'Unhandled: ' + (e.reason?.message || String(e.reason))));
  const original = win.fetch?.bind(win);
  if (original) win.fetch = async (input, init = {}) => {
    const url = String(input?.url || input), method = (init.method || input?.method || 'GET').toUpperCase(), started = now();
    let path = url; try { path = new URL(url, win.location.href).pathname; } catch {}
    try {
      const r = await original(input, init), took = now() - started;
      if (!r.ok && live()) { let message = ''; try { message = (await r.clone().json()).error || ''; } catch {} note('request', method + ' ' + path + ' → ' + r.status + (message ? ' ' + message : '')); }
      else if (took > 10000) note('slow', method + ' ' + path + ' took ' + Math.round(took / 1000) + 's');
      return r;
    } catch (e) { note('request', method + ' ' + path + ' failed: ' + e.message); throw e; }
  };
}

const DRAFT_LIMIT = 10;
const DRAFT_STALL_MS = 180000; // no progress in the queue for this long while drafting: stop and ask you to look

export function attachAutomation(doc = document, options) {
  const automation = createAutomation(doc, options);
  // Emails sent while this page was closed (a background batch, another tab) end the run when you come back.
  const checkSent = automation.attachSentAnnouncement();
  try { const r = automation.read(); if (r && r.status !== 'running') checkSent?.(); } catch {}
  observePage(doc, automation);
  attachApproveCompletion(doc, automation); watchSendQueue();
  automation.attachStart();
  automation.render();
  const run = automation.read();
  if (run && run.status === 'running') automation.go();
  return automation;
}
if (typeof document !== 'undefined') {
  const start = () => attachAutomation();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once: true}); else start();
}
