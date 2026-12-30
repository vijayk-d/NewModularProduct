import test from 'node:test';
import assert from 'node:assert/strict';
import {removeSearchMarkers, cleanSearchResult, linkKinds} from '../../src/domain/cover-letter/search-markers.js';
import {formatRefinementFailure, describeRefinementFailure} from '../../src/application/refinement-error-details.js';
import {createPerplexityCoverLetterRefinementAdapter} from '../../src/infrastructure/refinement/perplexity-cover-letter-refinement-adapter.js';

const clean = text => removeSearchMarkers(text).text;

test('citations left by web search are removed and the wording stays', () => {
  for (const [before, after] of [
    ['Harwick puts members first [1].', 'Harwick puts members first.'],
    ['Harwick puts members first.[web:3][cite:4, 5]', 'Harwick puts members first.'],
    ['Harwick puts members first【4†source】.', 'Harwick puts members first.'],
    ['Members first \uE200cite\uE202turn0search1\uE201.', 'Members first.'],
    ['Members first ([harwick.test](https://harwick.test/about?utm_source=openai)).', 'Members first.'],
    ['Members first ([a.test](https://a.test/x); [b.test](https://b.test/y)).', 'Members first.'],
    ['I value [Harwick](https://harwick.test) and its aims.', 'I value Harwick and its aims.'],
    ['Members first (https://harwick.test/about).', 'Members first.']
  ]) { assert.equal(clean(before), after); assert.deepEqual(linkKinds(after), []); }
});

test('ordinary wording is untouched, and an address inside a sentence is still there to be rejected', () => {
  for (const text of ['Dear {{firstname}},\n\n• At Orbit (2019-2021), I cut lead time by 30% [approx].\n\nI led delivery worth £2M.', 'See https://harwick.test for more.']) assert.deepEqual(removeSearchMarkers(text), {text, removed: 0});
});

test('the audit and highlight quotes are cleaned with the letter, so they still match it', () => {
  const {result, removed} = cleanSearchResult({proposedDraft: 'I led delivery [1] for Orbit.', evidenceAudit: {version: 'v', claims: [{draftQuote: 'I led delivery [1] for Orbit.', evidence: [{quote: 'kept [1]'}]}]}, highlightSelections: [{text: 'led delivery', context: 'I led delivery [1] for Orbit.', evidenceQuote: 'kept [1]'}]});
  assert.equal(removed, 1);
  assert.ok(result.proposedDraft.includes(result.evidenceAudit.claims[0].draftQuote) && result.proposedDraft.includes(result.highlightSelections[0].context));
  assert.deepEqual([result.evidenceAudit.claims[0].evidence[0].quote, result.highlightSelections[0].evidenceQuote], ['kept [1]', 'kept [1]'], 'source quotes are not altered');
});

const polish = async draft => {
  let calls = 0;
  const adapter = createPerplexityCoverLetterRefinementAdapter({apiKey: 'test', fetchImpl: async () => { calls++; return {ok: true, status: 200, headers: {get: () => null}, json: async () => ({output_parsed: {proposedDraft: draft, appliedResearchPointIds: [], omittedResearchPointIds: [], suggestedResearchPoints: [], warnings: []}})}; }});
  const request = {draftPlainText: 'I led delivery.', jobDescriptionSummary: 'Delivery Manager', applicationJobTitle: 'Delivery Manager', organisationName: 'Harwick', jobAdvertLink: 'https://example.test/job', candidateDisplayName: 'Sam LEE', protectOutreachStructure: true, selectedCvHighlights: [], selectedResearchPoints: [], companyValues: [], maxWords: 400};
  try { return {proposal: await adapter.refine(request), calls: () => calls}; } catch (error) { return {error, calls: () => calls}; }
};

test('a paid answer with citations is kept, and you are told what was removed', async () => {
  const {proposal, error, calls} = await polish('I led squad delivery for members ([harwick.test](https://harwick.test/a)). I coach teams [2].');
  assert.equal(error, undefined);
  assert.match(proposal.proposedDraft, /I led squad delivery for members\. I coach teams\./);
  assert.match(proposal.proposedDraft, /Role details: https:\/\/example\.test\/job/, 'the advert link stays');
  assert.ok(proposal.warnings.some(w => /^Web search left 2 citation/.test(w)));
  assert.equal(calls(), 1);
});

test('a web address in a sentence is still rejected; the message says what was found, never the wording', async () => {
  const {error, calls} = await polish('I led squad delivery. PRIVATEWORDS are at https://harwick.test/private today.');
  assert.equal(error.code, 'REFINEMENT_BODY_LINK_REJECTED');
  assert.deepEqual(describeRefinementFailure(error).linkKinds, ['web address']);
  const message = formatRefinementFailure(error);
  assert.match(message, /Found: web address\. To avoid it, untick "Allow web search during polishing"/);
  assert.doesNotMatch(message + JSON.stringify(describeRefinementFailure(error)), /PRIVATEWORDS|harwick/);
  assert.equal(calls(), 1, 'no automatic paid retry');
});
