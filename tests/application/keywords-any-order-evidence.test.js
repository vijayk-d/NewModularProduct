import test from 'node:test';
import assert from 'node:assert/strict';
import {keywordReport} from '../../src/application/letter-keywords.js';

// Synthetic evidence and requirements only.
const evidence = [
  {text: 'At Example Insurance, I delivered a £2M portfolio on time through structured RAID management and proactive risk mitigation.', source: 'Approved scenario'},
  {text: 'At Example Bank, I met regulatory deadlines in a financial services firm through governance and change controls.', source: 'Approved scenario'}
];
const req = (term, category = 'responsibility', priority = 'essential') => ({term, category, priority, aliases: []});
const group = (report, term) => ['inLetter', 'missingBacked', 'missingUnbacked', 'lowValue'].find(g => report.groups[g].some(t => t.term === term));

test('evidence backs a requirement when one line holds all its key words in any order', () => {
  const r = keywordReport({requirements: [req('manage delivery risks'), req('governance and controls'), req('financial-services environment', 'skill')], letterText: 'Dear Sam,', evidence});
  for (const term of ['manage delivery risks', 'governance and controls', 'financial-services environment']) assert.equal(group(r, term), 'missingBacked', term);
});

test('the looser match never backs a claim, a single word, or words spread over different lines', () => {
  const r = keywordReport({requirements: [req('financial services', 'sector'), req('Kanban', 'method'), req('insurance governance', 'responsibility')], letterText: 'Dear Sam,', evidence});
  assert.equal(group(r, 'financial services'), 'missingBacked', 'written exactly in the evidence, so backed as before');
  assert.equal(group(r, 'Kanban'), 'missingUnbacked');
  assert.equal(group(r, 'insurance governance'), 'missingUnbacked');
});

test('a sector claim still needs the exact wording', () => {
  const r = keywordReport({requirements: [req('services financial', 'sector')], letterText: 'Dear Sam,', evidence});
  assert.equal(group(r, 'services financial'), 'missingUnbacked');
});
