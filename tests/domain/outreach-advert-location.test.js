import test from 'node:test';
import assert from 'node:assert/strict';
import {isUkLocation, placeOf, peopleTabLocation, UK_GEO_REGION} from '../../src/domain/outreach/advert-location.js';
import {stakeholderSearchLinks} from '../../src/interfaces/http/stakeholder-search-links.js';

test('UK adverts: country, nation, city, county or no place at all', () => {
  for (const l of ['', 'United Kingdom', 'London, England, United Kingdom', 'Manchester', 'Hybrid (Leeds)', 'Remote', 'Remote - UK', 'Edinburgh, Scotland',
    'Belfast', 'Reading, Berkshire', 'Surrey', 'Cardiff, Wales', 'GB', 'Canary Wharf, London', 'Milton Keynes / Remote'])
    assert.equal(isUkLocation(l), true, l);
});

test('adverts outside the UK keep their own place', () => {
  for (const l of ['Berlin, Germany', 'Dublin, Ireland', 'Amsterdam', 'New York, NY', 'Remote (United States)', 'Bengaluru, Karnataka, India', 'Paris'])
    assert.equal(isUkLocation(l), false, l);
  assert.equal(placeOf('Hybrid (Berlin, Germany)'), 'Berlin, Germany');
  assert.equal(placeOf('Remote (United States)'), 'United States');
  assert.deepEqual(peopleTabLocation('Dublin, Ireland'), {uk: false, geoRegion: '', place: 'Dublin, Ireland'});
  assert.deepEqual(peopleTabLocation('London'), {uk: true, geoRegion: UK_GEO_REGION, place: ''});
});

test('the Company People tab uses the UK region for a UK advert and the advert\'s place otherwise', () => {
  const uk = stakeholderSearchLinks({organisationName: 'Example Data', jobLocation: 'London, England, United Kingdom', organisationUrl: 'https://www.linkedin.com/company/example-data/'});
  assert.equal(uk.company[0].url, 'https://www.linkedin.com/company/example-data/people/?facetGeoRegion=101165590&keywords=director');
  assert.equal(uk.companyPlace, 'United Kingdom');
  const abroad = stakeholderSearchLinks({organisationName: 'Example Data', jobLocation: 'Hybrid (Berlin, Germany)', organisationUrl: 'https://www.linkedin.com/company/example-data/'});
  assert.deepEqual(abroad.company.map(c => c.url), ['director', 'head', 'talent', 'recruiter'].map(k =>
    'https://www.linkedin.com/company/example-data/people/?keywords=' + encodeURIComponent(k + ' Berlin Germany')));
  assert.ok(abroad.company.every(c => !c.url.includes('facetGeoRegion')), 'no UK filter');
  assert.equal(abroad.companyPlace, 'Berlin, Germany');
  assert.match(abroad.global[0].url, /Berlin%2C%20Germany%2C%20Director/, 'people search already uses the advert location');
  const fromAdvert = stakeholderSearchLinks({organisationName: 'Example Data', organisationUrl: 'https://www.linkedin.com/company/example-data/'}, 'Dublin, Ireland');
  assert.equal(fromAdvert.company[0].url, 'https://www.linkedin.com/company/example-data/people/?keywords=director%20Dublin%20Ireland', 'falls back to the advert\'s location');
});
