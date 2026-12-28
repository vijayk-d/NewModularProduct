import test from 'node:test';
import assert from 'node:assert/strict';
import {applyChange, applyOnlineDue, portalUrl, siteName} from '../../../src/domain/portal-applications/portal-application.js';

const today = '2026-12-28';
const change = (current, c) => applyChange(current, c, {today});

test('a portal link is https only, never LinkedIn, and sets the route to Career portal', () => {
  const s = change(null, {url: ' https://careers.example.test/jobs/12?src=li '});
  assert.deepEqual([s.route, s.url], ['portal', 'https://careers.example.test/jobs/12?src=li']);
  assert.equal(siteName('https://www.example.test/x'), 'example.test');
  assert.equal(portalUrl(''), '');
  for (const [bad, why] of [['http://example.test', /start with https/], ['javascript:alert(1)', /start with https/], ['careers', /full career portal address/], ['https://a:b@example.test', /Remove the user name/], ['https://uk.linkedin.com/jobs/view/1', /LinkedIn address/], ['https://e.test/' + 'a'.repeat(2050), /too long/]]) assert.throws(() => portalUrl(bad), why);
});

test('Applied online needs the Career portal route, defaults to today, and unticking clears the date', () => {
  assert.throws(() => change(null, {applied: true}), /route to Career portal first/);
  let s = change({route: 'portal'}, {applied: true});
  assert.deepEqual([s.applied, s.appliedOn, s.confirmedBy], [true, today, 'you']);
  s = change(s, {appliedOn: '2026-12-20'});
  assert.equal(s.appliedOn, '2026-12-20');
  assert.equal(change(s, {reference: '  REF \n 42 '}).reference, 'REF 42');
  s = change(s, {applied: false});
  assert.deepEqual([s.applied, s.appliedOn, s.confirmedBy], [false, '', '']);
});

test('dates, references and unknown fields are refused with a plain reason', () => {
  const on = {route: 'portal', applied: true, appliedOn: today};
  assert.throws(() => change(on, {appliedOn: '2026-12-29'}), /cannot be in the future/);
  assert.throws(() => change(on, {appliedOn: '2026-02-30'}), /real calendar date/);
  assert.throws(() => change({route: 'portal'}, {appliedOn: today}), /Tick Applied online first/);
  assert.throws(() => change(on, {reference: 'x'.repeat(101)}), /100 characters/);
  for (const bad of [null, [], {}, {confirmedBy: 'email'}, {route: 'easy'}, {applied: 'yes'}]) assert.throws(() => change(null, bad));
});

test('the online application is due only after an email, for a career portal, until ticked or the outcome moves on', () => {
  const portal = {route: 'portal', applied: false};
  assert.equal(applyOnlineDue({portal, emailed: true}), true);
  assert.equal(applyOnlineDue({portal, emailed: false}), false);
  assert.equal(applyOnlineDue({portal: {...portal, applied: true}, emailed: true}), false);
  for (const route of ['none', 'unknown']) assert.equal(applyOnlineDue({portal: {route}, emailed: true}), false);
  assert.equal(applyOnlineDue({emailed: true}), false);
  assert.equal(applyOnlineDue({portal, emailed: true, outcome: {outcome: 'recruiter_replied'}}), true);
  for (const outcome of ['rejected', 'withdrawn', 'offer', 'interview']) assert.equal(applyOnlineDue({portal, emailed: true, outcome: {outcome}}), false);
});
