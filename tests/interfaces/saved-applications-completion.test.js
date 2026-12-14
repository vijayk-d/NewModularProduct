import test from 'node:test';
import assert from 'node:assert/strict';
import {createApplicationReviewHandler, savedAtText} from '../../src/interfaces/http/application-review-http.js';
import {createOutreachRepository} from '../../src/infrastructure/outreach/sqlite-outreach-repository.js';

const rows = ['a1', 'a2', 'a3', 'a4'].map(id => ({id, jobTitle: 'Delivery lead ' + id, organisation: 'Org ' + id, subject: 'Subject', cvCode: 'DL', advertUrl: '', updatedAt: '2026-12-11T11:03:45.402Z'}));
const store = {summaries: () => ({items: rows, total: rows.length, page: 1, pages: 1})};

async function render(options) {
  let html = '';
  const handler = createApplicationReviewHandler({store, sendJson() { throw new Error('unexpected JSON'); }, sendHtml(_r, status, value) { assert.equal(status, 200); html = value; }, ...options});
  await handler({method: 'GET', headers: {host: 'localhost'}}, {}, new URL('http://localhost/applications'));
  return html;
}
const cellFor = (html, id) => html.split('<tr>').find(r => r.includes('data-delete-saved-review="' + id + '"')).match(/<td data-label="Status" data-completion-cell>.*?<\/td>/)[0];

test('status column marks each application from outcome, export and mail signals', async () => {
  const html = await render({
    outcomeFor: id => id === 'a1' ? {label: 'Interview', occurredOn: '2026-11-17'} : null,
    progressSignals: () => ({exported: new Set(['a2']), mail: new Map([['a3', ['new', 'drafted']], ['a4', ['draft_failed']]])})
  });
  assert.match(html, /<th><abbr title="Complete when an outcome is recorded[^"]*">Status<\/abbr><\/th>/);
  assert.match(cellFor(html, 'a1'), /completion-complete.*>Complete<.*outcome recorded/);
  assert.match(cellFor(html, 'a2'), />Complete<.*application pack exported/);
  assert.match(cellFor(html, 'a3'), />Complete<.*Gmail draft created/);
  assert.match(cellFor(html, 'a4'), /completion-in-progress.*>In progress</);
  assert.match(cellFor(html, 'a4'), /class="nmp-visually-hidden"/);
});

test('status column still renders when signals are unavailable', async () => {
  const html = await render({progressSignals: () => { throw new Error('disk'); }});
  assert.equal((html.match(/>In progress</g) || []).length, 4);
});

test('Saved at is shown in readable UK time with the ISO value kept for machines', async () => {
  const html = await render({});
  assert.ok(html.includes('<time datetime="2026-12-11T11:03:45.402Z">11 Dec 2026, 11:03</time>'));
  assert.ok(!html.includes('>2026-12-11T11:03:45.402Z<'));
  assert.equal(savedAtText('2026-07-01T23:30:00Z'), '2 Jul 2026, 00:30');
  assert.equal(savedAtText(''), '');
});

test('outreach repository lists mail statuses per saved application without a schema change', () => {
  const repo = createOutreachRepository({filePath: ':memory:'});
  try {
    const added = repo.addMany([
      {applicationKey: 'k1', contactId: 'c1', email: 'one@example.test', subject: 'S', bodyPlainText: 'B', reviewId: 'r1'},
      {applicationKey: 'k2', contactId: 'c2', email: 'two@example.test', subject: 'S', bodyPlainText: 'B', reviewId: 'r2'},
      {applicationKey: 'k3', contactId: 'c3', email: 'three@example.test', subject: 'S', bodyPlainText: 'B'}
    ]);
    repo.recordConfirmedSend({queueId: added.items[1].id, sendingAccount: 'sender@example.test', messageId: 'm-1'});
    const map = repo.reviewMailStatuses();
    assert.deepEqual(map.get('r1'), ['new']);
    assert.ok(map.get('r2').includes('sent'));
    assert.equal(map.size, 2);
  } finally { repo.close(); }
});
