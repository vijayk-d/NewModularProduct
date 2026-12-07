// The Reply assistant greets people by their first name only when it is clear; otherwise "Hello,".
import test from 'node:test';
import assert from 'node:assert/strict';
import {greetingName} from '../../src/domain/replies/greeting-name.js';

const g = (fromName, fromAddress = '') => greetingName({fromName, fromAddress});

test('a plain "First Last" display name gives the first name', () => {
  assert.equal(g('Jane Smith', 'jane.smith@acme.co.uk'), 'Jane');
  assert.equal(g('Jane A. Smith'), 'Jane');
  assert.equal(g('Mary-Jane O\'Neill'), 'Mary-Jane');
});

test('surname-first forms give the first name, not the surname', () => {
  assert.equal(g('Smith, Jane'), 'Jane');
  assert.equal(g('"Smith, Jane (HR)"'), 'Jane');
  assert.equal(g('SMITH Jane'), 'Jane');
  assert.equal(g('Smith Jane', 'jane.smith@acme.co.uk'), 'Jane');
  assert.equal(g('Smith', 'jane.smith@acme.co.uk'), 'Jane');
});

test('titles, roles and company suffixes are dropped, and capitals are tidied', () => {
  assert.equal(g('Dr Priya Patel'), 'Priya');
  assert.equal(g('Mr. Sam Lee'), 'Sam');
  assert.equal(g('Jane Smith - Talent Partner'), 'Jane');
  assert.equal(g('Jane Smith | Acme'), 'Jane');
  assert.equal(g('JANE SMITH'), 'Jane');
  assert.equal(g('jane smith'), 'Jane');
});

test('with no display name, a first.last address gives the first name', () => {
  assert.equal(g('', 'jane.smith@acme.co.uk'), 'Jane');
  assert.equal(g('jane.smith@acme.co.uk', 'jane.smith@acme.co.uk'), 'Jane');
  assert.equal(g('', 'jsmith@acme.co.uk'), '');
});

test('teams, mailboxes and initials get no name, so the email opens with "Hello,"', () => {
  assert.equal(g('Acme Recruitment Team', 'recruitment@acme.co.uk'), '');
  assert.equal(g('Talent Acquisition'), '');
  assert.equal(g('', 'careers.team@acme.co.uk'), '');
  assert.equal(g('no-reply'), '');
  assert.equal(g('J. Smith'), '');
  assert.equal(g('J Smith', 'j.smith@acme.co.uk'), '');
  assert.equal(g(''), '');
});
