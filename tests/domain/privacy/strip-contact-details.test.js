import test from 'node:test';
import assert from 'node:assert/strict';
import {stripContactDetails, REMOVED} from '../../../src/domain/privacy/strip-contact-details.js';

// Synthetic CV text only: made-up names, numbers and addresses.
const CV = [
  'Alex Example',
  'Agile Delivery Manager',
  'alex.example@mail.test | 07700 900123 | linkedin.com/in/alex-example',
  '12 High Street',
  'Leeds LS1 4AB',
  'Email: alex@work.test',
  'Mobile – +44 7700 900456',
  'Tel: (020) 7946 0018',
  'Professional summary',
  'Led 12 Scrum teams across 3 programmes from 2015 to 2019, saving £1,200,000 (15%) and cutting lead time by 40 days.',
  'Delivered NHS digital services for 1.5 million users; ran PI planning for 120 people on 01/04/2021.',
  'Overseas contact: +91 98765 43210'
].join('\n');

test('email addresses, phone numbers and postal-address lines are removed', () => {
  const out = stripContactDetails(CV);
  for (const gone of ['alex.example@mail.test', '07700 900123', '12 High Street', 'LS1 4AB', 'alex@work.test', '7700 900456', '7946 0018', '98765 43210']) assert.ok(!out.includes(gone), gone);
  assert.match(out, /contact detail removed\] \| linkedin\.com\/in\/alex-example/);
  assert.match(out, new RegExp('Overseas contact: ' + REMOVED.replace(/[[\]]/g, '\\$&')));
});

test('names, headings, years, amounts, percentages, dates and the LinkedIn link stay', () => {
  const out = stripContactDetails(CV);
  for (const kept of ['Alex Example', 'Agile Delivery Manager', 'linkedin.com/in/alex-example', 'Professional summary',
    'Led 12 Scrum teams across 3 programmes from 2015 to 2019, saving £1,200,000 (15%) and cutting lead time by 40 days.',
    'Delivered NHS digital services for 1.5 million users; ran PI planning for 120 people on 01/04/2021.']) assert.ok(out.includes(kept), kept);
});

test('text without contact details is unchanged, and empty or missing text is safe', () => {
  const plain = 'Scaled Scrum across 8 teams.\nReduced costs by £250k in 2022.';
  assert.equal(stripContactDetails(plain), plain);
  assert.equal(stripContactDetails(''), '');
  assert.equal(stripContactDetails(undefined), '');
});
