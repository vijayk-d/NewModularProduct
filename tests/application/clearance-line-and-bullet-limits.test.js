import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {clearanceLineFor, clearanceWarnings} from '../../src/application/strong-fit-check.js';
import {composeOutreachLetter} from '../../src/application/compose-outreach-letter.js';
import {coverLetterBudget} from '../../src/application/cover-letter-budget.js';
import {selectScenariosForRole, MAX_SCENARIOS_PER_ORGANISATION} from '../../src/application/evidence-bullet-policy.js';
import {buildPolishingApiRequest} from '../../src/infrastructure/refinement/perplexity-cover-letter-refinement-adapter.js';

// Synthetic adverts, records, organisations and letters only. No network.
const ADVERT = 'Delivery Manager. Must hold or be capable of obtaining a Full UK SC Clearance without any conditions.';
const RECORD = "UK SC clearance held until September 2025 (Example Agency); SC-eligible with 10 years' UK history";
const certifications = ['PRINCE2® Practitioner', RECORD];
const LINE = "Security clearance: UK SC clearance held until September 2025 (Example Agency); SC-eligible with 10 years' UK history.";
const letter = extra => composeOutreachLetter({draft: 'I led delivery across teams.\n\nI am a strong fit for the role.', jobTitle: 'Delivery Manager', organisationName: 'Example Engineering', advertUrl: 'https://fixture.test/job', candidateName: 'Test Person', ...extra});

test('the clearance line uses the record\'s own words, only when the advert asks', () => {
  assert.equal(clearanceLineFor({jobDescriptionText: ADVERT, certifications}), LINE);
  assert.equal(clearanceLineFor({jobDescriptionText: 'Lead delivery.', certifications}), '');
  assert.equal(clearanceLineFor({jobDescriptionText: ADVERT, certifications: ['PRINCE2®']}), '');
});

test('the line sits after the strong-fit paragraph, before the closing, is never doubled, and passes the clearance check', () => {
  const text = letter({clearanceLine: LINE});
  const parts = text.split('\n\n'), at = parts.indexOf(LINE);
  assert.match(parts[1], /^I am applying for the Delivery Manager opportunity at Example Engineering\./);
  assert.equal(parts[at - 1], 'I am a strong fit for the role.');
  assert.match(parts[at + 1], /^I appreciate the convenience of ATS-based applications/);
  assert.equal(text.split('Security clearance:').length, 2);
  const again = composeOutreachLetter({draft: text, jobTitle: 'Delivery Manager', organisationName: 'Example Engineering', advertUrl: 'https://fixture.test/job', candidateName: 'Test Person', clearanceLine: LINE});
  assert.equal(again.split('Security clearance:').length, 2, 're-polishing an earlier letter does not repeat the line');
  assert.deepEqual(clearanceWarnings({draft: text, jobDescriptionText: ADVERT, certifications}), []);
  assert.doesNotMatch(letter({}), /Security clearance/);
  assert.throws(() => letter({clearanceLine: 'Security clearance: two\nlines'}), /one plain line/);
});

test('the word budget counts the line, and the AI is told it is added locally', () => {
  const base = {protectOutreachStructure: true, applicationJobTitle: 'Delivery Manager', organisationName: 'Example Engineering', jobAdvertLink: 'https://fixture.test/job', candidateDisplayName: 'Test Person', maxWords: 500};
  assert.ok(coverLetterBudget({...base, jobDescriptionText: ADVERT, candidateCertifications: certifications}).protectedWords > coverLetterBudget({...base, jobDescriptionText: 'Lead delivery.', candidateCertifications: certifications}).protectedWords);
  const payload = extra => JSON.parse(buildPolishingApiRequest({...base, selectedCvText: 'Led delivery.', draftPlainText: 'Dear Hiring Manager', letterTone: 'professional', webSearchEnabled: false, ...extra}, 'openai/gpt-6-luna').input.find(x => x.role === 'user').content.find(x => x.type === 'input_text').text);
  assert.equal(payload({jobDescriptionText: ADVERT, candidateCertifications: certifications}).clearanceLineAddedLocally, true);
  assert.equal(payload({jobDescriptionText: 'Lead delivery.', candidateCertifications: certifications}).clearanceLineAddedLocally, undefined);
});

test('at most two scenarios per employer are kept, the best two, with a note', () => {
  assert.equal(MAX_SCENARIOS_PER_ORGANISATION, 2);
  const s = (id, approvedWording) => ({id, organisation: 'Example Data', approvedWording, period: '2026', evidenceState: 'user-confirmed'});
  const jd = 'Delivery Manager: forecast project costs monthly, manage RAID and report to stakeholders.';
  const r = selectScenariosForRole([s('a', 'I forecast project costs monthly for stakeholders.'), s('b', 'I managed RAID and reported to stakeholders.'), s('c', 'I coached a team.')], jd);
  assert.deepEqual(r.kept.map(x => x.id).sort(), ['a', 'b']);
  assert.deepEqual(r.dropped.map(x => x.id), ['c']);
  assert.match(r.warnings.join(' '), /Only the 2 best-matching scenarios per employer are used.*1 more left out for: Example Data/);
});

