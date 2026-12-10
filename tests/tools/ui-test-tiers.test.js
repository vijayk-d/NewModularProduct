import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {selectUiSpecs, routesIn, loadTierConfig, readSpecs} from '../ui/test-tiers.mjs';

const config = {smoke: ['home.spec.js'], fullTriggers: ['package.json', 'tools/deploy/local_delivery.py', 'src/config/deployment-runtime.js'],
  hubs: {'src/interfaces/http/rendering.js': ['review.spec.js']}, ignoreRoutes: ['/api']};
const specs = {'home.spec.js': "page.goto('/')", 'review.spec.js': "goto(app.url + '/applications/r1')", 'tone-outcomes.spec.js': "goto(app.url + '/insights/tone')",
  'queue.spec.js': "goto(app.url + '/outreach-queue')", 'other.spec.js': 'reviewFixture()'};
const pick = (changed, read = () => '') => selectUiSpecs({tier: 'changed', changed, specs, config, read});

test('smoke runs the smoke set; full runs everything', () => {
  assert.deepEqual(selectUiSpecs({tier: 'smoke', specs, config}).specs, ['home.spec.js']);
  assert.equal(selectUiSpecs({tier: 'full', specs, config}).mode, 'full');
  assert.throws(() => selectUiSpecs({tier: 'quick', specs, config}), /Unknown tier/);
});

test('changed: smoke plus the specs named after, or visiting a route of, each changed file', () => {
  const r = pick(['src/interfaces/http/tone-outcomes-http.js', 'src/domain/x.js'], f => f.endsWith('tone-outcomes-http.js') ? "if (route === '/outreach-queue')" : '');
  assert.deepEqual(r.specs, ['home.spec.js', 'queue.spec.js', 'tone-outcomes.spec.js']);
  assert.match(r.reasons['tone-outcomes.spec.js'][0], /\(name\)/);
  assert.match(r.reasons['queue.spec.js'][0], /route \/outreach-queue/);
});

test('shared page code uses its mapped specs; a changed spec runs itself', () => {
  assert.deepEqual(pick(['src/interfaces/http/rendering.js', 'tests/ui/other.spec.js']).specs, ['home.spec.js', 'other.spec.js', 'review.spec.js']);
});

test('changes that can affect every page, or page code with no traceable spec, run the full regression', () => {
  assert.equal(pick(['package.json']).mode, 'full');
  assert.equal(pick(['src/config/deployment-runtime.js']).mode, 'full');
  const unknown = pick(['src/interfaces/http/mystery-widget.js']);
  assert.equal(unknown.mode, 'full');
  assert.match(unknown.reasons['*'][0], /no traceable browser spec/);
});

test('domain-only changes and Node tests add no browser specs beyond smoke (Node tests always run in full)', () => {
  assert.deepEqual(pick(['src/domain/cover-letter/tone-advisor.js', 'tests/domain/tone-advisor.test.js', 'README.md']).specs, ['home.spec.js']);
});

test('fixtures count only for the specs that name them', () => {
  assert.deepEqual(pick(['tests/fixtures/review-fixture.js']).specs, ['home.spec.js']);
  assert.deepEqual(pick(['tests/fixtures/reviewFixture.js']).specs, ['home.spec.js', 'other.spec.js']);
});

test('route literals ignore the generic ones', () => {
  assert.deepEqual(routesIn("'/api' '/insights/tone' \"/x\" `/api/tone-advice/ai`", ['/api']), ['/insights/tone', '/api/tone-advice/ai']);
});

test('every spec the tier file names exists', () => {
  const real = loadTierConfig(), files = new Set(Object.keys(readSpecs()));
  for (const s of [...real.smoke, ...Object.values(real.hubs).flat()]) assert.ok(files.has(s), s);
  for (const hub of Object.keys(real.hubs)) assert.ok(existsSync(new URL('../../' + hub, import.meta.url)), hub);
});
