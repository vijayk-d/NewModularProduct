import test from 'node:test';
import assert from 'node:assert/strict';
import {outreachClosing, outreachIntro, isPublicSectorEmployer, isClosingParagraph, DIRECT_EMPLOYER_CLOSING, DIRECT_EMPLOYER_CLOSINGS, RECRUITER_CLOSING, PUBLIC_SECTOR_CLOSING, PROACTIVE_INTRO, PUBLIC_SECTOR_INTRO} from '../../src/domain/cover-letter/outreach-closing.js';
import {composeOutreachLetter, OUTREACH_REDIRECTION} from '../../src/application/compose-outreach-letter.js';
import {toPortalLetter} from '../../src/domain/cover-letter/portal-letter.js';
import {coverLetterBudget} from '../../src/application/cover-letter-budget.js';

// Synthetic organisations, adverts and letters only. No network.
const compose = extra => composeOutreachLetter({draft: 'I led delivery across teams.\n\nI am a strong fit for the role.', jobTitle: 'Delivery Manager', organisationName: 'Example Engineering', advertUrl: 'https://fixture.test/job', candidateName: 'Test Person', ...extra});
const closingOf = letter => letter.split('\n\n').at(-2);

test('each audience gets its own closing', () => {
  assert.ok(DIRECT_EMPLOYER_CLOSINGS.includes(outreachClosing({relationship: 'direct-employer', organisationName: 'Example Engineering'})));
  assert.equal(outreachClosing({relationship: 'recruitment-intermediary', organisationName: 'Example Recruitment'}), RECRUITER_CLOSING);
  assert.equal(outreachClosing({relationship: 'direct-employer', organisationName: 'Example NHS Trust'}), PUBLIC_SECTOR_CLOSING);
  assert.equal(outreachClosing({relationship: 'unknown', jobDescriptionText: 'Apply through Civil Service Jobs.'}), PUBLIC_SECTOR_CLOSING);
  assert.equal(outreachClosing({relationship: 'recruitment-intermediary', organisationName: 'Example Recruitment', jobDescriptionText: 'Our client, a Civil Service department, needs a Delivery Manager.'}), RECRUITER_CLOSING, 'an agency is never bound by the public-sector process');
});

test('public sector is recognised narrowly: a private firm that mentions clearance or the NHS is not', () => {
  for (const name of ['HM Revenue and Customs', 'Home Office', 'Department for Example', 'Ministry of Justice', 'Example County Council', 'NS&I', 'HMRC']) assert.equal(isPublicSectorEmployer({organisationName: name}), true, name);
  for (const advert of ['Salary on Agenda for Change Band 8a.', 'We assess using Success Profiles.', 'Membership of the Civil Service Pension scheme.']) assert.equal(isPublicSectorEmployer({organisationName: 'Example', jobDescriptionText: advert}), true, advert);
  assert.equal(isPublicSectorEmployer({organisationName: 'Rolls-Royce', jobDescriptionText: 'Must hold or obtain UK SC clearance. Our clients include government and the NHS.'}), false);
  assert.equal(isPublicSectorEmployer({organisationName: 'Councillor Software Ltd'}), false);
  assert.equal(isPublicSectorEmployer({}), false);
});

test('the composed letter ends with the audience closing, never repeated, even from an older letter', () => {
  assert.equal(closingOf(compose({})), outreachClosing({organisationName: 'Example Engineering', seed: 'Delivery Manager'}));
  assert.equal(closingOf(compose({advertiserRelationship: 'recruitment-intermediary', organisationName: 'Example Recruitment'})), RECRUITER_CLOSING);
  assert.equal(closingOf(compose({organisationName: 'Example Borough Council'})), PUBLIC_SECTOR_CLOSING);
  assert.equal(closingOf(compose({jobDescriptionText: 'Apply via Civil Service Jobs.'})), PUBLIC_SECTOR_CLOSING);
  for (const old of [OUTREACH_REDIRECTION, ...DIRECT_EMPLOYER_CLOSINGS, RECRUITER_CLOSING, PUBLIC_SECTOR_CLOSING]) {
    const letter = compose({draft: 'I led delivery across teams.\n\n' + old, organisationName: 'Example Borough Council'});
    assert.equal(letter.split('\n\n').filter(isClosingParagraph).length, 1, old.slice(0, 30));
    assert.equal(closingOf(letter), PUBLIC_SECTOR_CLOSING);
  }
});

test('every closing is short and makes no claim about the candidate', () => {
  for (const c of [...DIRECT_EMPLOYER_CLOSINGS, RECRUITER_CLOSING, PUBLIC_SECTOR_CLOSING]) {
    assert.ok(c.split(/\s+/).length <= 70, c);
    assert.doesNotMatch(c, /ATS|talent|clearance|£|\d+%/);
  }
});

