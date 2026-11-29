import test from 'node:test';
import assert from 'node:assert/strict';
import { organisationContactsShouldOpen, organisationContactsHeading, countOrganisationContacts } from '../../src/interfaces/http/organisation-contacts-collapse.js';
import { renderRecruiterContacts } from '../../src/interfaces/http/rendering.js';

test('empty organisation contacts render collapsed with a zero count', () => {
  const html = renderRecruiterContacts([]);
  assert.match(html, /<details class="organisation-contact-details" data-contact-count="0">/);
  assert.match(html, /Organisation contacts <span class="organisation-contact-count">\(0\)<\/span>/);
  assert.match(html, /class="organisation-contact-summary-body"/);
});

test('organisation contacts with records render open with their count', () => {
  const html = renderRecruiterContacts([{ fullName: 'Synthetic One', linkedinUrl: 'https://www.linkedin.com/in/synthetic-one' }, { fullName: 'Synthetic Two', linkedinUrl: 'https://www.linkedin.com/in/synthetic-two' }]);
  assert.match(html, /<details class="organisation-contact-details" data-contact-count="2" open>/);
  assert.match(html, /\(2\)<\/span>/);
});

test('panel opens when contacts arrive and closes when the last one goes', () => {
  assert.equal(organisationContactsShouldOpen({ previousCount: 0, count: 1, open: false }), true);
  assert.equal(organisationContactsShouldOpen({ previousCount: 3, count: 0, open: true }), false);
});

test('panel the user opened is never collapsed automatically', () => {
  assert.equal(organisationContactsShouldOpen({ previousCount: 0, count: 0, open: true, userChoice: 'open' }), true);
  assert.equal(organisationContactsShouldOpen({ previousCount: 2, count: 0, open: true, userChoice: 'open' }), true);
});

test('panel keeps its state while the count stays on the same side of zero', () => {
  assert.equal(organisationContactsShouldOpen({ previousCount: 0, count: 0, open: true }), true);
  assert.equal(organisationContactsShouldOpen({ previousCount: 2, count: 5, open: false, userChoice: 'closed' }), false);
  assert.equal(organisationContactsShouldOpen({ previousCount: 0, count: 0, open: false }), false);
});

test('count heading and contact counting', () => {
  assert.equal(organisationContactsHeading(0), '(0)');
  assert.equal(organisationContactsHeading(-1), '(0)');
  assert.equal(organisationContactsHeading(4), '(4)');
  const row = (dataset) => ({ dataset });
  assert.equal(countOrganisationContacts([row({ contactId: 'a' }), row({ contactId: 'a' }), row({ clientKey: 'k' }), row({})]), 3);
  assert.equal(countOrganisationContacts([]), 0);
});
