// Local test tiers: npm run test:smoke | test:changed | test:full  (test:changed compares with origin/master; --base <ref>)
// Every tier runs all Node unit tests (seconds), then the chosen browser specs (see test-tiers.mjs). Browser specs run
// with NMP_ENV=verification, as in the ship and in production (no-referrer pages, so forms post Origin null).
import {spawnSync} from 'node:child_process';
import {createConnection} from 'node:net';
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {selectUiSpecs, changedSince, readSpecs, loadTierConfig} from './test-tiers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const tier = process.argv[2] || 'changed';
const baseIndex = process.argv.indexOf('--base'), base = baseIndex > 0 ? process.argv[baseIndex + 1] : 'origin/master';
const NEEDS_DEV_SERVER = ['application-preparation.spec.js'];

const listening = port => new Promise(resolve => { const s = createConnection({port, host: '127.0.0.1'}); s.once('connect', () => { s.end(); resolve(true); }); s.once('error', () => resolve(false)); });
const run = (args, env = process.env) => spawnSync(process.execPath, args, {cwd: ROOT, stdio: 'inherit', env}).status;

const changed = tier === 'changed' ? changedSince(base) : [];
const pick = selectUiSpecs({tier, changed, specs: readSpecs(), config: loadTierConfig(), read: f => { const p = path.join(ROOT, f); return existsSync(p) ? readFileSync(p, 'utf8') : ''; }});
let specs = pick.mode === 'full' ? Object.keys(readSpecs()) : pick.specs;
const devUp = await listening(3000);
const skipped = devUp ? [] : specs.filter(s => NEEDS_DEV_SERVER.includes(s));
specs = specs.filter(s => !skipped.includes(s));

console.log(`Tier: ${tier}${tier === 'changed' ? ` (${changed.length} changed file(s) since ${base})` : ''}`);
console.log(`Browser specs: ${pick.mode === 'full' ? 'all' : specs.length} of ${Object.keys(readSpecs()).length} file(s)${pick.mode === 'full' && pick.reasons['*'] ? ' - ' + pick.reasons['*'][0] : ''}`);
if (skipped.length) console.log('Skipped (need development running on port 3000): ' + skipped.join(', '));

if (run(['scripts/run-tests-concise.mjs']) !== 0) process.exit(1);
if (!specs.length) { console.log('No browser specs to run.'); process.exit(0); }
const cli = path.join(path.dirname(createRequire(import.meta.url).resolve('playwright/package.json')), 'cli.js');
const files = pick.mode === 'full' && !skipped.length ? [] : specs.map(s => 'tests/ui/' + s);
process.exit(run([cli, 'test', '--config=tests/ui/playwright.tier.config.mjs', ...files], {...process.env, NMP_ENV: 'verification'}) === 0 ? 0 : 1);
