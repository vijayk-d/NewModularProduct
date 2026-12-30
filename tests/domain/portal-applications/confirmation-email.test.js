import test from 'node:test';
import assert from 'node:assert/strict';
import {isReply, readConfirmation, matchConfirmation, namedTitle, namesEmployer} from '../../../src/domain/portal-applications/confirmation-email.js';
import {EMAILS, APPLICATIONS, at} from '../../fixtures/portal-confirmation-emails.js';

const match = (e, apps = APPLICATIONS) => { const m = matchConfirmation({...e, receivedAt: e.internalDate}, apps); return [m.result, ...m.reviewIds]; };
const change = (id, extra) => APPLICATIONS.map(a => a.reviewId === id ? {...a, ...extra} : a);

test('all five layouts are recognised, and none is taken for a rejection', () => {
  for (const [name, e] of Object.entries(EMAILS)) assert.deepEqual(readConfirmation(e), {possibleRejection: false}, name);
});

test('reminders, account emails, LinkedIn emails and ordinary mail are not confirmations', () => {
  for (const [subject, text] of [['Finish your application', 'Thank you for applying. You have not finished.'], ['One more step', 'Thank you for your interest in the role. Please complete your application by Friday.'],
    ['Verify your email', 'Thank you for applying. Your verification code is 123456.'], ['Delivery roles this week', 'Here are 12 new jobs for you.']]) assert.equal(readConfirmation({subject, text, fromAddress: 'x@example.test'}), null, subject);
  assert.equal(readConfirmation({...EMAILS.bamboo, fromAddress: 'jobs-noreply@linkedin.com'}), null);
});

test('a rejection that begins "Thank you for applying" is labelled; a condition is not', () => {
  const said = text => readConfirmation({subject: 'Your application', text: 'Thank you for applying to Blue Otter. ' + text, fromAddress: 'x@example.test'}).possibleRejection;
  for (const t of ['Unfortunately, we will not be taking your application further.', 'We have decided to proceed with other candidates.', 'On this occasion you have not been successful.', 'We are unable to progress your application.', 'Your application was unsuccessful.']) assert.equal(said(t), true, t);
  for (const t of ['If you are unsuccessful, we will keep your details.', 'We will let you know about the outcome.']) assert.equal(said(t), false, t);
});

test('employer and job title fitting one career-portal application is a strong match', () => {
  assert.deepEqual(match(EMAILS.bamboo), ['strong', 'a1']);
  assert.deepEqual(match(EMAILS.greenhouse), ['strong', 'a3']);
  assert.deepEqual(match(EMAILS.ownDomain), ['strong', 'a4']);
  assert.deepEqual(match(EMAILS.titleSubject), ['strong', 'a5'], 'not also the shorter Delivery Manager title');
});

test('employer only, two that fit, or a route that is Not known: you choose', () => {
  assert.deepEqual(match(EMAILS.tenant), ['possible', 'a2']);
  assert.deepEqual(match(EMAILS.bamboo, [...APPLICATIONS, {...APPLICATIONS[0], reviewId: 'a9'}]), ['possible', 'a1', 'a9']);
  assert.deepEqual(match(EMAILS.bamboo, change('a1', {route: 'unknown'})), ['possible', 'a1']);
});

test('several that fit come newest first, and the last one saved before the email is the likely one', () => {
  const saved = (reviewId, day) => ({...APPLICATIONS[0], reviewId, createdAt: at(day)});
  const m = apps => matchConfirmation({...EMAILS.bamboo, receivedAt: EMAILS.bamboo.internalDate}, apps);
  assert.deepEqual(m([saved('old', '2026-11-02'), saved('new', '2026-12-20'), saved('later', '2026-12-28')]), {result: 'possible', reviewIds: ['new', 'old'], likely: 'new'}, 'one saved after the email is not offered');
  assert.equal(m([saved('x', '2026-12-20'), saved('y', '2026-12-20')]).likely, '', 'a tie names none');
});

test('a reply to an email you sent is told apart from a portal email', () => {
  for (const s of ['RE: _Application for Head of Delivery | LinkedIn (Ref: 123) | Sam', 'Re : Your application', 'Fwd: Application', 'Automatic reply: Application for Delivery Manager', 'Out of Office']) assert.equal(isReply(s), true, s);
  for (const s of [...Object.values(EMAILS).map(e => e.subject), 'Regarding your application', 'Recruitment: application received']) assert.equal(isReply(s), false, s);
});

test('no match: another employer, Easy Apply, or saved after the email came', () => {
  assert.deepEqual(match(EMAILS.bamboo, APPLICATIONS.slice(1)), ['none']);
  assert.deepEqual(match(EMAILS.bamboo, change('a1', {route: 'none'})), ['none']);
  assert.deepEqual(match(EMAILS.bamboo, change('a1', {createdAt: at('2026-12-28')})), ['none']);
});

test('already ticked is done; a saved reference settles which application it is', () => {
  assert.deepEqual(match(EMAILS.bamboo, change('a1', {applied: true})), ['done', 'a1']);
  const twins = [{...APPLICATIONS[1], reference: 'REQ-7781'}, {...APPLICATIONS[1], reviewId: 'b2'}];
  assert.deepEqual(match({...EMAILS.tenant, text: EMAILS.tenant.text + '\nRef: REQ-7781'}, twins), ['strong', 'a2']);
});

test('a more senior job is another job, and an everyday word is not an employer', () => {
  assert.equal(namedTitle('Delivery Manager', {text: 'apply for the Principal Delivery Manager position'}), '');
  assert.equal(namedTitle('Delivery Manager (Hybrid)', {text: 'Your application for Delivery Manager has been received'}), 'delivery manager');
  assert.equal(namesEmployer('Next', {text: 'We will be in touch in next week. Thank you for applying to Orbit.', fromAddress: 'no-reply@us.greenhouse-mail.io'}), false);
  assert.equal(namesEmployer('Next', {text: 'Thank you for applying to Next plc.', fromAddress: 'no-reply@us.greenhouse-mail.io'}), true);
});
