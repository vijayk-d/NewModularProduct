import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {selectScenariosForRole, evidenceBulletWarnings, MAX_EVIDENCE_BULLETS} from '../../src/application/evidence-bullet-policy.js';

// Synthetic organisations and evidence only.
const jd = 'Delivery Manager: manage suppliers, RAID, budgets and introduce new services into live operations.';
const s = (id, organisation, approvedWording, period = '') => ({id, organisation, approvedWording, period, evidenceState: 'user-confirmed'});
const six = [
  s('a', 'EXAMPLE BANK', 'I managed RAID and budgets for a £2M portfolio.', '2024–2025'),
  s('b', 'NORTH ENERGY', 'I introduced new services into live operations.', '2019–2022'),
  s('c', 'WEST MEDIA', 'I ran PI planning for distributed squads.', '2022–2023'),
  s('d', 'EAST INSURANCE', 'I managed suppliers and budgets across squads.', '2023–2024'),
  s('e', 'SOUTH RETAIL', 'I coached a team.', '2016–2017'),
  s('f', '', 'I brought order to a backlog of hundreds of items.')
];

test('at most four organisations are kept, the least relevant are named, and evidence with no employer is left out', () => {
  assert.equal(MAX_EVIDENCE_BULLETS, 4);
  const r = selectScenariosForRole(six, jd);
  assert.deepEqual(r.kept.map(x => x.id), ['a', 'd', 'c', 'b']);
  assert.deepEqual(r.dropped.map(x => x.id).sort(), ['e', 'f']);
  const w = r.warnings.join(' ');
  assert.match(w, /1 selected scenario\(s\) have no employer, so they were left out: "I brought order to a backlog/);
  assert.match(w, /To keep the letter to 4 evidence bullets.*left out: SOUTH RETAIL/);
});

test('two scenarios from one organisation still count as one bullet', () => {
  const r = selectScenariosForRole([...six.slice(0, 4), s('a2', 'EXAMPLE BANK', 'I reported weekly financial data.', '2024–2025')], jd);
  assert.equal(r.kept.length, 5);
  assert.equal(r.dropped.length, 0);
  assert.match(r.warnings.join(' '), /EXAMPLE has 2 selected scenarios/);
});

test('only evidence with no employer gives an empty selection with a note', () => {
  const r = selectScenariosForRole([six[5]], jd);
  assert.deepEqual(r.kept, []);
  assert.equal(r.dropped.length, 1);
  assert.match(r.warnings[0], /no employer/);
});

test('names in capitals are flagged, but acronyms and the sign-off are not', () => {
  const draft = ['I am applying for the Delivery Manager role at ROLLS-ROYCE.', '• At EXAMPLE BANK, I managed RAID and GDPR work for £2M.', '• At BP, I led delivery.', 'Warm regards,', 'Test PERSON'].join('\n');
  const w = evidenceBulletWarnings(draft, []).join(' ');
  assert.match(w, /Written in capitals: ROLLS-ROYCE, EXAMPLE BANK\./);
  assert.doesNotMatch(w, /PERSON|RAID|GDPR/);
  assert.doesNotMatch(evidenceBulletWarnings('• At Example Bank, I led delivery.\nKind regards,\nTest PERSON', []).join(' '), /capitals/);
});

test('both letter prompts ask for normal-case names and at most four bullets', () => {
  for (const file of ['../../src/infrastructure/refinement/perplexity-cover-letter-refinement-adapter.js', '../../src/application/cover-letter-quality-v2.js']) {
    const text = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(text, /Write every organisation name in normal case as the organisation itself writes it \(for example Rolls-Royce, LexisNexis/, file);
    assert.match(text, /never more than four (?:• evidence )?bullets in total/, file);
  }
});
