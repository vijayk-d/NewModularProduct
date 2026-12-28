// Career-portal applications keep their own new database (portal-applications-v1.db). No existing database or schema is
// touched. One row per application: its route, portal link, Applied online tick, date and reference.
import {mkdirSync} from 'node:fs';
import path from 'node:path';
import {openSqlite} from '../sqlite-open.js';

export const PORTAL_APPLICATIONS_DB = 'portal-applications-v1.db';

export function createSqlitePortalApplicationsStore({filePath}) {
  if (!filePath) throw new Error('Explicit portal applications database required.');
  if (filePath !== ':memory:') mkdirSync(path.dirname(filePath), {recursive: true});
  const db = openSqlite(filePath);
  db.exec('CREATE TABLE IF NOT EXISTS portal_applications(review_id TEXT PRIMARY KEY,updated_at TEXT NOT NULL,payload TEXT NOT NULL);');
  return {
    get(id) { const r = db.prepare('SELECT payload FROM portal_applications WHERE review_id=?').get(String(id)); return r ? JSON.parse(r.payload) : null; },
    list() { return db.prepare('SELECT payload FROM portal_applications ORDER BY updated_at DESC').all().map(r => JSON.parse(r.payload)); },
    put(row) {
      db.prepare('INSERT INTO portal_applications VALUES(?,?,?) ON CONFLICT(review_id) DO UPDATE SET updated_at=excluded.updated_at,payload=excluded.payload')
        .run(String(row.reviewId), String(row.updatedAt), JSON.stringify(row));
      return row;
    },
    close() { db.close(); }
  };
}
