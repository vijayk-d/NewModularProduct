// Tone decisions keep their own new database (tone-decisions-v1.db): the tone the advisor suggested and the tone you
// chose, each time you polish. No existing database or schema is touched. It holds no letter or advert text: only
// tone names, confidence, the advisor version and the short signal list (matched advert words).
import {mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {openSqlite} from '../sqlite-open.js';
import {toneDecisionAction} from '../../domain/cover-letter/tone-preselect.js';

export const TONE_DECISIONS_DB = 'tone-decisions-v1.db';

export function createSqliteToneDecisionStore({filePath}) {
  if (!filePath) throw new Error('Explicit tone decisions database required.');
  if (filePath !== ':memory:') mkdirSync(path.dirname(filePath), {recursive: true});
  const db = openSqlite(filePath);
  db.exec(`CREATE TABLE IF NOT EXISTS tone_decisions(id INTEGER PRIMARY KEY AUTOINCREMENT,review_id TEXT NOT NULL,decided_at INTEGER NOT NULL,
advisor_version TEXT NOT NULL,suggested_primary TEXT NOT NULL,suggested_secondary TEXT,confidence TEXT NOT NULL,chosen_tone TEXT NOT NULL,
followed INTEGER NOT NULL,action TEXT NOT NULL,signals TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS tone_decisions_review ON tone_decisions(review_id);
CREATE TABLE IF NOT EXISTS tone_ai_tiebreaks(advert_key TEXT PRIMARY KEY,review_id TEXT NOT NULL,created_at INTEGER NOT NULL,advisor_version TEXT NOT NULL,
model TEXT NOT NULL,candidates TEXT NOT NULL,answer TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tone_reply_categories(review_id TEXT PRIMARY KEY,category TEXT NOT NULL,based_on_outcome TEXT NOT NULL,confirmed_at INTEGER NOT NULL,rules_version TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tone_tuning(id INTEGER PRIMARY KEY AUTOINCREMENT,context_tone TEXT NOT NULL,stratum TEXT NOT NULL,to_tone TEXT NOT NULL,points REAL NOT NULL,
evidence_n INTEGER NOT NULL,evidence_k INTEGER NOT NULL,approved_at INTEGER NOT NULL,retired_at INTEGER);
CREATE TABLE IF NOT EXISTS tone_coin_tosses(review_id TEXT PRIMARY KEY,tones TEXT NOT NULL,drawn TEXT NOT NULL,tossed_at INTEGER NOT NULL);`);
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
    // Phase 2: the AI tie-break answer for one advert (its tone, short quotes from the advert and a rationale).
    tiebreak(key) { const r = db.prepare('SELECT * FROM tone_ai_tiebreaks WHERE advert_key=?').get(String(key)); return r ? {reviewId: r.review_id, createdAt: r.created_at, model: r.model, candidates: JSON.parse(r.candidates), answer: JSON.parse(r.answer)} : null; },
    saveTiebreak(t) {
      db.prepare('INSERT INTO tone_ai_tiebreaks VALUES(?,?,?,?,?,?,?) ON CONFLICT(advert_key) DO NOTHING').run(String(t.key), String(t.reviewId), Number(t.createdAt) || Date.now(), String(t.advisorVersion),
        String(t.model || ''), JSON.stringify(t.candidates || []), JSON.stringify({tone: t.answer.tone, evidence: (t.answer.evidence || []).slice(0, 4), rationale: String(t.answer.rationale || '').slice(0, 400)}));
    },
    // Phase 3: the reply category you confirmed for one application, and the outcome it was based on. One row per application.
    confirmCategory(c) {
      db.prepare('INSERT INTO tone_reply_categories VALUES(?,?,?,?,?) ON CONFLICT(review_id) DO UPDATE SET category=excluded.category,based_on_outcome=excluded.based_on_outcome,confirmed_at=excluded.confirmed_at,rules_version=excluded.rules_version')
        .run(String(c.reviewId), String(c.category), String(c.basedOn || ''), Number(c.confirmedAt) || Date.now(), String(c.rulesVersion));
    },
    categories() { return db.prepare('SELECT * FROM tone_reply_categories').all().map(r => ({reviewId: r.review_id, category: r.category, basedOn: r.based_on_outcome, confirmedAt: r.confirmed_at, rulesVersion: r.rules_version})); },
    decisions() { return db.prepare('SELECT * FROM tone_decisions ORDER BY id').all().map(row); },
    // Phase 4: adjustments you approved (active ones have no retiredAt), and the coin toss per application.
    tuning() { return db.prepare('SELECT * FROM tone_tuning ORDER BY id').all().map(r => ({id: r.id, contextTone: r.context_tone, stratum: r.stratum, toTone: r.to_tone, points: r.points,
      n: r.evidence_n, k: r.evidence_k, approvedAt: r.approved_at, retiredAt: r.retired_at || null})); },
    approveTuning(t) {
      return Number(db.prepare('INSERT INTO tone_tuning(context_tone,stratum,to_tone,points,evidence_n,evidence_k,approved_at) VALUES(?,?,?,?,?,?,?)')
        .run(String(t.contextTone), String(t.stratum), String(t.toTone), Number(t.points), Number(t.n) || 0, Number(t.k) || 0, Number(t.approvedAt) || Date.now()).lastInsertRowid);
    },
    retireTuning(id, at = Date.now()) { return db.prepare('UPDATE tone_tuning SET retired_at=? WHERE id=? AND retired_at IS NULL').run(Number(at), Number(id)).changes > 0; },
    coinToss(reviewId) { const r = db.prepare('SELECT * FROM tone_coin_tosses WHERE review_id=?').get(String(reviewId)); return r ? {reviewId: r.review_id, tones: JSON.parse(r.tones), drawn: r.drawn, tossedAt: r.tossed_at} : null; },
    coinTosses() { return db.prepare('SELECT * FROM tone_coin_tosses').all().map(r => ({reviewId: r.review_id, tones: JSON.parse(r.tones), drawn: r.drawn, tossedAt: r.tossed_at})); },
    // One toss per application: a second request gets the first draw back.
    saveCoinToss(t) {
      db.prepare('INSERT INTO tone_coin_tosses VALUES(?,?,?,?) ON CONFLICT(review_id) DO NOTHING').run(String(t.reviewId), JSON.stringify(t.tones), String(t.drawn), Number(t.tossedAt) || Date.now());
      return this.coinToss(t.reviewId);
    },
    close() { db.close(); }
  };
}

