import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {parseArguments, checkOutputFolder, scenarioFlags, buildExport, pullLibrary, runExport, EXPORT_FORMAT} from '../../tools/maintenance/export-evidence-library.mjs';
import {MAINTENANCE_COMMANDS} from '../../src/application/maintenance-commands.js';

// Synthetic evidence only. No network: the app is a fake fetch.
const temp = t => { const d = mkdtempSync(path.join(tmpdir(), 'nmp-evidence-export-')); t.after(() => rmSync(d, {recursive: true, force: true})); return d; };
const scenario = (id, data, approvalCurrent = true) => ({id, revision: 1, updated: '2026-11-30T10:00:00Z', approvalCurrent, data: {title: id, evidenceState: 'user-confirmed', approved: true, confirmation: 'Mine', ...data}});
const library = {
  list: {ok: true, libraryRevision: 7, fields: {scenario: {title: 'Scenario title'}}, items: [{id: 'a1'}, {id: 'a2'}]},
  a1: {id: 'a1', revision: 2, data: {title: 'Example Bank — Delivery Lead', employer: 'EXAMPLE BANK'}, scenarios: [
    scenario('s1', {approvedWording: 'I delivered a £1M portfolio on time.', sourceQuote: 'Delivered £1M portfolio on time.'}),
    scenario('s2', {approvedWording: 'I led delivery for [team].'}),
    scenario('s3', {approvedWording: 'I coordinated delivery.', sourceQuote: 'Cut costs by 20%.'}, false)]},
  a2: {id: 'a2', revision: 1, data: {title: 'Starter'}, scenarios: [scenario('s4', {evidenceState: 'needs-clarification', approved: false, approvedWording: '', impact: 'Record actual business consequence.'})]}
};
const fakeFetch = calls => async url => {
  calls.push(url);
  const id = new URL(url).searchParams.get('id');
  const body = id ? {ok: true, assignment: library[id]} : library.list;
  return {ok: true, status: 200, json: async () => body};
};

test('arguments need a private folder and a known port', () => {
  assert.deepEqual(parseArguments(['--out', 'D:/x']), {port: 3000, out: 'D:/x'});
  assert.equal(parseArguments(['--out', 'D:/x', '--port', '3100']).port, 3100);
  assert.throws(() => parseArguments([]), /--out/);
  assert.throws(() => parseArguments(['--out', 'D:/x', '--port', '8080']), /3000/);
  assert.throws(() => parseArguments(['--out', 'D:/x', '--delete']), /Unknown option/);
});

test('the export is refused inside the repository', () => {
  const root = path.resolve('/work/repo');
  assert.throws(() => checkOutputFolder(root, root), /outside the repository/);
  assert.throws(() => checkOutputFolder(path.join(root, 'var', 'exports'), root), /outside the repository/);
  assert.equal(checkOutputFolder(path.resolve('/work/private'), root), path.resolve('/work/private'));
});

test('flags show what to fix without changing anything', () => {
  const a = library.a1;
  assert.deepEqual(scenarioFlags(a.scenarios[0], a), {readyForLetters: true, flags: ['names-in-capitals']});
  assert.ok(scenarioFlags(a.scenarios[1], a).flags.includes('ready-with-bracket-placeholders'));
  const stale = scenarioFlags(a.scenarios[2], a);
  assert.equal(stale.readyForLetters, false);
  assert.ok(stale.flags.includes('approval-stale') && stale.flags.includes('figure-in-source-not-in-wording'));
  assert.ok(scenarioFlags(library.a2.scenarios[0], library.a2).flags.includes('placeholder-guidance-in-fields'));
});

test('pulls every assignment read-only and summarises it', async () => {
  const calls = [];
  const {list, assignments} = await pullLibrary({port: 3000, fetchImpl: fakeFetch(calls)});
  assert.deepEqual(calls, ['http://127.0.0.1:3000/api/assignment-evidence', 'http://127.0.0.1:3000/api/assignment-evidence?id=a1', 'http://127.0.0.1:3000/api/assignment-evidence?id=a2']);
  const out = buildExport({list, assignments, port: 3000, now: new Date('2026-11-30T12:00:00Z')});
  assert.equal(out.format, EXPORT_FORMAT);
  assert.deepEqual(out.summary, {assignments: 2, scenarios: 4, readyForLetters: 2, approvalStale: 1, needsClarification: 1, readyWithBrackets: 1});
  assert.equal(out.assignments[0].scenarios[0].data.approvedWording, 'I delivered a £1M portfolio on time.');
});

test('an unreachable app or an error writes nothing', async t => {
  const dir = path.join(temp(t), 'out');
  await assert.rejects(runExport(['--out', dir], {fetchImpl: async () => { throw new Error('ECONNREFUSED'); }, log: () => {}}), /could not be reached.*Nothing was written/);
  await assert.rejects(runExport(['--out', dir], {fetchImpl: async () => ({ok: false, status: 503, json: async () => ({ok: false, error: 'Evidence library is unavailable.'})}), log: () => {}}), /503: Evidence library is unavailable/);
  assert.throws(() => readdirSync(dir));
});

test('writes one new private file and logs counts only', async t => {
  const dir = temp(t), lines = [];
  const r = await runExport(['--out', dir], {fetchImpl: fakeFetch([]), now: new Date('2026-11-30T12:00:00Z'), log: l => lines.push(l)});
  assert.equal(path.dirname(r.file), path.resolve(dir));
  assert.equal(JSON.parse(readFileSync(r.file, 'utf8')).summary.scenarios, 4);
  assert.match(lines[0], /2 assignment\(s\), 4 scenario\(s\), 2 ready for letters.*BRACKET/);
  assert.ok(!lines.join('\n').includes('portfolio'), 'no evidence text on the console');
  await assert.rejects(runExport(['--out', dir], {fetchImpl: fakeFetch([]), now: new Date('2026-11-30T12:00:00Z'), log: () => {}}), /already exists|EEXIST/);
});

test('Maintenance card: read-only export to a private folder', () => {
  const c = MAINTENANCE_COMMANDS.find(x => x.id === 'evidence-library-export');
  assert.equal(c.effect, 'Read-only');
  assert.match(c.command, /export-evidence-library\.mjs --out /);
  assert.match(c.caution, /outside the repository/);
});
