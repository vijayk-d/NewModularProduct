import test from 'node:test';
import assert from 'node:assert/strict';
import {peopleSearchOrganisation, roleNamesOrganisation} from '../../src/domain/outreach/people-search-scope.js';
import {createRecruiterContactImportService} from '../../src/application/import-recruiter-contacts.js';

const search = keywords => 'https://www.linkedin.com/search/results/people/?keywords=' + encodeURIComponent(keywords) + '&origin=GLOBAL_SEARCH_HEADER';

test('the organisation is read only from a global people search the app built', () => {
  assert.equal(peopleSearchOrganisation(search('Marston Holdings, London, Director')), 'Marston Holdings');
  assert.equal(peopleSearchOrganisation('https://www.linkedin.com/company/marston-holdings/people/?keywords=director'), '');
  assert.equal(peopleSearchOrganisation(search('Marston Holdings') + '&currentCompany=%5B%221234%22%5D'), '');
  assert.equal(peopleSearchOrganisation('https://evil.test/search/results/people/?keywords=Acme'), '');
  assert.equal(peopleSearchOrganisation('not a url'), '');
});

test('a role names the organisation regardless of case, punctuation and suffixes', () => {
  assert.equal(roleNamesOrganisation('Head of Delivery at MARSTON', 'Marston Holdings Ltd'), true);
  assert.equal(roleNamesOrganisation('Programme Director | Marston Holdings', 'Marston Holdings'), true);
  assert.equal(roleNamesOrganisation('Director at Acme & Co', 'Acme and Co'), true);
  assert.equal(roleNamesOrganisation('Director at Marstons Brewery', 'Marston Holdings'), false);
  assert.equal(roleNamesOrganisation('Ex-consultant, worked with several councils', 'Marston Holdings'), false);
  assert.equal(roleNamesOrganisation('', 'Marston Holdings'), false);
});

function fakeStore() {
  const calls = [];
  return {calls, async upsertMany({organisationId, incomingContacts}) { calls.push({organisationId, incomingContacts}); return {imported: incomingContacts.length, duplicates: 0}; }};
}
const person = (firstName, role) => ({firstName, lastName: 'Test', role, linkedinUrl: `https://www.linkedin.com/in/${firstName.toLowerCase()}-test/`});

test('global people search imports keep only people whose role names the organisation', async () => {
  const store = fakeStore(), service = createRecruiterContactImportService({contactStore: store});
  const result = await service.import({sourceUrl: search('Marston Holdings, London, Director'), emailDomain: 'marston.test',
    recruiters: [person('Alex', 'Director of Operations at Marston Holdings'), person('Sam', 'Director at Another Firm')]});
  assert.equal(result.imported, 1);
  assert.equal(result.notAtOrganisation, 1);
  assert.deepEqual(store.calls[0].incomingContacts.map(c => c.firstName), ['Alex']);
  const none = await service.import({sourceUrl: search('Marston Holdings, Director'), emailDomain: 'marston.test', recruiters: [person('Jo', 'Director at Elsewhere')]});
  assert.deepEqual([none.ok, none.imported, none.notAtOrganisation], [true, 0, 1]);
  assert.equal(store.calls.length, 1, 'nothing is stored when no one is at the organisation');
});

test('company People tab imports are not filtered', async () => {
  const store = fakeStore(), service = createRecruiterContactImportService({contactStore: store});
  const result = await service.import({sourceUrl: 'https://www.linkedin.com/company/marston-holdings/people/?keywords=director', emailDomain: 'marston.test', recruiters: [person('Alex', 'Head of Delivery')]});
  assert.equal(result.imported, 1);
  assert.equal(result.notAtOrganisation, 0);
});
