// How each LinkedIn advert is applied to, as found by the advert reader. Its own new database (portal-advert-routes-v1.db):
// the schemas of databases already in use are guarded at ship, so none of them changes. One row per LinkedIn job.
import {mkdirSync} from 'node:fs';
import path from 'node:path';
import {openSqlite} from '../sqlite-open.js';

export const ADVERT_ROUTES_DB = 'portal-advert-routes-v1.db';

export function createSqliteAdvertRoutesStore({filePath}) {
  if (!filePath) throw new Error('Explicit advert routes database required.');
  if (filePath !== ':memory:') mkdirSync(path.dirname(filePath), {recursive: true});
  const db = openSqlite(filePath);
  db.exec('CREATE TABLE IF NOT EXISTS portal_advert_routes(job_id TEXT PRIMARY KEY,found_at TEXT NOT NULL,route TEXT NOT NULL,url TEXT NOT NULL);');
  const row = r => ({jobId: r.job_id, foundAt: r.found_at, route: r.route, url: r.url});
  return {
    get(id) { const r = db.prepare('SELECT * FROM portal_advert_routes WHERE job_id=?').get(String(id)); return r ? row(r) : null; },
    list() { return db.prepare('SELECT * FROM portal_advert_routes').all().map(row); },
    put(r) {
      db.prepare('INSERT INTO portal_advert_routes VALUES(?,?,?,?) ON CONFLICT(job_id) DO UPDATE SET found_at=excluded.found_at,route=excluded.route,url=excluded.url')
        .run(String(r.jobId), String(r.foundAt), String(r.route), String(r.url));
      return r;
    },
    close() { db.close(); }
  };
}
