// Job Scout keeps its own new database (job-scout-v1.db). No existing database or schema is touched.
// It holds only the advert card facts (title, company, location, link, score and reason), never email bodies.
import {mkdirSync} from 'node:fs';
import path from 'node:path';
import {openSqlite} from '../sqlite-open.js';
import {normalisePreferences, DEFAULT_PREFERENCES} from '../../domain/scout/score-advert.js';

export const JOB_SCOUT_DB = 'job-scout-v1.db';

export function createSqliteJobScoutStore({filePath}) {
  if (!filePath) throw new Error('Explicit Job Scout database required.');
  if (filePath !== ':memory:') mkdirSync(path.dirname(filePath), {recursive: true});
  const db = openSqlite(filePath);
  db.exec(`CREATE TABLE IF NOT EXISTS scout_runs(id INTEGER PRIMARY KEY AUTOINCREMENT,trigger TEXT NOT NULL,run_day TEXT NOT NULL,started_at INTEGER NOT NULL,finished_at INTEGER,status TEXT NOT NULL,summary TEXT);
CREATE TABLE IF NOT EXISTS scout_candidates(source_key TEXT PRIMARY KEY,job_id TEXT NOT NULL,status TEXT NOT NULL,score INTEGER NOT NULL,first_seen_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS scout_preferences(preference_key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at INTEGER NOT NULL);`);
  const run = r => r ? {id: r.id, trigger: r.trigger, day: r.run_day, startedAt: r.started_at, finishedAt: r.finished_at, status: r.status, summary: r.summary ? JSON.parse(r.summary) : null} : null;
  return {
    candidate(key) { const r = db.prepare('SELECT payload FROM scout_candidates WHERE source_key=?').get(String(key)); return r ? JSON.parse(r.payload) : null; },
    candidates() { return db.prepare('SELECT payload FROM scout_candidates ORDER BY score DESC, first_seen_at DESC LIMIT 2000').all().map(r => JSON.parse(r.payload)); },
    saveCandidate(c) {
      const at = Date.now(), body = JSON.stringify({...c, updatedAt: at});
      db.prepare(`INSERT INTO scout_candidates VALUES(?,?,?,?,?,?,?) ON CONFLICT(source_key) DO UPDATE SET status=excluded.status,score=excluded.score,updated_at=excluded.updated_at,payload=excluded.payload`)
        .run(String(c.key), String(c.jobId || ''), String(c.status || 'new'), Math.round(Number(c.score) || 0), Number(c.firstSeenAt) || at, at, body);
    },
    preferences() { const r = db.prepare("SELECT value FROM scout_preferences WHERE preference_key='preferences'").get(); return normalisePreferences(r ? JSON.parse(r.value) : DEFAULT_PREFERENCES); },
    setPreferences(p) { db.prepare("INSERT INTO scout_preferences VALUES('preferences',?,?) ON CONFLICT(preference_key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").run(JSON.stringify(p), Date.now()); },
    startRun({trigger, day, startedAt}) { return Number(db.prepare("INSERT INTO scout_runs(trigger,run_day,started_at,status) VALUES(?,?,?,'running')").run(trigger, day, startedAt).lastInsertRowid); },
    finishRun(id, {status, finishedAt, summary}) { db.prepare('UPDATE scout_runs SET status=?,finished_at=?,summary=? WHERE id=?').run(status, finishedAt, JSON.stringify(summary || null), id); },
    lastRun({trigger, status} = {}) {
      const where = [], args = [];
      if (trigger) { where.push('trigger=?'); args.push(trigger); }
      if (status) { where.push('status=?'); args.push(status); }
      return run(db.prepare(`SELECT * FROM scout_runs${where.length ? ' WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT 1`).get(...args));
    },
    runs(n = 5) { return db.prepare('SELECT * FROM scout_runs ORDER BY id DESC LIMIT ?').all(n).map(run); },
    close() { db.close(); }
  };
}
