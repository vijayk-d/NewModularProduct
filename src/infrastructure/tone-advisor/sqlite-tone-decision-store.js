// Tone decisions keep their own new database (tone-decisions-v1.db): the tone the advisor suggested and the tone you
// chose, each time you polish. No existing database or schema is touched. It holds no letter or advert text: only
// tone names, confidence, the advisor version and the short signal list (matched advert words).
import {mkdirSync} from 'node:fs';
import path from 'node:path';
import {openSqlite} from '../sqlite-open.js';

export const TONE_DECISIONS_DB = 'tone-decisions-v1.db';

export function createSqliteToneDecisionStore({filePath}) {
  if (!filePath) throw new Error('Explicit tone decisions database required.');
  if (filePath !== ':memory:') mkdirSync(path.dirname(filePath), {recursive: true});
  const db = openSqlite(filePath);
  db.exec(`CREATE TABLE IF NOT EXISTS tone_decisions(id INTEGER PRIMARY KEY AUTOINCREMENT,review_id TEXT NOT NULL,decided_at INTEGER NOT NULL,
advisor_version TEXT NOT NULL,suggested_primary TEXT NOT NULL,suggested_secondary TEXT,confidence TEXT NOT NULL,chosen_tone TEXT NOT NULL,
followed INTEGER NOT NULL,action TEXT NOT NULL,signals TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS tone_decisions_review ON tone_decisions(review_id);`);
  const row = r => ({id: r.id, reviewId: r.review_id, decidedAt: r.decided_at, advisorVersion: r.advisor_version, suggestedPrimary: r.suggested_primary,
    suggestedSecondary: r.suggested_secondary || null, confidence: r.confidence, chosenTone: r.chosen_tone, followed: r.followed === 1, action: r.action, signals: JSON.parse(r.signals)});
  return {
    record(d) {
      db.prepare('INSERT INTO tone_decisions(review_id,decided_at,advisor_version,suggested_primary,suggested_secondary,confidence,chosen_tone,followed,action,signals) VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run(String(d.reviewId), Number(d.decidedAt) || Date.now(), String(d.advisorVersion), String(d.suggestedPrimary), d.suggestedSecondary ? String(d.suggestedSecondary) : null,
          String(d.confidence), String(d.chosenTone), d.followed ? 1 : 0, String(d.action || 'polish'), JSON.stringify(d.signals || []));
    },
    forReview(reviewId) { return db.prepare('SELECT * FROM tone_decisions WHERE review_id=? ORDER BY id').all(String(reviewId)).map(row); },
    recent(n = 200) { return db.prepare('SELECT * FROM tone_decisions ORDER BY id DESC LIMIT ?').all(n).map(row); },
    close() { db.close(); }
  };
}

// The decision row for one polish: what was suggested and what you chose. Signals are tone, points and matched words only.
export function toneDecision({reviewId, advice, chosenTone, now = Date.now(), action = 'polish'}) {
  return {reviewId, decidedAt: now, advisorVersion: advice.version, suggestedPrimary: advice.primary, suggestedSecondary: advice.secondary || null,
    confidence: advice.confidence, chosenTone, followed: chosenTone === advice.primary || chosenTone === advice.secondary, action,
    signals: (advice.reasons || []).map(r => ({tone: r.tone, points: r.points, quotes: r.quotes || []}))};
}
