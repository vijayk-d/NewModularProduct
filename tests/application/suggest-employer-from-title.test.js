import test from 'node:test';
import assert from 'node:assert/strict';
import {scenarioCatalogue, resolveScenarioSelection, employerFromTitle, employerFromWording} from '../../src/application/scenario-polishing.js';

// Synthetic library: most assignments name the employer only in their title, as real libraries often do.
const scenario = (id, wording) => ({id, revision: 1, assignment_revision: 1, data: {title: 'Scenario ' + id, approved: true, evidenceState: 'user-confirmed', confirmation: 'yes', approvedWording: wording}});
const assignments = [
  {id: 'a1', revision: 1, data: {title: 'EXAMPLE ENERGY — Programme Manager / Agile Coach'}, scenarios: [scenario('s1', 'I led agile coaching and scaled delivery methods (SAFe, Scrum) across distributed teams, aligning stakeholders.')]},
  {id: 'a2', revision: 1, data: {title: 'Example Bank — Agile Delivery Lead', employer: 'Example Bank'}, scenarios: [scenario('s2', 'I managed RAID and risk and budget control across squads, aligning stakeholders.')]},
  {id: 'a3', revision: 1, data: {title: 'EXAMPLE MEDIA - SAFe Scrum Master'}, scenarios: [scenario('s3', 'I prioritised the backlog and coached distributed teams through Scrum ceremonies.')]},
  {id: 'a4', revision: 1, data: {title: 'Untitled assignment'}, scenarios: [scenario('s4', 'At Example Retail, I managed RAID and risk for live service launches.')]},
  {id: 'a5', revision: 1, data: {title: 'Starter pack: Product Owner'}, scenarios: [scenario('s5', 'I prioritised the backlog by value and managed RAID and risk.')]}
];
const store = {list: () => ({items: assignments.map(a => ({id: a.id}))}), get: id => { const a = structuredClone(assignments.find(x => x.id === id)); a.scenarios = a.scenarios.map(s => ({...s, approvalCurrent: true})); return a; }};
const advert = 'Agile Delivery Lead. Coach teams in Scrum and SAFe across distributed and offshore teams. Manage RAID logs, risk and budget. Prioritise the backlog. Align stakeholders and launch services into live operation.';
const review = {formData: {jobTitle: 'Agile Delivery Lead', jobDescriptionText: advert}};

test('the employer is read from the assignment title or an "At X," opening when the employer field is blank', () => {
  assert.equal(employerFromTitle('BP — Programme Manager / Agile Coach / RTE'), 'BP');
  assert.equal(employerFromTitle('NHS BUSINESS SERVICES AUTHORITY — Agile Coach – Digital Transformation'), 'NHS BUSINESS SERVICES AUTHORITY');
  assert.equal(employerFromTitle('Starter pack: Product Owner'), '');
  assert.equal(employerFromTitle('Untitled assignment'), '');
  assert.equal(employerFromWording('At Example Retail, I managed RAID.'), 'Example Retail');
});

test('Tick suggested only suggests the closest scenarios even when their employer is only in the title', () => {
  const choices = scenarioCatalogue(store, review).choices;
  const suggested = choices.filter(c => c.suggested).map(c => c.reference.scenarioId).sort();
  assert.deepEqual(suggested, ['s1', 's2', 's3', 's4']);
  assert.ok(!choices.find(c => c.reference.scenarioId === 's5').suggested, 'a starter-pack template with no employer is not suggested');
  const picked = resolveScenarioSelection(store, choices.filter(c => c.suggested).map(c => c.reference));
  assert.deepEqual([...picked.organisations].sort(), ['EXAMPLE ENERGY', 'EXAMPLE MEDIA', 'Example Bank', 'Example Retail']);
  assert.ok(picked.organisations.every(Boolean), 'every selected scenario reaches the letter with its employer');
});
