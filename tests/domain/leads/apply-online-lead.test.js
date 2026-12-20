import test from 'node:test';
import assert from 'node:assert/strict';
import {isApplyOnlineLead, leadLinks, linkKind, leadExcerpt, leadOrganisation, lookBackDays, checkAgainOn, isDue} from '../../../src/domain/leads/apply-online-lead.js';

import {CAREERS_REPLY} from '../../fixtures/apply-online-leads/careers-reply.js';

test('a careers-site or talent-community reply is a lead; a call request or a thank-you is not', () => {
  assert.equal(isApplyOnlineLead(CAREERS_REPLY), true);
  assert.equal(isApplyOnlineLead('Hi, we keep a talent pool. Join our talent community here.'), true);
  assert.equal(isApplyOnlineLead('Thanks Test, are you free for a call on Tuesday?'), false);
  assert.equal(isApplyOnlineLead('Thanks, I have passed your CV to the hiring manager.'), false);
  // Your own quoted words never make it a lead.
  assert.equal(isApplyOnlineLead('Thanks for your note.\n\nOn Mon, 14 Dec 2026 at 09:00, Test <t@mail.test> wrote:\n> please apply online'), false);
});

test('links are https only, from their own words, labelled, with a specific role first', () => {
  assert.deepEqual(leadLinks(CAREERS_REPLY).map(l => [l.url, l.kind, l.label]), [
    ['https://www.exampledata.test/careers/', 'careers', 'Careers page'],
    ['https://jobs.ashbyhq.com/exampledata/form/talent-community', 'talent-community', 'Talent community or job alerts']]);
  assert.equal(linkKind('https://boards.greenhouse.io/example/jobs/4567890'), 'role');
  assert.equal(linkKind('https://example.test/careers/agile-delivery-manager-123'), 'role');
  assert.equal(linkKind('https://careers.example.test/'), 'careers');
  assert.equal(linkKind('https://example.test/about'), 'other');
  const mixed = leadLinks('Apply online: http://insecure.test/jobs https://www.linkedin.com/company/x https://example.test/jobs/42-delivery-lead. Or see https://example.test/careers');
  assert.deepEqual(mixed.map(l => l.kind), ['role', 'careers']);
});

test('the excerpt keeps their words without greeting, sign-off, links or quoted text', () => {
  const text = leadExcerpt(CAREERS_REPLY);
  assert.match(text, /^Thank you for getting in touch/);
  assert.ok(!/https:|Hi Test|Best regards|mine\.test/.test(text));
  assert.ok(text.length <= 280);
});

test('organisation, look-back and check-again rules', () => {
  assert.equal(leadOrganisation('Example Data Ltd', 'careers@exampledata.test'), 'Example Data Ltd');
  assert.equal(leadOrganisation('', 'careers@exampledata.test'), 'Exampledata');
  assert.equal(leadOrganisation('', 'talent@careers.acme.test'), 'Acme');
  assert.deepEqual([lookBackDays(undefined), lookBackDays(30), lookBackDays(500), lookBackDays(-3)], [14, 30, 90, 14]);
  assert.equal(checkAgainOn(Date.parse('2026-12-18T10:05:00Z')), '2027-01-01');
  assert.equal(isDue({checkAgainOn: '2027-01-01'}, '2027-01-01'), true);
  assert.equal(isDue({checkAgainOn: '2027-01-01'}, '2026-12-31'), false);
  assert.equal(isDue({checkAgainOn: '2027-01-01', hidden: {reason: 'done'}}, '2027-02-01'), false);
});
