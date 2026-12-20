// Apply-online leads keep their own new database (apply-online-leads-v1.db). No existing database or schema is touched.
// One row per organisation: its links, a short excerpt of their reply, and your ticks and dates. Never the full email.
import {mkdirSync} from 'node:fs';
import path from 'node:path';
import {openSqlite} from '../sqlite-open.js';

export const APPLY_ONLINE_LEADS_DB = 'apply-online-leads-v1.db';

export function createSqliteApplyOnlineLeadsStore({filePath}) {
  if (!filePath) throw new Error('Explicit apply-online leads database required.');
  if (filePath !== ':memory:') mkdirSync(path.dirname(filePath), {recursive: true});
  const db = openSqlite(filePath);
  db.exec('CREATE TABLE IF NOT EXISTS apply_online_leads(lead_id TEXT PRIMARY KEY,updated_at INTEGER NOT NULL,payload TEXT NOT NULL);');
  return {
    list() { return db.prepare('SELECT payload FROM apply_online_leads ORDER BY updated_at DESC LIMIT 1000').all().map(r => JSON.parse(r.payload)); },
    get(id) { const r = db.prepare('SELECT payload FROM apply_online_leads WHERE lead_id=?').get(String(id)); return r ? JSON.parse(r.payload) : null; },
    put(lead) {
      db.prepare('INSERT INTO apply_online_leads VALUES(?,?,?) ON CONFLICT(lead_id) DO UPDATE SET updated_at=excluded.updated_at,payload=excluded.payload')
        .run(String(lead.id), Date.now(), JSON.stringify(lead));
      return lead;
    },
    close() { db.close(); }
  };
}
