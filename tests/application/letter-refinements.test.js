import test from 'node:test';
import assert from 'node:assert/strict';
import {selectScenariosForRole, evidenceBulletWarnings} from '../../src/application/evidence-bullet-policy.js';
import {letterStructurePolicy, STRUCTURED_LETTER_INSTRUCTIONS} from '../../src/application/structured-letter-policy.js';
import {EVIDENCE_ROI_POLICY} from '../../src/application/cover-letter-controls.js';
import {strongFitWarnings} from '../../src/application/strong-fit-check.js';
import {toPortalLetter} from '../../src/domain/cover-letter/portal-letter.js';
import {renderLinkedRoleOpening, linkedOpeningParts} from '../../src/domain/shared/linked-role-opening.js';

// Synthetic organisations and figures, no owner data.
const url = 'https://www.linkedin.com/jobs/view/4242123456/';
const letter = opening => 'Dear {{firstname}},\n\n' + opening + '\nRole details: ' + url + '\n\nBody.\n\nWarm regards,\nTest Candidate';
const portal = opening => { const plain = letter(opening); return toPortalLetter({plain, html: renderLinkedRoleOpening(plain)}); };

test('the strong-fit opening uses the agreed phrase, worded for the audience', () => {
  const direct = letterStructurePolicy().strongFit;
  assert.match(direct.openingExample, /and would be a valued asset to the organisation, bringing/);
  assert.match(direct.shapeExample, /valued asset to the organisation, bringing </);
  for (const advertiserRelationship of ['recruitment-intermediary', 'unknown']) {
    const s = letterStructurePolicy({advertiserRelationship}).strongFit;
    assert.match(s.openingExample, /valued asset to the team, bringing/);
    assert.doesNotMatch(s.shapeExample, /the organisation/);
  }
  assert.match(STRUCTURED_LETTER_INSTRUCTIONS, /only exception is the agreed opening phrase/);
});

test('the agreed phrase is not flagged as a future plan; a real plan still is', () => {
  const fit = 'I am a strong fit for the Delivery Lead role and would be a valued asset to the organisation, bringing delivery governance.';
  assert.deepEqual(strongFitWarnings(fit), []);
  assert.match(strongFitWarnings(fit + ' I would improve reporting.').join(' '), /future plan/);
});

test('the opening paragraph links the role to evidenced work instead of listing the advert', () => {
  const {instruction} = letterStructurePolicy().opening;
  assert.match(instruction, /comparable work the candidate has led/);
  assert.match(instruction, /do not list the advert’s priorities back/);
});

test('the best match comes first, the rest stay newest first', () => {
  const s = (id, organisation, period, approvedWording) => ({id, organisation, period, approvedWording, evidenceState: 'user-confirmed'});
  const kept = selectScenariosForRole([
    s('new', 'Northwind', '2023 – present', 'I published a newsletter.'),
    s('mid', 'Contoso', '2019 – 2021', 'I ran workshops.'),
    s('old', 'Fabrikam', '2015 – 2017', 'I managed regulatory compliance deadlines through structured governance across banking squads.')
  ], 'Regulatory compliance deadlines, structured governance and banking squads.').kept;
  assert.deepEqual(kept.map(x => x.id), ['old', 'new', 'mid']);
  assert.match(EVIDENCE_ROI_POLICY, /best matches the job description first/);
});

test('one percentage in two bullets is flagged once, and dropping it from one is not then called activity-only', () => {
  const w = evidenceBulletWarnings('• At Northwind, I cut spend by 40%.\n• At Contoso, I reduced reliance on suppliers by 40%.', []);
  assert.equal(w.length, 1);
  assert.match(w[0], /40% appears in the NORTHWIND and CONTOSO bullets/);
  const scenarios = [{organisation: 'Contoso', approvedWording: 'I reduced reliance on suppliers by 40%.'}];
  assert.deepEqual(evidenceBulletWarnings('• At Northwind, I cut spend by 40%.\n• At Contoso, I reduced reliance on suppliers.', scenarios), []);
  assert.match(EVIDENCE_ROI_POLICY, /Never state the same percentage in two bullets/);
});

test('a bullet that does not say what I did is flagged', () => {
  assert.match(evidenceBulletWarnings('• At Contoso, planning I facilitated made delivery predictable.', []).join(' '), /does not read "At <Organisation>, I …"/);
  assert.deepEqual(evidenceBulletWarnings('• At Contoso, I facilitated planning.', []), []);
});

test('the portal copy says advertised on LinkedIn, in both forms', () => {
  const direct = portal('I am applying for the Delivery Lead opportunity at Example & Co (LinkedIn job 4242123456, Leeds, United Kingdom).');
  assert.equal(direct.ok, true);
  assert.match(direct.plain, /opportunity at Example & Co, advertised on LinkedIn\.\nRole details/);
  assert.match(direct.html, /<\/a> opportunity at Example &amp; Co, advertised on LinkedIn\./);
  const agency = portal('I am applying for the Delivery Lead opportunity advertised by Example (LinkedIn job 4242123456).');
  assert.match(agency.plain, /advertised by Example on LinkedIn\./);
  const unnamed = portal('I am applying for the Delivery Lead opportunity (LinkedIn job 4242123456).');
  assert.match(unnamed.plain, /opportunity, advertised on LinkedIn\./);
  assert.equal(linkedOpeningParts(unnamed.plain).role, 'Delivery Lead');
});

test('another site reference stays, and one-sided matches change neither form', () => {
  assert.match(portal('I am applying for the Delivery Lead opportunity at Example (reference AB-1, Leeds).').plain, /\(reference AB-1, Leeds\)/);
  const plain = 'I am applying for the Lead opportunity (LinkedIn job 4242123456).';
  assert.equal(toPortalLetter({plain, html: '<p>I am applying for the Lead opportunity (<b>LinkedIn</b> job 4242123456).</p>'}).plain, plain);
});
