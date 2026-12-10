// Guards the outreach queue against per-row database work. The server is one Node process, so a queue request that
// runs queries (or parses whole saved applications) for every row makes every tab wait. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { createOutreachRepository } from '../../src/infrastructure/outreach/sqlite-outreach-repository.js';
import { createSqliteReviewStore } from '../../src/infrastructure/applications/sqlite-review-store.js';
import { createOutreachHttpHandler } from '../../src/interfaces/http/outreach-queue-http.js';
import { createGmailSendService } from '../../src/application/gmail-send-service.js';
import { polishGate } from '../../src/application/polish-gate.js';

const ACCOUNT = 'sender@example.test';
async function fixture(t, total) {
  const repository = createOutreachRepository({ filePath: ':memory:' });
  repository.addMany(Array.from({ length: total }, (_, i) => ({ applicationKey: 'app' + (i % 2), reviewId: 'r' + (i % 2), contactId: 'c' + i,
    email: `person${i}@example.test`, fullName: 'Person ' + i, subject: 'Application', bodyPlainText: 'Synthetic letter.' })));
  const reviews = createSqliteReviewStore({ filePath: ':memory:' });
  for (const id of ['r0', 'r1']) reviews.set(id, { refinementHistory: [{ appliedAt: '2026-11-20T10:00:00Z' }], formData: {}, prepared: { padding: 'x'.repeat(50000) } });
  const sends = createGmailSendService({ repository, env: {},
    mailboxPort: { getStatus: () => ({ mailboxCheckEnabled: true, configurationReady: true, configuredFromAddress: ACCOUNT }) } });
  const handler = createOutreachHttpHandler({ repository, contactStore: {}, gmailSendPort: sends,
    getReview: id => reviews.get(id), peekReview: id => reviews.peekPolish(id) });
  const server = createServer((request, response) => { handler(request, response, new URL(request.url, 'http://localhost')); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); repository.close(); reviews.close?.(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  // Counts SQLite statements prepared while one request runs (every query in this app prepares its statement).
  async function statements(route, body) {
    const original = DatabaseSync.prototype.prepare; let count = 0;
    DatabaseSync.prototype.prepare = function (...args) { count++; return original.apply(this, args); };
    try {
      const response = await fetch(base + route, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const data = await response.json();
      assert.equal(response.status, 200, JSON.stringify(data));
      return { count, data };
    } finally { DatabaseSync.prototype.prepare = original; }
  }
  return { statements, ids: () => repository.list().map(item => item.id) };
}

test('queue requests run the same number of queries for 20 rows as for 400', async t => {
  const small = await fixture(t, 20), large = await fixture(t, 400);
  for (const route of ['/api/outreach-queue', '/api/outreach-queue?limit=50&filter=schedulable']) {
    await small.statements(route); await large.statements(route); // warm the per-application polish cache
    const a = await small.statements(route), b = await large.statements(route);
    assert.equal(b.data.items.length > a.data.items.length || route.includes('limit'), true);
    assert.ok(b.data.items.every(item => item.sendAction && item.letterGate?.allowed === true), 'rows are still enriched');
    assert.equal(b.count, a.count, `${route}: ${a.count} statements for 20 rows, ${b.count} for 400`);
  }
  const fewIds = small.ids(), manyIds = large.ids();
  const a = await small.statements('/api/outreach-queue/items', { ids: fewIds });
  const b = await large.statements('/api/outreach-queue/items', { ids: manyIds });
  assert.equal(b.data.items.length, 400);
  assert.equal(b.count, a.count, `items: ${a.count} statements for 20 ids, ${b.count} for 400`);
});

test('the light polish read gives the same gate as the whole application, and follows every save', () => {
  const reviews = createSqliteReviewStore({ filePath: ':memory:' });
  const cases = {
    applied: { refinementHistory: [{ proposedDraft: 'long draft' }, { appliedAt: '2026-11-20T10:00:00Z', proposedDraft: 'x' }] },
    pending: { refinementProposal: { proposedDraft: '  A polished letter.  ' }, refinementHistory: [{ proposedDraft: 'old' }] },
    overridden: { sendWithoutPolish: true },
    overrideNotTrue: { sendWithoutPolish: 'true', refinementHistory: 'not a list' },
    blankProposal: { refinementProposal: { proposedDraft: '   ' } },
    none: {}
  };
  for (const [id, value] of Object.entries(cases)) {
    reviews.set(id, { formData: {}, ...value });
    assert.deepEqual(polishGate(reviews.peekPolish(id)), polishGate(reviews.get(id)), id);
  }
  assert.equal(reviews.peekPolish('missing'), undefined);
  assert.deepEqual(polishGate(reviews.peekPolish('missing')), polishGate(undefined));
  // A save bumps the revision, so the cached answer is replaced.
  assert.equal(polishGate(reviews.peekPolish('none')).allowed, false);
  const current = reviews.get('none');
  reviews.set('none', { ...current, sendWithoutPolish: true });
  assert.equal(polishGate(reviews.peekPolish('none')).allowed, true);
  reviews.close?.();
});
