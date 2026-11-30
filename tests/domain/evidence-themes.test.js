import test from 'node:test';
import assert from 'node:assert/strict';
import {themesIn, parseThemeTags, scenarioThemes, hasPlaceholders, themeLabel, REQUIREMENT_THEMES, draftRequirements, rankEvidence, classifyEvidenceRequirement, EVIDENCE_RANKING_VERSION} from '../../src/domain/evidence/rank-evidence.js';
import {normalizeEvidenceRecord, readyForLetters, QUICK_FIELDS, SCENARIO_FIELDS} from '../../src/application/assignment-evidence-library.js';
import {EVIDENCE_DRAFT_INSTRUCTIONS} from '../../src/infrastructure/refinement/perplexity-evidence-draft-adapter.js';

// Synthetic evidence and a synthetic advert only.
const ADVERT = [
  'Requirements:',
  'Drive the end-to-end delivery of network and application projects.',
  'Manage relationships with third-party vendors and suppliers, ensuring adherence to contractual obligations and SLAs.',
  'Providing financial data on a weekly basis and forecast project costs monthly.',
  'Strong project management skills in planning, RAID and communication.',
  'Must hold or be capable of obtaining Full UK SC clearance without any conditions.'
].join('\n');
const scenario = (id, data) => ({id, revision: 1, approvalCurrent: true, data: {title: id, evidenceState: 'user-confirmed', confirmation: 'Mine', approved: true, ...data}});
const library = [{id: 'a1', revision: 1, data: {title: 'Example Bank'}, scenarios: [
  scenario('portfolio', {approvedWording: 'I delivered a £2M portfolio on time and on budget through structured RAID management.'}),
  scenario('rollout', {approvedWording: 'I coordinated people across functions to roll out two new public services.', themes: 'Service launch into live operation, Stakeholder alignment'}),
  scenario('template', {approvedWording: 'I agreed priorities with [stakeholder groups] over [period].'})
]}];

test('themes are found in wording and parsed from owner tags', () => {
  assert.deepEqual(themesIn('I delivered a £2M portfolio on time and on budget through structured RAID management.'), ['raid', 'budget']);
  assert.deepEqual(themesIn(''), []);
  assert.deepEqual(parseThemeTags('RAID, budget; Supplier and contract management\nPublic sector, made-up theme'), {known: ['raid', 'budget', 'supplier', 'public'], unknown: ['made-up theme']});
  const t = scenarioThemes({themes: 'Public sector', approvedWording: 'I ran RAID reviews.'});
  assert.deepEqual(t, {tagged: ['public'], suggested: ['raid'], all: ['public', 'raid']});
  assert.equal(themeLabel('supplier'), 'Supplier and contract management');
  assert.equal(new Set(REQUIREMENT_THEMES.map(x => x.id)).size, REQUIREMENT_THEMES.length);
});

test('bracket placeholders are detected', () => {
  assert.equal(hasPlaceholders('Agreed with [stakeholder groups].'), true);
  assert.equal(hasPlaceholders('Delivered on time.'), false);
});

test('security clearance is a separate check, not narrative evidence', () => {
  assert.deepEqual(classifyEvidenceRequirement('Must hold or be capable of obtaining Full UK SC clearance without any conditions.').checks.map(c => c.kind), ['clearance']);
  assert.deepEqual(classifyEvidenceRequirement('Strong RAID skills.').checks, []);
});

test('the advert gap check shows covered and uncovered themes, and drops bracket templates', () => {
  const requirements = draftRequirements(ADVERT, 'Delivery Leadership');
  const r = rankEvidence({assignments: library, requirements});
  assert.equal(r.policyVersion, EVIDENCE_RANKING_VERSION);
  assert.deepEqual(r.excluded.map(e => [e.scenarioId, e.reasons]), [['template', ['wording for letters still has [bracket] placeholders']]]);
  const covered = r.themeCoverage.covered.map(t => t.id), uncovered = r.themeCoverage.uncovered.map(t => t.id);
  assert.ok(covered.includes('raid') && covered.includes('budget'), covered.join());
  assert.ok(uncovered.includes('supplier') && uncovered.includes('infrastructure'), uncovered.join());
  assert.ok(r.themeCoverage.uncovered.find(t => t.id === 'supplier').essential);
  assert.ok(!covered.includes('public') && !uncovered.includes('public'), 'clearance requirement is not turned into a theme');
  assert.ok(r.verificationChecks.some(c => c.kind === 'clearance'));
  const rollout = r.rows.find(x => x.scenarioId === 'rollout');
  assert.deepEqual(rollout.themes.tagged, ['live', 'stakeholders']);
});

test('a tagged theme gives a theme lead where no words match', () => {
  const requirements = [{id: 'r1', text: 'Introduce new services into live operations.', weight: 3, terms: ['service transition']}];
  const r = rankEvidence({assignments: library, requirements});
  const m = r.rows.find(x => x.scenarioId === 'rollout').matches[0];
  assert.equal(m.level, 0.5);
  assert.deepEqual(m.matchedThemes, ['live']);
  assert.match(m.reason, /^Theme lead only \(Service launch into live operation\); not proof/);
  assert.equal(r.rows.find(x => x.scenarioId === 'portfolio').matches[0].level, 0);
});

test('wording with brackets cannot be approved or used in letters; themes are a saved scenario field', () => {
  assert.throws(() => normalizeEvidenceRecord('scenario', {title: 'T', evidenceState: 'user-confirmed', confirmation: 'Mine', approved: true, approvedWording: 'With [team].'}), /Replace every \[bracket\]/);
  assert.equal(normalizeEvidenceRecord('scenario', {title: 'T', approvedWording: 'With [team].'}).approved, false);
  assert.equal(readyForLetters({approved: true, evidenceState: 'user-confirmed', approvedWording: 'With [team].'}), false);
  assert.equal(normalizeEvidenceRecord('scenario', {title: 'T', themes: 'RAID, Budget'}).themes, 'RAID, Budget');
  assert.ok(QUICK_FIELDS.scenario.themes && SCENARIO_FIELDS.themes);
  assert.match(EVIDENCE_DRAFT_INSTRUCTIONS, /requirement themes \(themes\).*Never claim a theme the sources do not support/);
});