test('both prompts ask for short bullets', async () => {
  for (const file of ['../../src/infrastructure/refinement/perplexity-cover-letter-refinement-adapter.js', '../../src/application/cover-letter-quality-v2.js'])
    assert.match(await readFile(new URL(file, import.meta.url), 'utf8'), /Keep each evidence bullet to about 40 words/, file);
});

class Element{constructor(tag='div'){this.tag=tag;this.children=[];this.dataset={};this.style={};this.checked=false;this.textContent='';this.listeners={};}append(...n){this.children.push(...n);}appendChild(n){this.children.push(n);}replaceChildren(...n){this.children=n;}querySelectorAll(selector){const a=[];const walk=n=>{if(n.tag==='input'&&(!selector.includes(':checked')||n.checked))a.push(n);for(const c of n.children)walk(c);};for(const c of this.children)walk(c);return a;}addEventListener(n,fn){this.listeners[n]=fn;}dispatchEvent(e){this.listeners[e.type]?.(e);return true;}}
const text = n => [n.textContent, ...n.children.map(text)].join(' ');
async function picker(saved) {
  const code = await readFile(new URL('../../src/interfaces/http/scenario-polishing-controls.js', import.meta.url), 'utf8'), box = new Element(), status = new Element(), field = new Element('input');
  const ref = i => ({assignmentId: 'a', scenarioId: 's' + i, proof: 'a'.repeat(64)});
  field.value = JSON.stringify(saved); field.dispatchEvent = () => {};
  const form = {dataset: {}, querySelector: s => s.includes('scenarioSelections') ? field : null}, controls = {};
  for (const key of ['refresh', 'clear', 'save']) controls['[data-scenario-' + key + ']'] = new Element('button');
  const root = {dataset: {reviewId: 'r'}, closest: () => form, querySelector: s => s === '[data-scenario-status]' ? status : s === '[data-scenario-choices]' ? box : s === 'legend' ? new Element('legend') : controls[s]};
  const catalogue = [0, 1, 2].map(i => ({reference: ref(i), assignmentLabel: 'Org ' + i, label: 'S' + i, evidenceState: 'user-confirmed', approvedWording: 'W', relevance: 5 - i, reasons: [], suggested: i < 2}));
  vm.runInNewContext(code, {document: {querySelector: () => root, createElement: t => new Element(t)}, Event: class { constructor(type) { this.type = type; } }, TextEncoder,
    fetch: async () => ({ok: true, json: async () => ({ok: true, available: true, selectionSaved: true, savedVersion: 'v1', maxEvidenceBytes: 131072, choices: catalogue, advert: {role: null, sectors: [], clearanceRequired: false, uncovered: [], suggestedCount: 2}})})});
  await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));
  return {box, ref, field};
}

test('the picker says when a saved selection differs from the suggestion, and never replaces it', async () => {
  const ref = i => ({assignmentId: 'a', scenarioId: 's' + i, proof: 'a'.repeat(64)});
  const differs = await picker([ref(2)]);
  assert.match(text(differs.box), /Your saved selection differs from this suggestion and is kept as it is/);
  assert.deepEqual(JSON.parse(differs.field.value).map(r => r.scenarioId), ['s2']);
  const same = await picker([ref(0), ref(1)]);
  assert.doesNotMatch(text(same.box), /differs from this suggestion/);
});

test('an organisation name the AI wrote in capitals is put back to the application\'s spelling', async () => {
  const {restoreOrganisationCase} = await import('../../src/application/compose-outreach-letter.js');
  assert.equal(restoreOrganisationCase('ROLLS-ROYCE’s value and ROLLS ROYCE work at Rolls-Royce.', 'Rolls-Royce'), 'Rolls-Royce’s value and ROLLS ROYCE work at Rolls-Royce.');
  assert.equal(restoreOrganisationCase('EXAMPLE ENGINEERING LTD-ish, EXAMPLE ENGINEERINGS and Example engineering.', 'Example Engineering'), 'Example Engineering LTD-ish, EXAMPLE ENGINEERINGS and Example engineering.');
  assert.equal(restoreOrganisationCase('Work at BP.', 'BP'), 'Work at BP.');
  assert.equal(restoreOrganisationCase('Text.', ''), 'Text.');
  assert.match(letter({draft: 'EXAMPLE ENGINEERING’s values fit.\n\nI am a strong fit for the role.'}), /Example Engineering’s values fit\./);
});
