import test from 'node:test';
import assert from 'node:assert/strict';
import {stakeholderSearchLinks,linkedInCompanySlug} from '../../src/interfaces/http/rendering.js';
test('both LinkedIn routes are produced',()=>{
 const r=stakeholderSearchLinks({organisationName:'Mott MacDonald',jobLocation:'Reading, England, United Kingdom',organisationUrl:'https://www.linkedin.com/company/mott-macdonald/'});
 assert.equal(r.global[0].url,'https://www.linkedin.com/search/results/people/?keywords=Mott%20MacDonald%2C%20Reading%2C%20England%2C%20United%20Kingdom%2C%20Director&origin=GLOBAL_SEARCH_HEADER');
 assert.equal(r.company[0].url,'https://www.linkedin.com/company/mott-macdonald/people/?facetGeoRegion=101165590&keywords=director');
 assert.ok(r.company.every(c=>c.url.includes('/people/?facetGeoRegion=101165590&keywords=')));
 assert.equal(r.company.length,4);assert.equal(r.slugGuessed,false);
});
test('slug from stakeholder source, else guessed from name',()=>{
 assert.equal(linkedInCompanySlug('','https://uk.linkedin.com/company/version-1/people/'),'version-1');
 const g=stakeholderSearchLinks({organisationName:'Mott MacDonald'});assert.equal(g.slug,'mott-macdonald');assert.equal(g.slugGuessed,true);
 assert.deepEqual(stakeholderSearchLinks({}).company,[]);
});
test("LinkedIn's /company/unavailable/ placeholder is not a company: the People tab links use the organisation name instead",()=>{
 assert.equal(linkedInCompanySlug('https://www.linkedin.com/company/unavailable/'),'');
 assert.equal(linkedInCompanySlug('https://www.linkedin.com/company/Unavailable','https://www.linkedin.com/company/archer-group/people/'),'archer-group','the next real company link is used');
 const r=stakeholderSearchLinks({organisationName:'Archer Ltd',organisationUrl:'https://www.linkedin.com/company/unavailable/'});
 assert.equal(r.slug,'archer-ltd');assert.equal(r.slugGuessed,true);
 assert.ok(r.company.every(l=>!l.url.includes('/company/unavailable')),'no link to the placeholder');
 assert.equal(r.company[0].label,'Directors');
});
test('an organisation name that is the job title builds no Company People links and is flagged',()=>{
 const r=stakeholderSearchLinks({organisationName:'Agile Delivery Manager',jobTitle:' agile delivery  manager',organisationUrl:'https://www.linkedin.com/company/unavailable/'});
 assert.equal(r.nameIsJobTitle,true);assert.deepEqual(r.company,[]);assert.equal(r.slug,'');
 const real=stakeholderSearchLinks({organisationName:'Agile Delivery Manager',jobTitle:'Agile Delivery Manager',organisationUrl:'https://www.linkedin.com/company/example-travel/'});
 assert.equal(real.nameIsJobTitle,false,'a real company link still wins');assert.equal(real.slug,'example-travel');
});
