import test from 'node:test';
import assert from 'node:assert/strict';
import {clearanceWarnings} from '../../src/application/strong-fit-check.js';
import {STRUCTURED_LETTER_INSTRUCTIONS} from '../../src/application/structured-letter-policy.js';
import {SENIOR_COVER_LETTER_INSTRUCTIONS} from '../../src/application/senior-cover-letter-instructions.js';

// Synthetic adverts, records and letters only.
const ADVERT = 'Must hold or be capable of obtaining a Full UK SC Clearance without any conditions.';
const certifications = ['PRINCE2® Practitioner', 'Certified SAFe® Program Consultant (SPC)', 'UK SC clearance held until September 2025 (Example Agency); SC-eligible with 10 years\' UK history'];

test('a clearance-required letter that leaves out the recorded status is flagged', () => {
  const w = clearanceWarnings({draft: 'I am a strong fit. I hold PRINCE2® and SPC.', jobDescriptionText: ADVERT, certifications});
  assert.equal(w.length, 1);
  assert.match(w[0], /asks for security clearance.*does not mention it/);
});

test('stating the recorded status passes; claiming a current clearance is flagged', () => {
  assert.deepEqual(clearanceWarnings({draft: 'I held UK SC clearance until September 2025 and am SC-eligible.', jobDescriptionText: ADVERT, certifications}), []);
  assert.match(clearanceWarnings({draft: 'I hold SC clearance and PRINCE2®.', jobDescriptionText: ADVERT, certifications}).join(' '), /hold clearance now.*not say it is current/);
  assert.deepEqual(clearanceWarnings({draft: 'I hold SC clearance.', jobDescriptionText: ADVERT, certifications: ['SC clearance (current, active)']}), []);
});

test('no clearance in the advert or the record means no clearance warning', () => {
  assert.deepEqual(clearanceWarnings({draft: 'A letter.', jobDescriptionText: 'Lead delivery.', certifications}), []);
  assert.deepEqual(clearanceWarnings({draft: 'A letter.', jobDescriptionText: ADVERT, certifications: ['PRINCE2®']}), []);
});

test('"SAFe-inspired" is flagged when a SAFe certification is held', () => {
  assert.match(clearanceWarnings({draft: 'I use Scrum, Kanban and SAFe-inspired approaches.', certifications}).join(' '), /SAFe-inspired.*Say SAFe/);
  assert.deepEqual(clearanceWarnings({draft: 'I use SAFe-inspired approaches.', certifications: ['PRINCE2®']}), []);
});

test('the strong-fit instruction leaves clearance to the local line, else states it naturally, and names SAFe', () => {
  for (const text of [[].concat(STRUCTURED_LETTER_INSTRUCTIONS).join(' '), [].concat(SENIOR_COVER_LETTER_INSTRUCTIONS).join(' ')]) {
    assert.match(text, /When clearanceLineAddedLocally is true, never mention security clearance or vetting anywhere/);
    assert.match(text, /natural first-person wording that keeps every recorded fact.*without copying the record verbatim.*never present a past or eligible status as a current clearance/);
    assert.match(text, /call the practice SAFe, never SAFe-inspired/);
  }
});
