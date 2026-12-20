import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPolishingApiRequest} from '../../src/infrastructure/refinement/perplexity-cover-letter-refinement-adapter.js';
import {buildEvidenceDraftApiRequest} from '../../src/infrastructure/refinement/perplexity-evidence-draft-adapter.js';

// Privacy review finding 2: the CV and LinkedIn profile text reach the AI without email, phone or postal address.
// Synthetic text only.
const CV = 'Test Person\ntest.person@mail.test | 07700 900123\n12 High Street\nLeeds LS1 4AB\nLed 12 Scrum teams, saving £1,200,000 in 2021.';
const PROFILE = 'Test Person\nContact: +44 7700 900456\nAgile Delivery Manager at Example Ltd since 2019.';
const userText = request => request.input.find(x => x.role === 'user').content.find(x => x.type === 'input_text').text;
const leaks = text => ['test.person@mail.test', '900123', 'High Street', 'LS1 4AB', '900456'].filter(s => text.includes(s));

test('cover-letter polishing sends the CV and profile without contact details, but keeps the evidence', () => {
  const text = userText(buildPolishingApiRequest({applicationJobTitle: 'Delivery Manager', organisationName: 'Example Engineering', jobAdvertLink: 'https://fixture.test/job',
    candidateDisplayName: 'Test Person', maxWords: 500, jobDescriptionText: 'Lead delivery.', selectedCvText: CV, candidateLinkedInText: PROFILE,
    draftPlainText: 'Dear Hiring Manager', letterTone: 'professional', webSearchEnabled: false}, 'openai/gpt-6-luna'));
  assert.deepEqual(leaks(text), []);
  const payload = JSON.parse(text);
  assert.match(payload.selectedCvText, /Led 12 Scrum teams, saving £1,200,000 in 2021\./);
  assert.match(payload.candidateLinkedInText, /Agile Delivery Manager at Example Ltd since 2019\./);
});

test('evidence drafting sends the CV without contact details', () => {
  const text = userText(buildEvidenceDraftApiRequest({assignment: {title: 'Example'}, scenario: {}, cvText: CV}, 'synthetic-model'));
  assert.deepEqual(leaks(text), []);
  assert.match(JSON.parse(text).cvText, /Led 12 Scrum teams/);
});
