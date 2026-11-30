#!/usr/bin/env node
// Pulls the whole evidence library (every assignment and scenario, with approval state) into one private JSON file,
// so it can be reviewed and improved outside the app. Read-only: it only calls the running app's GET endpoints on this
// computer, changes nothing in the library, sends nothing anywhere and makes no retries.
//
//   node tools/maintenance/export-evidence-library.mjs --out D:\Private\evidence-exports
//   options: --port 3000 (development, default) or 3100 (production; both read the same shared library)
//
// The file holds private evidence. --out must be a folder outside this repository; a new timestamped file is written
// there and an existing file is never overwritten. The console shows counts only, never evidence text.
import {mkdirSync, writeFileSync, existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const EXPORT_FORMAT = 'jobapp-evidence-export-v1';
const REPO_ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const READY_STATES = ['source-supported', 'user-confirmed'];
const fail = message => { throw Object.assign(new Error(message), {code: 'EVIDENCE_EXPORT'}); };

export function parseArguments(argv) {
  const args = {port: 3000, out: ''};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') args.out = String(argv[++i] || '');
    else if (a === '--port') args.port = Number(argv[++i]);
    else fail('Unknown option: ' + a + '. Use --out <folder> and optionally --port 3000|3100.');
  }
  if (!args.out) fail('Choose a private folder outside the repository with --out <folder>.');
  if (![3000, 3100].includes(args.port)) fail('--port must be 3000 (development) or 3100 (production).');
  return args;
}

// The export holds private evidence, so it must never land inside the repository where it could be committed.
export function checkOutputFolder(folder, repoRoot = REPO_ROOT) {
  const out = path.resolve(folder), root = path.resolve(repoRoot);
  const same = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
  const rel = path.relative(root, out);
  if (same(out, root) || (rel && !rel.startsWith('..') && !path.isAbsolute(rel))) fail('The export holds private evidence: choose a folder outside the repository. Nothing was written.');
  return out;
}

const hasBrackets = text => /\[[^\]\n]{1,80}\]/.test(String(text || ''));
const shouting = text => /\b[A-Z]{4,}(?:\s+[A-Z]{2,})*\b/.test(String(text || ''));

// Flags that help the review: none of them changes anything.
export function scenarioFlags(scenario, assignment) {
  const d = scenario.data || {}, flags = [];
  const approvedFlag = d.approved === true, ready = approvedFlag && scenario.approvalCurrent === true && READY_STATES.includes(d.evidenceState) && Boolean(String(d.approvedWording || '').trim());
  if (approvedFlag && scenario.approvalCurrent !== true) flags.push('approval-stale');
  if (hasBrackets(d.approvedWording)) flags.push(ready ? 'ready-with-bracket-placeholders' : 'bracket-placeholders');
  if (shouting(d.approvedWording) || shouting(assignment.data?.employer) || shouting(assignment.data?.client)) flags.push('names-in-capitals');
  if (!String(d.approvedWording || '').trim()) flags.push('no-wording-for-letters');
  if (/\d/.test(String(d.sourceQuote || '') + String(d.outcomes || '')) && !/\d/.test(String(d.approvedWording || ''))) flags.push('figure-in-source-not-in-wording');
  if (Object.values(d).some(v => typeof v === 'string' && /^(?:Record (?:actual|your|a genuine|what)|Not documented)/.test(v))) flags.push('placeholder-guidance-in-fields');
  return {readyForLetters: ready, flags};
}

export function buildExport({list, assignments, port, now = new Date()}) {
  const summary = {assignments: 0, scenarios: 0, readyForLetters: 0, approvalStale: 0, needsClarification: 0, readyWithBrackets: 0};
  const out = assignments.map(a => {
    summary.assignments++;
    return {id: a.id, revision: a.revision, updated: a.updated, data: a.data, scenarios: (a.scenarios || []).map(s => {
      const check = scenarioFlags(s, a);
      summary.scenarios++;
      if (check.readyForLetters) summary.readyForLetters++;
      if (check.flags.includes('approval-stale')) summary.approvalStale++;
      if (check.flags.includes('ready-with-bracket-placeholders')) summary.readyWithBrackets++;
      if (s.data?.evidenceState === 'needs-clarification') summary.needsClarification++;
      return {id: s.id, revision: s.revision, updated: s.updated, approvalCurrent: s.approvalCurrent === true, ...check, data: s.data};
    })};
  });
  return {format: EXPORT_FORMAT, exportedAt: now.toISOString(), source: {port, libraryRevision: list.libraryRevision ?? null},
    note: 'PRIVATE evidence. Read-only copy; changing this file changes nothing in the library. Do not commit or share.', fields: list.fields || {}, summary, assignments: out};
}

// One read per assignment through the app's read-only API; no retries.
export async function pullLibrary({port, fetchImpl = fetch, timeoutMs = 15000}) {
  const base = 'http://127.0.0.1:' + port + '/api/assignment-evidence';
  const get = async url => {
    let r;
    try { r = await fetchImpl(url, {signal: AbortSignal.timeout(timeoutMs)}); }
    catch { fail('The app on port ' + port + ' could not be reached. Start it (development: npm start) and run this again. Nothing was written.'); }
    const body = await r.json().catch(() => null);
    if (!r.ok || body?.ok !== true) fail('The evidence library answered ' + r.status + (body?.error ? ': ' + String(body.error).slice(0, 200) : '') + '. Nothing was written.');
    return body;
  };
  const list = await get(base);
  if (!Array.isArray(list.items)) fail('The evidence library returned no assignment list. Nothing was written.');
  const assignments = [];
  for (const item of list.items) assignments.push((await get(base + '?id=' + encodeURIComponent(item.id))).assignment);
  return {list, assignments};
}

export async function runExport(argv, {fetchImpl = fetch, now = new Date(), repoRoot = REPO_ROOT, log = console.log} = {}) {
  const args = parseArguments(argv);
  const folder = checkOutputFolder(args.out, repoRoot);
  const {list, assignments} = await pullLibrary({port: args.port, fetchImpl});
  const data = buildExport({list, assignments, port: args.port, now});
  mkdirSync(folder, {recursive: true});
  const file = path.join(folder, 'evidence-library-' + now.toISOString().replace(/[:.]/g, '-') + '.json');
  if (existsSync(file)) fail('An export with this name already exists. Nothing was overwritten.');
  writeFileSync(file, JSON.stringify(data, null, 2), {encoding: 'utf8', flag: 'wx'});
  const s = data.summary;
  log(`Evidence library exported (read-only): ${s.assignments} assignment(s), ${s.scenarios} scenario(s), ${s.readyForLetters} ready for letters, ${s.approvalStale} with stale approval, ${s.needsClarification} needing clarification${s.readyWithBrackets ? `, ${s.readyWithBrackets} READY WITH [BRACKET] PLACEHOLDERS - fix these first` : ''}.`);
  log('File (private, do not commit or share): ' + file);
  return {file, summary: s};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runExport(process.argv.slice(2)).catch(error => { console.error('ERROR: ' + (error.code === 'EVIDENCE_EXPORT' ? error.message : 'Export failed (' + error.name + '). Nothing was changed in the library.')); process.exitCode = 1; });
}
