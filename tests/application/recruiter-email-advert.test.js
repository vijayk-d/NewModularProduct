import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeWebImport, isRecruiterEmailAdvert, isWebAdvertId} from '../../src/application/web-advert-import.js';
import {importEmailRecruiter} from '../../src/application/import-email-recruiter.js';
import {composeOutreachLetter} from '../../src/application/compose-outreach-letter.js';

const email = extra => normalizeWebImport({channel: 'recruiter-email', recruiterName: 'Sam Recruiter', recruiterEmail: 'Sam.Recruiter@Agency.test', agencyName: 'Example Talent',
  jobTitle: 'Delivery Lead', jobDescriptionText: 'Synthetic description from a recruiter email for a delivery lead role, with agile teams and stakeholders.', ...extra}, {now: () => new Date(0), id: () => 'r'});

test('a recruiter emailed advert is stored with an internal link, the recruiter, and no guessed client', () => {
  const r = email();
  assert.equal(r.channel, 'recruiter-email'); assert.ok(isWebAdvertId(r.jobId)); assert.ok(isRecruiterEmailAdvert(r.jobAdvertLink));
  assert.deepEqual(r.recruiter, {name: 'Sam Recruiter', email: 'sam.recruiter@agency.test'});
  assert.deepEqual(r.endClient, {name: '', disclosed: false});
  assert.equal(r.advertiser.name, 'Example Talent');
  assert.equal(email({jobDescriptionText: 'Synthetic description from a recruiter email for a delivery lead role, with agile teams and stakeholders. Updated.'}).jobId, r.jobId, 'same recruiter and title: same advert');
  assert.notEqual(email({jobTitle: 'Programme Manager'}).jobId, r.jobId);
  assert.throws(() => email({recruiterEmail: 'not an email'}), /recruiter email/);
  assert.throws(() => email({jobAdvertLink: 'https://x.test'}), /Unsupported/);
  assert.throws(() => email({recruiterName: ''}), /Recruiter name is required/);
  assert.equal(isRecruiterEmailAdvert('https://www.reed.co.uk/jobs/1'), false);
});

test('the recruiter becomes a linked contact with the address typed, reused when it exists, never verified', async () => {
  const contacts = [], links = [];
  const store = {async listAll() { return structuredClone(contacts); }, async upsertMany({incomingContacts}) { contacts.push(...incomingContacts); }, async linkToReview(v) { links.push(v); }};
  const r = email();
  const first = await importEmailRecruiter({record: r, contactStore: store, reviewId: 'rev1', now: () => 1});
  assert.equal(contacts.length, 1);
  assert.equal(contacts[0].selectedEmail, 'sam.recruiter@agency.test'); assert.equal(contacts[0].verified, false); assert.equal(contacts[0].emailSource, 'manual');
  assert.equal(contacts[0].role, 'Recruiter, Example Talent');
  await importEmailRecruiter({record: r, contactStore: store, reviewId: 'rev2'});
  assert.equal(contacts.length, 1, 'reused, not duplicated');
  assert.deepEqual(links.map(l => l.reviewId), ['rev1', 'rev2']); assert.deepEqual(links[1].contactIds, first.contactIds);
  assert.deepEqual(await importEmailRecruiter({record: {...r, channel: undefined}, contactStore: store, reviewId: 'x'}), {count: 0, contactIds: []});
});

test('the letter to a recruiter who emailed thanks them and prints no link', () => {
  const r = email();
  const letter = composeOutreachLetter({draft: 'I led delivery across teams.\n\nI am a strong fit for the role.', jobTitle: 'Delivery Lead', organisationName: 'Example Talent', advertiserRelationship: 'recruitment-intermediary', advertUrl: r.jobAdvertLink, candidateName: 'Test Person'});
  assert.match(letter, /^Dear \{\{firstname\}\},\n\nThank you for getting in touch about the Delivery Lead opportunity\./);
  assert.ok(!/recruiter-email\.invalid|Role details/.test(letter));
});
