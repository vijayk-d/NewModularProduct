// Chooses which browser (Playwright) specs to run for a test tier. Node unit tests always run in full: they take seconds.
//   smoke   - the main pages (test-tiers.json "smoke")
//   changed - risk-based: smoke, plus the specs at risk from the changed files; falls back to full when a change could
//             affect every page or its browser impact cannot be traced
//   full    - every spec
// CLI: node tests/ui/test-tiers.mjs --tier changed [--base origin/master | --changed-file list.txt] [--json]
// Prints one spec path per line (tests/ui/...), or "ALL" for every spec.
import {readFileSync, readdirSync, existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
export const TIERS = ['smoke', 'changed', 'full'];
const SUFFIX = /-(http|controls|client|browser|view|page|policy|display)$/;

export function loadTierConfig(file = path.join(HERE, 'test-tiers.json')) { return JSON.parse(readFileSync(file, 'utf8')); }

// Route-like string literals in a source file, for example '/insights/tone' or '/api/tone-advice/coin-toss'.
export function routesIn(text, ignore = []) {
  const found = new Set();
  for (const m of String(text).matchAll(/['"`](\/[a-z][a-z0-9-]*(?:\/[a-z0-9-]+)*)/g)) if (!ignore.includes(m[1]) && m[1].length >= 6) found.add(m[1]);
  return [...found];
}

// changed: repository paths (posix). specs: {name: text} for tests/ui/*.spec.js. read(file): source text or ''.
export function selectUiSpecs({tier, changed = [], specs = {}, read = () => '', config}) {
  const all = Object.keys(specs).sort();
  if (!TIERS.includes(tier)) throw new Error('Unknown tier: ' + tier + '. Use smoke, changed or full.');
  if (tier === 'full') return {mode: 'full', specs: all, reasons: {'*': ['full regression']}};
  const reasons = {}, add = (spec, why) => { if (specs[spec] !== undefined) (reasons[spec] ||= []).push(why); };
  for (const s of config.smoke) add(s, 'smoke');
  if (tier === 'smoke') return {mode: 'list', specs: Object.keys(reasons).sort(), reasons};
  for (const file of changed.map(f => f.replace(/\\/g, '/'))) {
    const trigger = config.fullTriggers.find(t => file === t || file.startsWith(t));
    if (trigger) return {mode: 'full', specs: all, reasons: {'*': [file + ' can affect every page']}};
    if (file.startsWith('tests/ui/') && file.endsWith('.spec.js')) { add(path.posix.basename(file), 'changed spec'); continue; }
    const fixture = /^tests\/(fixtures|ui\/fixtures|ui\/helpers)\//.test(file);
    if (!file.startsWith('src/') && !fixture) continue;
    const hub = config.hubs[file];
    if (hub) { for (const s of hub) add(s, 'shared page code: ' + path.posix.basename(file)); continue; }
    const base = path.posix.basename(file).replace(/\.[a-z]+$/, ''), stems = [...new Set([base, base.replace(SUFFIX, '')])].filter(s => s.length >= 6);
    const routes = fixture ? [] : routesIn(read(file), config.ignoreRoutes);
    let matched = false;
    for (const [spec, text] of Object.entries(specs)) {
      const stem = stems.find(s => spec.includes(s) || text.includes(s));
      const route = !stem && routes.find(r => text.includes(r));
      if (stem || route) { add(spec, file + (stem ? ' (name)' : ' (route ' + route + ')')); matched = true; }
    }
    // A page script nobody's spec can be traced to: run everything rather than guess.
    // Test fixtures and helpers: only the specs that name them.
    if (!matched && file.startsWith('src/interfaces/')) return {mode: 'full', specs: all, reasons: {'*': [file + ' has no traceable browser spec']}};
  }
  return {mode: 'list', specs: Object.keys(reasons).sort(), reasons};
}

function git(args) { return execFileSync('git', args, {cwd: ROOT, encoding: 'utf8'}).split(/\r?\n/).filter(Boolean); }
export function changedSince(base) {
  return [...new Set([...git(['diff', '--name-only', base + '...HEAD']), ...git(['diff', '--name-only', 'HEAD']), ...git(['ls-files', '--others', '--exclude-standard', 'src', 'tests'])])];
}

export function readSpecs(dir = HERE) {
  return Object.fromEntries(readdirSync(dir).filter(f => f.endsWith('.spec.js')).map(f => [f, readFileSync(path.join(dir, f), 'utf8')]));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = name => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : undefined; };
  const tier = arg('tier') || 'changed';
  const changed = arg('changed-file') ? readFileSync(arg('changed-file'), 'utf8').split(/\r?\n/).filter(Boolean) : tier === 'changed' ? changedSince(arg('base') || 'origin/master') : [];
  const result = selectUiSpecs({tier, changed, specs: readSpecs(), config: loadTierConfig(), read: f => { const p = path.join(ROOT, f); return existsSync(p) ? readFileSync(p, 'utf8') : ''; }});
  if (process.argv.includes('--json')) console.log(JSON.stringify({tier, changed, ...result}, null, 2));
  else console.log(result.mode === 'full' ? 'ALL' : result.specs.map(s => 'tests/ui/' + s).join('\n'));
}