test('the word budget uses the shorter public-sector closing', () => {
  const base = {protectOutreachStructure: true, applicationJobTitle: 'Delivery Manager', jobAdvertLink: 'https://fixture.test/job', candidateDisplayName: 'Test Person', maxWords: 500};
  assert.ok(coverLetterBudget({...base, organisationName: 'Example Borough Council'}).protectedWords < coverLetterBudget({...base, organisationName: 'Example Engineering'}).protectedWords);
});

test('the career-portal copy drops redirection closings but keeps the public-sector one', () => {
  for (const close of [...DIRECT_EMPLOYER_CLOSINGS, RECRUITER_CLOSING]) {
    const r = toPortalLetter({plain: `Dear Sam,\n\nBody.\n\n${close}\n\nKind regards`, html: `<p>Dear Sam,</p><p>Body.</p><p>${close}</p><p>Kind regards</p>`});
    assert.equal(r.ok, true); assert.equal(r.closingRemoved, true);
    assert.ok(!r.plain.includes(close) && !r.html.includes(close));
  }
  const kept = toPortalLetter({plain: `Dear Sam,\n\nBody.\n\n${PUBLIC_SECTOR_CLOSING}\n\nKind regards`, html: `<p>Dear Sam,</p><p>Body.</p><p>${PUBLIC_SECTOR_CLOSING}</p><p>Kind regards</p>`});
  assert.equal(kept.ok, true); assert.equal(kept.closingRemoved, false);
  assert.ok(kept.plain.includes(PUBLIC_SECTOR_CLOSING) && kept.html.includes(PUBLIC_SECTOR_CLOSING));
});

test('direct-employer and recruiter closings thank them for looking through the CV and LinkedIn profile; public sector does not ask to connect', () => {
  assert.equal(DIRECT_EMPLOYER_CLOSINGS.length, 2);
  assert.match(DIRECT_EMPLOYER_CLOSINGS[0], /point me their way\. I know your time is valuable, so thank you for reading this and for looking through my CV and LinkedIn profile\. I would be glad to connect there\.$/);
  assert.match(DIRECT_EMPLOYER_CLOSINGS[1], /point me their way\. Thank you for your time in reviewing my CV and LinkedIn profile\. I would be pleased to connect\.$/);
  assert.match(RECRUITER_CLOSING, /pass my details on\. I appreciate you taking the time to look through my CV and LinkedIn profile, and I would be delighted to connect with you on LinkedIn\.$/);
  assert.doesNotMatch(PUBLIC_SECTOR_CLOSING, /LinkedIn|connect/);
  // The same application always gets the same wording; different roles can get either.
  const pickFor = seed => outreachClosing({organisationName: 'Example Engineering', seed});
  assert.equal(pickFor('Delivery Manager'), pickFor('Delivery Manager'));
  const seen = new Set(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map(s => pickFor('Role ' + s)));
  assert.equal(seen.size, 2);
});

test('the letter says it is a proactive step alongside the application, once, right after the opening; public sector says so with respect for the process', () => {
  const paragraphs = letter => letter.split('\n\n');
  assert.equal(paragraphs(compose({}))[2], PROACTIVE_INTRO);
  assert.match(PROACTIVE_INTRO, /^Alongside the online application, I am taking the proactive step of reaching out directly, as I find a personal introduction the best way to start a conversation\.$/);
  assert.equal(paragraphs(compose({advertiserRelationship: 'recruitment-intermediary', organisationName: 'Example Recruitment'}))[2], PROACTIVE_INTRO);
  assert.equal(paragraphs(compose({organisationName: 'Example Borough Council'}))[2], PUBLIC_SECTOR_INTRO);
  assert.equal(outreachIntro({relationship: 'recruitment-intermediary', jobDescriptionText: 'Apply via Civil Service Jobs.'}), PROACTIVE_INTRO);
  // Re-polishing a letter never repeats the line.
  assert.equal(paragraphs(compose({draft: compose({})})).filter(p => p === PROACTIVE_INTRO).length, 1);
});

test('the career-portal copy drops the proactive line, in plain text and HTML', () => {
  for (const intro of [PROACTIVE_INTRO, PUBLIC_SECTOR_INTRO]) {
    const r = toPortalLetter({plain: `Dear Sam,\n\nI am applying.\n\n${intro}\n\nBody.\n\n${PUBLIC_SECTOR_CLOSING}\n\nKind regards`, html: `<p>Dear Sam,</p><p>I am applying.</p><p>${intro}</p><p>Body.</p><p>${PUBLIC_SECTOR_CLOSING}</p><p>Kind regards</p>`});
    assert.equal(r.ok, true);
    assert.ok(!r.plain.includes(intro) && !r.html.includes(intro));
    assert.match(r.plain, /I am applying\.\n\nBody\./);
  }
});
