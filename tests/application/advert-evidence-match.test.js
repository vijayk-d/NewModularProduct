import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {matchEvidenceToAdvert, sectorsIn, roleFocusOf} from '../../src/domain/evidence/advert-evidence-match.js';
import {parseThemeTags} from '../../src/domain/evidence/rank-evidence.js';
import {scenarioCatalogue} from '../../src/application/scenario-polishing.js';

// Synthetic adverts, organisations and evidence only. No network.
const ADVERT = ['Position Qualifications', 'Must hold or be capable of obtaining Full UK SC Clearance.', 'Experience of delivering projects within UK government security classification framework.',
  'Strong project management skills in planning, RAID and communication.', 'Manage suppliers and third-party service providers and negotiate SLAs.',
  'Drive collaboration to enable smooth service launches and introduce new services into live operations.', 'Forecast and manage project costs monthly.'].join('\n');
const c = (key, organisation, approvedWording, extra = {}) => ({key, organisation, approvedWording, themes: '', sectors: [], ...extra});
const choices = [
  c('public', 'Example Agency', 'I coordinated 250+ people to roll out two new public services.', {themes: 'Public sector, Service launch into live operation', sectors: ['public']}),
  c('portfolio', 'Example Bank', 'I delivered a £2M portfolio on time and on budget through structured RAID management.', {sectors: ['banking']}),
  c('portfolio-2', 'EXAMPLE BANK PLC', 'I managed RAID and budgets across squads.', {sectors: ['banking']}),
  c('ai', 'Data Co', 'I led delivery of AI agents with Copilot for analytics, managing risks.'),
  c('coach', 'Media Co', 'I coached teams on Scrum ceremonies.', {themes: 'Coaching and capability building'}),
  c('tagged', 'Energy Co', 'I reduced reliance on external consultants by 40%.', {themes: 'Coaching and capability building'})
];

test('theme names containing commas are recognised whole', () => {
  assert.deepEqual(parseThemeTags('Delivery methods (SAFe, Scrum, PRINCE2), Governance, quality gates and compliance, RAID'), {known: ['methods', 'governance', 'raid'], unknown: []});
});

test('sectors and role focus are read from the advert and job title', () => {
  assert.deepEqual(sectorsIn('UK government security classification; manufacturing applications such as Teamcenter'), ['public', 'manufacturing']);
  assert.equal(roleFocusOf('IT Delivery Manager')?.id, 'delivery-manager');
  assert.equal(roleFocusOf('Senior Technical Project Manager')?.id, 'technical-pm');
  assert.equal(roleFocusOf('Enterprise Agile Coach')?.id, 'enterprise-agile-coach');
  assert.equal(roleFocusOf('Agile Delivery Manager')?.id, 'agile-delivery');
  assert.equal(roleFocusOf('Gardener'), null);
});

test('suggests the best match per employer, explains why, and lists what nothing covers', () => {
  const r = matchEvidenceToAdvert({choices, jobDescriptionText: ADVERT, jobTitle: 'IT Delivery Manager'});
  assert.equal(r.available, true);
  assert.equal(r.role.label, 'Delivery Manager');
  assert.equal(r.clearanceRequired, true);
  assert.deepEqual(r.sectors, ['Public sector']);
  assert.equal(r.ranked[0].key, 'public');
  assert.ok(r.ranked[0].reasons.includes('Public-sector work, and the advert asks for security clearance'));
  const suggested = r.ranked.filter(x => x.suggested).map(x => x.key);
  assert.ok(suggested.includes('public') && suggested.includes('portfolio'));
  assert.ok(suggested.includes('portfolio-2'), 'a second very close scenario from the same employer is suggested too');
  assert.match(r.ranked.find(x => x.key === 'portfolio-2').reasons.join(' '), /Also very close; the letter combines up to two scenarios per employer/);
  assert.match(r.ranked.find(x => x.key === 'ai').reasons.join(' '), /does not ask for AI/);
  assert.ok(!r.ranked.find(x => x.key === 'tagged').reasons.join(' ').includes('Supplier'), 'your tags override themes suggested by words such as consultants');
  assert.ok(r.uncovered.some(u => u.label === 'Supplier and contract management'));
  assert.ok(suggested.length >= 4, 'at least four are suggested even when only two employers match the advert directly');
  assert.ok(!suggested.includes('coach'), 'a scenario with no match at all is never suggested');
  const more = matchEvidenceToAdvert({choices: [...choices, c('retail', 'Retail Co', 'I planned releases and managed RAID for live services.')], jobDescriptionText: ADVERT, jobTitle: 'IT Delivery Manager'});
  assert.ok(!more.ranked.find(x => x.key === 'tagged').suggested, 'a scenario with no direct match is added only when fewer than four employers match');
  assert.deepEqual(more.ranked.filter(x => x.suggested).map(x => x.key).sort(), ['ai', 'portfolio', 'portfolio-2', 'public', 'retail']);
  const topUp = r.ranked.find(x => x.suggested && x.reasons.some(y => /^Next best match/.test(y)));
  assert.ok(topUp && !['public', 'portfolio'].includes(topUp.key));
  assert.equal(r.ranked[0].closeness, 'Extremely close');
});

