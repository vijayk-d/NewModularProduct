import test from 'node:test';
import assert from 'node:assert/strict';
import {findRepeatApplications, titleKey, advertSimilarity, differentPlaces} from '../../src/domain/workflow/repeat-application.js';
import {savedApplications, createRepeatApplicationHandler} from '../../src/interfaces/http/repeat-application-http.js';

// Synthetic adverts only.
const advert = ['We are looking for a delivery manager to lead agile teams across our payments platform.',
  'You will run planning, manage risks and dependencies, report progress to senior stakeholders and coach squads.',
  'Experience of scaled agile, budget tracking and supplier management in a regulated environment is essential.',
  'This hybrid role is based in Leeds with two days a week in the office and offers a competitive package.'].join(' ');
const other = ['Our charity needs a fundraising officer to grow community income through events and partnerships.',
  'You will build relationships with donors, organise campaigns, prepare grant bids and track income against targets.',
  'Experience of supporter care, social media and event planning is welcome, and a full driving licence helps.'].join(' ');
const base = {id: 'new', organisationName: 'Example Bank plc', jobTitle: 'Senior Delivery Manager - Contract', jobDescriptionText: advert, jobAdvertLink: 'https://www.linkedin.com/jobs/view/4100000001/'};

test('titles ignore seniority, contract words and order; adverts compare by shared wording', () => {
  assert.deepEqual(titleKey('Senior Delivery Manager (Contract, 6 months)'), titleKey('Manager, Delivery'));
  assert.ok(advertSimilarity(advert, 'Reposted. ' + advert) > 0.9);
  assert.equal(advertSimilarity(advert, other), 0);
  assert.equal(advertSimilarity('short', 'short'), 0, 'too little text to judge');
});

test('the same role under another LinkedIn ID, an agency copy or the same link is flagged with reasons', () => {
  const past = [
    {id: 'repost', organisationName: 'Example Bank', jobTitle: 'Delivery Manager', jobDescriptionText: 'Reposted. ' + advert, jobAdvertLink: 'https://www.linkedin.com/jobs/view/4100000999/', savedAt: '2026-10-01'},
    {id: 'agency', organisationName: 'Hays', jobTitle: 'Agile Delivery Lead', jobDescriptionText: advert + ' Apply through Hays today.', jobAdvertLink: '', savedAt: '2026-09-01'},
    {id: 'link', organisationName: 'Someone', jobTitle: 'Other', jobDescriptionText: '', jobAdvertLink: 'https://linkedin.com/jobs/view/delivery-manager-at-example-4100000001?trk=x', savedAt: '2026-08-01'},
    {id: 'unrelated', organisationName: 'Example Charity', jobTitle: 'Fundraising Officer', jobDescriptionText: other, savedAt: '2026-07-01'},
    {id: 'other-role-same-org', organisationName: 'Example Bank', jobTitle: 'Data Engineer', jobDescriptionText: other, savedAt: '2026-07-02'},
    {id: 'new', organisationName: 'Example Bank', jobTitle: 'Delivery Manager', jobDescriptionText: advert}
  ];
  const found = findRepeatApplications(base, past);
  assert.deepEqual(found.map(f => f.id).sort(), ['agency', 'link', 'repost']);
  const repost = found.find(f => f.id === 'repost');
  assert.deepEqual(repost.reasons.slice(0, 2), ['same organisation', 'same job title']);
  assert.match(repost.reasons[2], /^advert text \d+% the same$/);
  assert.deepEqual(found.find(f => f.id === 'link').reasons, ['same advert link']);
  assert.equal(findRepeatApplications(base, past, {max: 1}).length, 1);
});

test('same organisation and title without advert text still warns; a different role there does not', () => {
  const c = {...base, jobDescriptionText: '', jobAdvertLink: ''};
  assert.deepEqual(findRepeatApplications(c, [{id: 'a', organisationName: 'EXAMPLE BANK', jobTitle: 'Delivery Manager (Hybrid)'}]).map(f => f.reasons), [['same organisation', 'same job title']]);
  assert.deepEqual(findRepeatApplications(c, [{id: 'b', organisationName: 'Example Bank', jobTitle: 'Programme Manager'}]), []);
  assert.deepEqual(findRepeatApplications(c, [{id: 'c', organisationName: 'Another Bank', jobTitle: 'Delivery Manager'}]), [], 'a common title alone is not a repeat');
});

test('the same role in a different location is not a repeat; remote, unknown or the same place still is', () => {
  assert.equal(differentPlaces('Leeds (Hybrid)', 'Manchester, UK'), true);
  assert.equal(differentPlaces('Leeds, West Yorkshire - Hybrid', 'leeds'), false);
  assert.equal(differentPlaces('Remote, UK', 'Leeds'), false, 'remote names no place');
  assert.equal(differentPlaces('', 'Leeds'), false, 'unknown is not a difference');
  const c = {...base, jobLocation: 'Leeds (Hybrid)'};
  const same = {id: 'm', organisationName: 'Example Bank', jobTitle: 'Delivery Manager', jobDescriptionText: advert, jobAdvertLink: 'https://www.linkedin.com/jobs/view/4100000555/'};
  assert.deepEqual(findRepeatApplications(c, [{...same, jobLocation: 'Manchester'}]), [], 'same company, advert and title but another city');
  assert.deepEqual(findRepeatApplications(c, [{...same, jobLocation: 'Leeds, England'}])[0].reasons.slice(0, 3), ['same organisation', 'same job title', 'same location']);
  assert.equal(findRepeatApplications(c, [{...same, jobLocation: ''}]).length, 1, 'no location saved: still warn');
  assert.equal(findRepeatApplications(c, [{...same, jobLocation: 'Manchester', jobAdvertLink: base.jobAdvertLink}]).length, 1, 'the very same advert link always warns');
});

test('the endpoint reads every saved application, changes nothing, and adds the outcome', async () => {
  const store = new Map([['new', {formData: base, createdAt: Date.UTC(2026, 11, 3)}], ['old', {formData: {...base, jobAdvertLink: 'https://www.linkedin.com/jobs/view/4100000777/'}, createdAt: Date.UTC(2026, 9, 1)}]]);
  assert.equal(savedApplications(store).length, 2);
  const sent = [];
  const handler = createRepeatApplicationHandler({store, sendJson: (res, status, body) => sent.push({status, body}), sendText() {}, outcomeFor: id => id === 'old' ? {label: 'Rejected'} : null});
  assert.equal(await handler({method: 'GET'}, {}, new URL('http://x/api/reviews/new/repeats')), true);
  assert.equal(sent[0].status, 200);
  assert.deepEqual(sent[0].body.repeats.map(r => [r.id, r.savedAt, r.outcome]), [['old', '2026-10-01', 'Rejected']]);
  assert.equal(await handler({method: 'POST'}, {}, new URL('http://x/api/reviews/new/repeats')), false, 'read-only');
  await handler({method: 'GET'}, {}, new URL('http://x/api/reviews/missing/repeats'));
  assert.equal(sent[1].status, 404);
});
