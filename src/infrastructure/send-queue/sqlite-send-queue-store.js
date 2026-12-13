// Background send queue store: a new, separate file (send-queue-v1.db). It never opens or changes existing databases.
// Sent emails are still recorded in the outreach history as before; this file only holds the queue and its events.
import {openSqlite} from '../sqlite-open.js';
import {mkdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import path from 'node:path';

const fail = message => { throw Object.assign(new Error(message), {code: 'SEND_QUEUE_STORE', statusCode: 503}); };

export function createSendQueueStore({filePath, clock = () => Date.now(), newId = () => randomUUID()} = {}) {
  if (typeof filePath !== 'string' || !filePath) fail('Explicit send queue store path required.');
  if (filePath !== ':memory:') mkdirSync(path.dirname(filePath), {recursive: true});
  const db = openSqlite(filePath);
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map(r => r.name);
  if (names.length && !names.includes('send_queue_meta')) { db.close(); fail('Unrecognised send queue database; nothing overwritten.'); }
  if (names.includes('send_queue_meta') && db.prepare("SELECT value FROM send_queue_meta WHERE key='schema'").get()?.value !== '1') { db.close(); fail('Unsupported send queue schema; nothing overwritten.'); }
  db.exec(`CREATE TABLE IF NOT EXISTS send_queue_meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO send_queue_meta VALUES('schema','1');
CREATE TABLE IF NOT EXISTS send_queue_items(id TEXT PRIMARY KEY, queue_id TEXT NOT NULL, review_id TEXT NOT NULL, position INTEGER NOT NULL,
  state TEXT NOT NULL, approval TEXT NOT NULL, details TEXT NOT NULL, message TEXT NOT NULL DEFAULT '', message_id TEXT, approved_at INTEGER NOT NULL,
  sent_at INTEGER, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS send_queue_items_state ON send_queue_items(state, position);
CREATE TABLE IF NOT EXISTS send_queue_events(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, item_id TEXT, kind TEXT NOT NULL, text TEXT NOT NULL);`);

  const row = r => r && {id: r.id, queueId: r.queue_id, reviewId: r.review_id, position: r.position, state: r.state, approval: JSON.parse(r.approval),
    ...JSON.parse(r.details), message: r.message, messageId: r.message_id || '', approvedAt: r.approved_at, sentAt: r.sent_at || null, updatedAt: r.updated_at};
  const event = (itemId, kind, text) => db.prepare('INSERT INTO send_queue_events(at,item_id,kind,text) VALUES(?,?,?,?)').run(clock(), itemId || null, kind, String(text).slice(0, 1000));
  const meta = key => db.prepare('SELECT value FROM send_queue_meta WHERE key=?').get(key)?.value ?? null;
  const setMeta = (key, value) => db.prepare('INSERT INTO send_queue_meta VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value));

  return {
    list: () => db.prepare('SELECT * FROM send_queue_items ORDER BY position').all().map(row),
    get: id => row(db.prepare('SELECT * FROM send_queue_items WHERE id=?').get(id)),
    // Rows with an item still to do (either kind): they are not offered again until it is done or removed.
    activeQueueIds: () => new Set(db.prepare("SELECT queue_id FROM send_queue_items WHERE state IN ('waiting','sending','drafting','held')").all().map(r => r.queue_id)),
    // Adds approved emails at the end of the queue, in one transaction.
    add(items) {
      const now = clock(), last = db.prepare('SELECT COALESCE(MAX(position),0) AS p FROM send_queue_items').get().p;
      const insert = db.prepare('INSERT INTO send_queue_items(id,queue_id,review_id,position,state,approval,details,message,approved_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)');
      const added = [];
      db.exec('BEGIN IMMEDIATE');
      try {
        items.forEach((item, i) => {
          const id = newId();
          insert.run(id, item.queueId, item.reviewId, last + i + 1, 'waiting', JSON.stringify(item.approval), JSON.stringify(item.details || {}), '', now, now);
          event(id, 'approved', `Approved for sending to ${item.approval.recipient}.`);
          added.push(id);
        });
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
      return added.map(id => this.get(id));
    },
    update(id, {state, message = '', messageId = null, approval = null, sentAt = null}) {
      const now = clock();
      db.prepare(`UPDATE send_queue_items SET state=?, message=?, message_id=COALESCE(?,message_id), approval=COALESCE(?,approval), sent_at=COALESCE(?,sent_at), updated_at=? WHERE id=?`)
        .run(state, String(message).slice(0, 1000), messageId, approval ? JSON.stringify(approval) : null, sentAt, now, id);
      event(id, state, message || state);
      return this.get(id);
    },
    remove(id) {
      const item = this.get(id);
      if (!item) return false;
      db.prepare('DELETE FROM send_queue_items WHERE id=?').run(id);
      event(id, 'removed', `Removed from the send queue (${item.approval.recipient}); the Outreach queue row is unchanged.`);
      return true;
    },
    // Tidy-up: sent emails (and events) older than the cut-off leave the queue. The outreach history and Gmail keep them.
    // Emails that need you (held, not sent, check Gmail Sent) are never tidied away.
    clearSentBefore(before) {
      const removed = db.prepare("DELETE FROM send_queue_items WHERE state IN ('sent','drafted') AND COALESCE(sent_at,updated_at) < ?").run(before).changes;
      db.prepare('DELETE FROM send_queue_events WHERE at < ?').run(before);
      return removed;
    },
    paused: () => meta('paused') === 'true',
    pauseReason: () => meta('pauseReason') || '',
    setPaused(paused, reason = '') { setMeta('paused', paused ? 'true' : 'false'); setMeta('pauseReason', paused ? reason : ''); event(null, paused ? 'paused' : 'resumed', reason || (paused ? 'Paused.' : 'Resumed.')); },
    events: (limit = 50) => db.prepare('SELECT at,item_id AS itemId,kind,text FROM send_queue_events ORDER BY id DESC LIMIT ?').all(limit),
    close: () => db.close()
  };
}