test('never more than two scenarios from one employer, and never more than four employers', () => {
  const many = [1, 2, 3].map(i => c('bank-' + i, 'Example Bank', 'I delivered a £' + i + 'M portfolio through structured RAID management and budget control.', {sectors: ['banking']}))
    .concat(['A', 'B', 'C', 'D', 'E'].map(x => c('org-' + x, 'Org ' + x, 'I managed RAID and project costs monthly.')));
  const r = matchEvidenceToAdvert({choices: many, jobDescriptionText: ADVERT, jobTitle: 'IT Delivery Manager'});
  const picked = r.ranked.filter(x => x.suggested).map(x => x.key);
  assert.ok(picked.filter(k => k.startsWith('bank-')).length <= 2);
  assert.ok(new Set(picked.map(k => k.startsWith('bank-') ? 'bank' : k)).size <= 4);
});

test('closeness reads the score against the best scenario for the advert', async () => {
  const {closenessLabel} = await import('../../src/domain/evidence/advert-evidence-match.js');
  assert.deepEqual([10, 7, 4, 1, 0, -2].map(s => closenessLabel(s, 10)), ['Extremely close', 'Very close', 'Close', 'Loosely related', 'Not a match', 'Not a match']);
});

test('no advert means no ranking and nothing suggested', () => {
  const r = matchEvidenceToAdvert({choices, jobDescriptionText: 'Short.'});
  assert.equal(r.available, false);
  assert.ok(r.ranked.every(x => !x.suggested && x.score === 0));
});

function library() {
  const scenario = (id, approvedWording, themes = '') => ({id, revision: 1, approvalCurrent: true, data: {approved: true, evidenceState: 'user-confirmed', confirmation: 'Mine', approvedWording, themes}});
  const items = {
    a1: {id: 'a1', revision: 1, data: {title: 'EXAMPLE AGENCY — Delivery Lead', client: 'Example Agency', context: 'Public sector service'}, scenarios: [scenario('s-public', 'I coordinated 250+ people to roll out two new public services.', 'Public sector, Service launch into live operation')]},
    a2: {id: 'a2', revision: 1, data: {title: 'MEDIA CO — Scrum Master', employer: 'Media Co'}, scenarios: [scenario('s-coach', 'I coached teams on Scrum ceremonies.')]}
  };
  return {list: () => ({items: Object.values(items).map(a => ({id: a.id}))}), get: id => structuredClone(items[id])};
}

test('the catalogue orders choices by fit to the application advert and marks suggestions', () => {
  const ranked = scenarioCatalogue(library(), {formData: {jobTitle: 'Delivery Manager', jobDescriptionText: ADVERT}});
  assert.deepEqual(ranked.choices.map(x => x.reference.scenarioId), ['s-public', 's-coach']);
  assert.equal(ranked.choices[0].suggested, true);
  assert.ok(ranked.choices[0].reasons.length > 0 && Number.isFinite(ranked.choices[0].relevance));
  assert.equal(ranked.advert.clearanceRequired, true);
  assert.equal(ranked.advert.role.label, 'Delivery Manager');
  const plain = scenarioCatalogue(library(), {formData: {}});
  assert.equal(plain.advert, undefined);
  assert.equal(plain.choices[0].suggested, undefined);
});

