import test from 'node:test';
import assert from 'node:assert/strict';
import {contactImportGaps} from '../../src/domain/workflow/automation-run.js';
import {createContactImportReceipts} from '../../src/application/contact-import-receipts.js';

// Synthetic receipts only. No network.
const receipt = (sourceUrl, emailDomain, sent, total = sent) => ({sourceUrl, emailDomain, sent, total});
const people = 'https://www.linkedin.com/company/example/people/';

test('everything the bridge sent is shown for the application: no problem and no note', () => {
  const g = contactImportGaps({receipts: [receipt(people, 'example.test', 12)], tabsOpened: 1, expectedDomain: 'example.test', shown: 12});
  assert.deepEqual([g.problems, g.notes], [[], []]);
  assert.equal(g.sent, 12);
});

test('a LinkedIn tab that sent nothing is a problem that needs you', () => {
  const g = contactImportGaps({receipts: [receipt(people, 'example.test', 12)], tabsOpened: 2, expectedDomain: 'example.test', shown: 12});
  assert.match(g.problems[0], /Only 1 of 2 LinkedIn tab\(s\) sent contacts/);
});

test('contacts filed under another email domain are a problem, named with both domains', () => {
  const g = contactImportGaps({receipts: [receipt(people, 'previous-employer.test', 9)], tabsOpened: 1, expectedDomain: 'example.test', shown: 0});
  assert.match(g.problems[0], /9 contact\(s\) were imported under the email domain previous-employer\.test, not this application's example\.test/);
  assert.equal(g.notes.length, 0, 'the domain problem already explains the missing contacts');
});

test('an application with no saved email domain cannot claim the contacts', () => {
  assert.match(contactImportGaps({receipts: [receipt(people, 'example.test', 5)], tabsOpened: 1, expectedDomain: '', shown: 0}).problems[0], /no email domain saved/);
});

test('more sent than shown is a note to refresh and check, not a stop', () => {
  const g = contactImportGaps({receipts: [receipt(people, 'Example.Test', 20, 18)], tabsOpened: 1, expectedDomain: 'example.test', shown: 11});
  assert.deepEqual(g.problems, []);
  assert.match(g.notes[0], /sent 18 contact\(s\) for example\.test, but this application shows 11/);
});

test('receipts are kept in memory, newest last, limited, and read from a time', () => {
  let t = 100;
  const r = createContactImportReceipts({limit: 2, now: () => t});
  r.record({sourceUrl: 'a', emailDomain: ' Example.TEST ', sent: 3, imported: 2, duplicates: 1});
  t = 200; r.record({sourceUrl: 'b', sent: 1, imported: 1});
  t = 300; r.record({sourceUrl: 'c', sent: 4, imported: 4});
  assert.deepEqual(r.since(0).map(x => x.sourceUrl), ['b', 'c']);
  assert.deepEqual(r.since(250).map(x => x.sourceUrl), ['c']);
  const first = createContactImportReceipts({now: () => 1});
  first.record({emailDomain: ' Example.TEST ', imported: 2, duplicates: 1, sent: 3});
  assert.deepEqual([first.since()[0].emailDomain, first.since()[0].total], ['example.test', 3]);
});
