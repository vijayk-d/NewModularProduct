// Job Scout: the one use case behind both the "Run Job Scout now" button and the daily run.
// It collects adverts from read-only sources, scores them with the pure domain rules and keeps a shortlist for you.
// It never applies, drafts or sends anything. A failed source or AI step is recorded and never retried automatically.
import {rankAdverts, normalisePreferences, DEFAULT_PREFERENCES} from '../../domain/scout/score-advert.js';
import {dailyRunDue, localDay, DEFAULT_DAILY_TIME} from '../../domain/scout/daily-schedule.js';
import {JOB_BOARDS} from '../../domain/scout/job-boards.js';
import {sameJobKey, isSameJob} from '../../domain/scout/same-job.js';

const DAY = 86400000;
export const MAX_AI_USD = 1;
export const AI_TOP = 10;
const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), {statusCode, code: 'JOB_SCOUT_REJECTED'}); };
const ACTIVE = new Set(['new', 'import-opened', 'imported']);

export function createJobScout({store, sources = [], loadCvs = async () => [], history = () => [], past = () => [], importFor = () => null, reviewer = null,
  now = () => Date.now(), lookbackDays = 7, dailyTime = DEFAULT_DAILY_TIME} = {}) {
  if (!store) throw new Error('A Job Scout store is required.');
  let running = false;
  const safe = (fn, fallback) => { try { return fn() ?? fallback; } catch { return fallback; } };

  // The full advert, once you have imported it, replaces the alert's few lines so the score uses the real description.
  function withImport(c) {
    const record = c.jobId ? safe(() => importFor(c.jobId), null) : null;
    if (!record) return c;
    return {...c, status: c.status === 'dismissed' ? 'dismissed' : 'imported', importId: record.importId || '', hasDescription: Boolean(record.jobDescriptionText),
      text: record.jobDescriptionText || c.text, title: record.jobTitle || c.title, company: record.advertiser?.name || c.company,
      location: record.location?.text || c.location, workPattern: ['remote', 'hybrid', 'onsite'].includes(record.location?.workplaceType) ? record.location.workplaceType : c.workPattern};
  }

  async function rescoreAll(at) {
    const cvs = await loadCvs().catch(() => []);
    const all = store.candidates().map(withImport);
    // The import a card itself led to is not a "repeat" of that card; saved applications still are.
    const pastItems = safe(past, []);
    const context = {cvs, history: safe(history, []), preferences: store.preferences(), now: at};
    for (const c of all) {
      const others = pastItems.filter(p => !(p.kind === 'import' && c.jobId && String(p.jobAdvertLink || '').includes('/jobs/view/' + c.jobId)));
      const [ranked] = rankAdverts([c], {...context, past: others});
      store.saveCandidate({...c, score: ranked.score, band: ranked.band, reason: ranked.reason, factors: ranked.factors, cvRoleCode: ranked.cvRoleCode, seen: ranked.seen, scoredAt: at});
    }
    return cvs.length;
  }

  async function aiStep(ai, summary) {
    if (!ai) return;
    if (!reviewer?.available) { summary.ai = {status: 'unavailable', message: 'The AI second opinion is off.'}; return; }
    const top = shortlist().items.slice(0, AI_TOP);
    if (!top.length) { summary.ai = {status: 'skipped', message: 'Nothing on the shortlist to review.'}; return; }
    const estimate = reviewer.estimate(top);
    if (!(estimate.usd <= ai.maxUsd + 1e-9)) { summary.ai = {status: 'skipped', estimateUsd: estimate.usd, message: `The estimate ($${estimate.usd.toFixed(4)}) is above your limit ($${ai.maxUsd.toFixed(2)}), so nothing was spent.`}; return; }
    try {
      const {views, model} = await reviewer.review(top);
      const byKey = new Map((views || []).map(v => [v.key, v]));
      for (const c of top) { const v = byKey.get(c.key); if (v) store.saveCandidate({...store.candidate(c.key), aiView: {fit: v.fit, note: v.note, model, at: now()}}); }
      summary.ai = {status: 'done', estimateUsd: estimate.usd, reviewed: byKey.size};
    } catch (e) { summary.ai = {status: 'failed', estimateUsd: estimate.usd, message: (e?.message || 'The AI second opinion failed.') + ' Not retried.'}; }
  }

  function shortlist() {
    const all = store.candidates().map(withImport);
    const items = all.filter(c => ACTIVE.has(c.status) && c.band !== 'seen' && c.band !== 'weak').sort((a, b) => b.score - a.score);
    const weak = all.filter(c => ACTIVE.has(c.status) && c.band === 'weak').sort((a, b) => b.score - a.score);
    const seen = all.filter(c => ACTIVE.has(c.status) && c.band === 'seen');
    const dismissed = all.filter(c => c.status === 'dismissed').sort((a, b) => b.score - a.score);
    return {items, weak, seen, dismissed};
  }

  async function run({trigger = 'manual', ai = null, collect = true} = {}) {
    if (!['manual', 'daily'].includes(trigger)) fail('Unknown run type.');
    if (ai !== null) {
      const limit = Number(ai?.maxUsd);
      if (trigger !== 'manual') fail('The AI second opinion runs only when you start Job Scout yourself.');
      if (!Number.isFinite(limit) || limit < 0 || limit > MAX_AI_USD) fail(`Enter an AI spending limit between $0 and $${MAX_AI_USD}.`);
      ai = {maxUsd: Math.round(limit * 100) / 100};
    }
    if (running) fail('Job Scout is already running.', 409);
    running = true;
    const startedAt = now(), day = localDay(new Date(startedAt));
    const runId = store.startRun({trigger, day, startedAt});
    const summary = {sources: [], found: 0, added: 0, cvs: 0, ai: null};
    try {
      if (collect) {
        const last = store.lastRun({status: 'finished'});
        const after = new Date(last ? last.startedAt - DAY : startedAt - lookbackDays * DAY);
        // A board you have not ticked is not read. The same job already listed from another board is noted on that card.
        const boards = store.preferences().boards || [], byJob = new Map();
        for (const c of store.candidates()) { const k = sameJobKey(c); if (k && !byJob.has(k)) byJob.set(k, c); }
        for (const source of sources) {
          if (source.board && !boards.includes(source.board)) continue;
          let result;
          try { result = await source.collect({after}); } catch (e) { result = {ok: false, code: 'SOURCE_FAILED', error: e?.message || 'The source could not be read.'}; }
          if (!result?.ok) { summary.sources.push({name: source.name, ok: false, error: String(result?.error || 'The source could not be read.')}); continue; }
          let added = 0;
          for (const a of result.adverts || []) {
            if (!a?.sourceKey || !a.title) continue;
            const old = store.candidate(a.sourceKey);
            if (old) continue;
            const k = sameJobKey(a), twin = k ? byJob.get(k) : null;
            if (twin && isSameJob(a, twin)) {
              if (!(twin.alsoOn || []).some(x => x.source === a.source)) {
                twin.alsoOn = [...(twin.alsoOn || []), {source: a.source, link: a.link}];
                store.saveCandidate(twin);
              }
              continue;
            }
            const saved = {...a, key: a.sourceKey, status: 'new', score: 0, band: 'new', reason: '', firstSeenAt: startedAt};
            store.saveCandidate(saved);
            if (k && !byJob.has(k)) byJob.set(k, saved);
            added++;
          }
          summary.found += (result.adverts || []).length; summary.added += added;
          summary.sources.push({name: source.name, ok: true, found: (result.adverts || []).length, added});
        }
      }
      summary.cvs = await rescoreAll(startedAt);
      await aiStep(ai, summary);
      // A rescore reads no source, so it must not move the "read alerts since" date on (only 'finished' runs do).
      const status = !collect ? 'rescored' : summary.sources.some(s => !s.ok) ? 'finished-with-problems' : 'finished';
      store.finishRun(runId, {status, finishedAt: now(), summary});
      return {runId, status, summary};
    } catch (e) {
      store.finishRun(runId, {status: 'failed', finishedAt: now(), summary: {...summary, error: e?.message || 'Job Scout stopped.'}});
      throw e;
    } finally { running = false; }
  }

  // Called by the daily trigger: runs once per calendar day after the chosen time; a day with any daily run is done.
  async function dailyTick({at = new Date(now())} = {}) {
    if (running) return {ran: false, reason: 'running'};
    const last = store.lastRun({trigger: 'daily'});
    const due = dailyRunDue({now: at, lastRunDay: last?.day || '', time: dailyTime});
    if (!due.due) return {ran: false, reason: due.reason};
    try { return {ran: true, ...(await run({trigger: 'daily'}))}; } catch (e) { return {ran: true, status: 'failed', error: e?.message || 'Job Scout stopped.'}; }
  }

  function setStatus(key, status) {
    const c = store.candidate(String(key || ''));
    if (!c) fail('That advert is no longer on the Job Scout list.', 404);
    store.saveCandidate({...c, status});
    return withImport(store.candidate(c.key));
  }

  return {
    run, dailyTick, shortlist,
    view() { return {...shortlist(), preferences: store.preferences(), lastRun: store.lastRun({}), runs: store.runs(5), running, aiAvailable: Boolean(reviewer?.available), sources: sources.map(s => s.name), boards: JOB_BOARDS.filter(b => sources.some(s => s.board === b.id)).map(b => ({id: b.id, label: b.label, sender: b.sender})), dailyTime}; },
    aiEstimate() { if (!reviewer?.available) return {available: false}; const top = shortlist().items.slice(0, AI_TOP); return {available: true, count: top.length, ...(top.length ? reviewer.estimate(top) : {usd: 0}), model: reviewer.model}; },
    dismiss(key, dismissed = true) { return setStatus(key, dismissed ? 'dismissed' : 'new'); },
    importOpened(key) { const c = store.candidate(String(key || '')); return setStatus(key, c?.status === 'imported' ? 'imported' : 'import-opened'); },
    // A form without board tick boxes (the boards toggle is off) keeps the boards you ticked earlier.
    setPreferences(p) { const prefs = normalisePreferences(p?.boards === undefined ? {...p, boards: store.preferences().boards} : p); store.setPreferences(prefs); return prefs; },
    preferences: () => store.preferences()
  };
}

// In-memory store, for tests and when the database cannot open. The SQLite store has the same methods.
export function createMemoryJobScoutStore() {
  const candidates = new Map(), runs = [];
  let prefs = normalisePreferences(DEFAULT_PREFERENCES), next = 0;
  return {
    candidate: key => candidates.has(key) ? structuredClone(candidates.get(key)) : null,
    candidates: () => [...candidates.values()].map(c => structuredClone(c)),
    saveCandidate(c) { candidates.set(c.key, structuredClone({...c, updatedAt: Date.now()})); },
    preferences: () => structuredClone(prefs),
    setPreferences(p) { prefs = structuredClone(p); },
    startRun({trigger, day, startedAt}) { const id = ++next; runs.push({id, trigger, day, startedAt, status: 'running', finishedAt: null, summary: null}); return id; },
    finishRun(id, {status, finishedAt, summary}) { Object.assign(runs.find(r => r.id === id) || {}, {status, finishedAt, summary: structuredClone(summary)}); },
    lastRun({trigger, status} = {}) { const r = [...runs].reverse().find(x => (!trigger || x.trigger === trigger) && (!status || x.status === status)); return r ? structuredClone(r) : null; },
    runs: (n = 5) => structuredClone(runs.slice(-n).reverse())
  };
}