class Element{constructor(tag='div'){this.tag=tag;this.children=[];this.dataset={};this.style={};this.checked=false;this.textContent='';this.listeners={};}append(...n){this.children.push(...n);}appendChild(n){this.children.push(n);}replaceChildren(...n){this.children=n;}querySelectorAll(selector){const a=[];const walk=n=>{if(n.tag==='input'&&(!selector.includes(':checked')||n.checked))a.push(n);for(const c of n.children)walk(c);};for(const c of this.children)walk(c);return a;}addEventListener(n,fn){this.listeners[n]=fn;}dispatchEvent(e){this.listeners[e.type]?.(e);return true;}}
const text = n => [n.textContent, ...n.children.map(text)].join(' ');
async function picker(catalogue, advert) {
  const code = await readFile(new URL('../../src/interfaces/http/scenario-polishing-controls.js', import.meta.url), 'utf8'), choicesBox = new Element(), status = new Element(), field = new Element('input');
  field.value = '[]'; field.dispatchEvent = () => {};
  const form = {dataset: {}, querySelector: s => s.includes('scenarioSelections') ? field : null}, controls = {};
  for (const key of ['refresh', 'clear', 'save']) controls['[data-scenario-' + key + ']'] = new Element('button');
  const legend = new Element('legend'), root = {dataset: {reviewId: 'r'}, closest: () => form, querySelector: s => s === '[data-scenario-status]' ? status : s === '[data-scenario-choices]' ? choicesBox : s === 'legend' ? legend : controls[s]};
  vm.runInNewContext(code, {document: {querySelector: () => root, createElement: t => new Element(t)}, Event: class { constructor(type) { this.type = type; } }, TextEncoder,
    fetch: async () => ({ok: true, json: async () => ({ok: true, available: true, selectionSaved: false, savedVersion: 'v1', maxEvidenceBytes: 131072, choices: catalogue, advert})})});
  await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));
  return {choicesBox, field};
}

test('the picker ticks only the suggested scenarios, shows why, and can return to the suggestion', async () => {
  const ref = i => ({assignmentId: 'a', scenarioId: 's' + i, proof: 'a'.repeat(64)});
  const catalogue = [0, 1, 2].map(i => ({reference: ref(i), assignmentLabel: 'Org ' + i, label: 'Scenario ' + i, evidenceState: 'user-confirmed', approvedWording: 'Wording ' + i, relevance: 10 - i, reasons: ['Advert asks for: RAID and risk'], suggested: i < 2}));
  const p = await picker(catalogue, {role: {label: 'Delivery Manager'}, sectors: ['Public sector'], clearanceRequired: true, uncovered: [{label: 'Supplier and contract management', essential: true}], suggestedCount: 2});
  assert.deepEqual(JSON.parse(p.field.value).map(r => r.scenarioId), ['s0', 's1']);
  const all = text(p.choicesBox);
  assert.match(all, /Suggested for this advert \(role: Delivery Manager · sector: Public sector · security clearance asked for\)/);
  assert.match(all, /No ready evidence for: Supplier and contract management \(essential\)/);
  assert.match(all, /Suggested · Org 0 — Scenario 0/);
  assert.match(all, /Relevance 10 · Advert asks for: RAID and risk/);
  const boxes = p.choicesBox.querySelectorAll('input');
  boxes[2].checked = true; boxes[2].onchange();
  assert.equal(JSON.parse(p.field.value).length, 3);
  const panel = p.choicesBox.children.find(n => n.dataset.scenarioAdvert !== undefined);
  panel.children.find(n => n.tag === 'button').onclick();
  assert.deepEqual(JSON.parse(p.field.value).map(r => r.scenarioId), ['s0', 's1']);
  assert.equal(boxes[2].checked, false);
});

test('without an advert the picker keeps its old behaviour and ticks every ready scenario', async () => {
  const catalogue = [0, 1].map(i => ({reference: {assignmentId: 'a', scenarioId: 's' + i, proof: 'a'.repeat(64)}, assignmentLabel: 'Org', label: 'S' + i, evidenceState: 'user-confirmed', approvedWording: 'W'}));
  const p = await picker(catalogue, undefined);
  assert.equal(JSON.parse(p.field.value).length, 2);
});