// One saved tie-break per advert, rules version and offered tones: a changed advert or new rules ask afresh.
export function toneTiebreakKey({advice, jobTitle = '', advertText = ''}) {
  const scores = advice?.scores || {}, offered = Object.keys(scores).sort((a, b) => scores[b] - scores[a]).slice(0, 3).sort();
  return createHash('sha256').update(JSON.stringify([advice?.version, offered, String(jobTitle).trim(), String(advertText).trim()])).digest('hex');
}

// The decision row for one polish: what was suggested and what you chose. Signals are tone, points and matched words only.
export function toneDecision({reviewId, advice, chosenTone, now = Date.now(), action = 'polish'}) {
  return {reviewId, decidedAt: now, advisorVersion: advice.version, suggestedPrimary: advice.primary, suggestedSecondary: advice.secondary || null,
    confidence: advice.confidence, chosenTone, followed: chosenTone === advice.primary || chosenTone === advice.secondary, action,
    signals: (advice.reasons || []).map(r => ({tone: r.tone, points: r.points, quotes: r.quotes || [], ...(r.adjustment ? {adjustment: r.adjustment} : {})}))};
}
// The decision row with its action worked out from how the tone was set (toneSetBy: automation, suggestion or none).
export function toneDecisionFor({setBy, ...rest}) { return toneDecision({...rest, action: toneDecisionAction(setBy, rest.chosenTone, rest.advice)}); }
