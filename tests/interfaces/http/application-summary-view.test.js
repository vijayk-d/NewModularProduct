import test from 'node:test';
import assert from 'node:assert/strict';
import {applicationName, applicationPageTitle, renderApplicationHeading} from '../../../src/interfaces/http/application-summary-view.js';

test('the heading names the role and organisation, with Application review as a label', () => {
  const html = renderApplicationHeading({role: 'Delivery Manager', organisation: 'Example Ltd'});
  assert.match(html, /<p class="application-heading__label">Application review<\/p>/);
  assert.match(html, /<h1 class="application-heading">Delivery Manager · Example Ltd<\/h1>/);
  assert.equal(applicationPageTitle({role: 'Delivery Manager', organisation: 'Example Ltd'}), 'Delivery Manager · Example Ltd — Application review');
});

test('missing or "Not specified" values fall back to the plain heading', () => {
  assert.equal(renderApplicationHeading({}), '<h1>Application review</h1>');
  assert.equal(applicationPageTitle({role: ' ', organisation: 'Not specified'}), 'Application review');
  assert.equal(applicationName({role: 'Delivery  Manager\n', organisation: ''}), 'Delivery Manager');
});

test('names are escaped', () => {
  assert.match(renderApplicationHeading({role: '<script>x</script>', organisation: 'A & B'}), /&lt;script&gt;x&lt;\/script&gt; · A &amp; B/);
});

test('polishing settings summary names each setting and leaves out empty ones', async () => {
  const {polishingSettingsSummary} = await import('../../../src/interfaces/http/application-summary-view.js');
  assert.equal(polishingSettingsSummary({relationship: 'Agency', length: 'Standard senior', model: 'Claude Haiku 5.5 (Anthropic) — $0.004 token subtotal', tone: 'Professional and evidence-led', scenarios: 2, references: 1, webSearch: true}),
    'Agency · Standard senior · Claude Haiku 5.5 (Anthropic) · Professional and evidence-led tone · 2 scenarios · 1 reference example · web search on');
  assert.equal(polishingSettingsSummary({}), 'Default settings');
});

test('finished-section summaries say what was chosen, and nothing when it is missing', async () => {
  const {finishedSectionSummary} = await import('../../../src/interfaces/http/application-summary-view.js');
  assert.equal(finishedSectionSummary('vacancy', {role: 'Delivery Manager', organisation: 'Example Ltd', location: 'Not specified'}), 'Delivery Manager · Example Ltd');
  assert.equal(finishedSectionSummary('email', {domain: 'example.com'}), 'Email domain: example.com');
  assert.equal(finishedSectionSummary('email', {domain: ' '}), '');
  assert.equal(finishedSectionSummary('cv', {cv: 'Project Manager'}), 'CV: Project Manager');
  assert.equal(finishedSectionSummary('tailored', {version: 'Version 2, built 14 Dec 2026'}), 'Tailored CV: Version 2, built 14 Dec 2026');
  assert.equal(finishedSectionSummary('other', {}), '');
});

test('long-list summaries (5c) count what is there and say nothing when it is empty', async () => {
  const {finishedSectionSummary: s} = await import('../../../src/interfaces/http/application-summary-view.js');
  assert.equal(s('contacts', {linked: 38, available: 12}), '38 linked contacts · 12 imported, not linked');
  assert.equal(s('contacts', {linked: 1, available: 0}), '1 linked contact');
  assert.equal(s('contacts', {linked: 0, available: 5}), '');
  assert.equal(s('organisation', {heading: 'Organisation contacts (23)'}), 'Organisation contacts (23)');
  assert.equal(s('history', {status: '1130 recorded sends'}), 'Sent history: 1130 recorded sends');
  assert.equal(s('history', {status: ''}), '');
  assert.equal(s('achievements', {count: 12}), '12 achievements selected');
  assert.equal(s('achievements', {count: 1}), '1 achievement selected');
  assert.equal(s('achievements', {count: 0}), '');
  assert.equal(s('import', {job: 'Lead Agile Delivery Manager'}), 'Imported advert: Lead Agile Delivery Manager');
  assert.equal(s('import', {}), 'Imported advert');
});
