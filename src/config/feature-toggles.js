import fs from 'node:fs';
import path from 'node:path';

// Production feature toggles.
// - Each toggle maps to the existing ENABLE_* environment flag the code already reads.
// - Production: features.json (shared/config) is the source of truth; missing entries are OFF.
//   On first start it is seeded from the current production.env values, so behaviour never changes silently.
// - Development/verification: the file is optional; without it the .env values are used unchanged.
// - Changes are saved immediately and take effect when the server restarts.
export const FEATURES = Object.freeze([
  { id: 'evidence-library', env: 'ENABLE_EVIDENCE_LIBRARY', developmentDefault: true, label: 'Evidence library', description: 'Shared assignment evidence and local ranking. No paid calls or email access; polishing remains a separate feature.', risk: 'local' },
  { id: 'gmail', env: 'ENABLE_GMAIL', label: 'Gmail connection', description: 'Lets the app use the configured Gmail account. Every Gmail feature below needs this.', risk: 'mailbox' },
  { id: 'gmail-mailbox-check', env: 'ENABLE_GMAIL_MAILBOX_CHECK', requires: ['gmail'], label: 'Mailbox check', description: 'Verifies the authenticated mailbox matches the configured sender address.', risk: 'mailbox' },
  { id: 'gmail-drafts', env: 'ENABLE_GMAIL_DRAFT_CREATION', requires: ['gmail'], label: 'Gmail drafts', description: 'Creates Gmail drafts from queued emails. Nothing is sent.', risk: 'mailbox' },
  { id: 'gmail-draft-updates', env: 'ENABLE_GMAIL_DRAFT_UPDATES', requires: ['gmail', 'gmail-drafts'], label: 'Gmail draft updates', description: 'Updates existing Gmail drafts after letter edits.', risk: 'mailbox' },
  { id: 'mark-as-important', env: 'ENABLE_MARK_AS_IMPORTANT', requires: ['gmail'], label: 'Mark as important', description: 'Adds a Mark as important checkbox to the cover letter toolbar. Ticked emails carry the high-importance flag Outlook shows as a red !. Ticked by default for recruiters and unknown advertisers, not for direct employers.', risk: 'mailbox' },
  { id: 'gmail-signature', env: 'ENABLE_GMAIL_SIGNATURE', requires: ['gmail'], label: 'Gmail signature', description: 'Adds the Gmail signature to drafts and sent emails.', risk: 'mailbox' },
  { id: 'gmail-sending', env: 'ENABLE_GMAIL_SENDING', requires: ['gmail', 'gmail-mailbox-check'], label: 'Send emails', description: 'Allows sending reviewed emails to contacts. Duplicate protection still applies; every send needs a click.', risk: 'sends-email' },
  { id: 'perplexity-research', env: 'ENABLE_PERPLEXITY_RESEARCH', label: 'Organisation research', description: 'Uses the Perplexity API for organisation research (paid API calls).', risk: 'paid-api' },
  { id: 'cover-letter-refinement', env: 'ENABLE_COVER_LETTER_REFINEMENT', label: 'Cover-letter polishing', description: 'Uses the Perplexity API to refine cover letters (paid API calls).', risk: 'paid-api' },
  { id: 'cover-letter-quality-v2', env: 'ENABLE_COVER_LETTER_QUALITY_V2', requires: ['cover-letter-refinement'], label: 'Cover-letter quality V2', description: 'New letter quality checks: evidence audit, source-bound claims and role-focused examples during polishing.', risk: 'paid-api' },
  { id: 'cloud-scheduling', env: 'ENABLE_CLOUD_SCHEDULING', requires: ['gmail-sending'], label: 'Cloud scheduling', description: 'Schedule a reviewed email for later through your own private scheduler Sheet. Google sends it at that time, even while this PC is off. Needs the scheduler set-up first.', risk: 'sends-email' },
  { id: 'one-click-send', env: 'ENABLE_ONE_CLICK_SEND', requires: ['gmail-sending'], label: 'One-click send', description: 'Send without the extra confirmation popup. The labelled Send click is still required; duplicate protection and the bound-content check stay on.', risk: 'sends-email' },
  { id: 'link-tracking', env: 'ENABLE_LINK_TRACKING', requires: ['gmail', 'gmail-signature'], label: 'Link-click tracking', description: 'Counts clicks on the LinkedIn advert and profile links in drafts and sent emails, and adds a short disclosure line under the signature. Needs the LINK_TRACKING_* settings in .env. No open tracking.', risk: 'mailbox' },
  { id: 'portal-applications', env: 'ENABLE_PORTAL_APPLICATIONS', label: 'Career-portal applications', description: 'Adds a Career portal section to each application (route, portal link and an Applied online tick box) and an Apply online reminder in Next steps once you have emailed. Recorded only on this PC; nothing is sent or filled in for you.', risk: 'local' },
  { id: 'portal-confirmations', env: 'ENABLE_PORTAL_CONFIRMATIONS', requires: ['portal-applications', 'gmail'], label: 'Portal confirmations', description: 'Adds Check Gmail for confirmations to the Apply online list. It reads the "we have received your application" emails from career portals (read-only) and offers to tick Applied online; nothing is ticked without your click. No AI, no cost; nothing is sent.', risk: 'mailbox' },
  { id: 'apply-online-leads', env: 'ENABLE_APPLY_ONLINE_LEADS', requires: ['gmail'], label: 'Apply-online leads', description: 'Scan for leads reads the replies to emails JobApp sent (read-only) and lists the organisations that asked you to apply online or join their talent community, with their links and a date to check back. No AI, no cost; nothing is sent.', risk: 'mailbox' },
  { id: 'job-scout', env: 'ENABLE_JOB_SCOUT', requires: ['gmail'], label: 'Job Scout', description: 'Reads your LinkedIn job-alert emails (read-only) and ranks the adverts against your CVs, location preferences and past outcomes. You choose what to import; nothing is applied for, drafted or sent.', risk: 'mailbox' },
  { id: 'job-scout-daily', env: 'ENABLE_JOB_SCOUT_DAILY', requires: ['job-scout'], label: 'Job Scout daily run', description: 'Runs Job Scout once a day while JobApp is running (after JOB_SCOUT_DAILY_TIME, default 07:30). A failed day is not retried. Never uses the paid AI step.', risk: 'mailbox' },
  { id: 'tone-advisor-ai', env: 'ENABLE_TONE_ADVISOR_AI', requires: ['cover-letter-refinement'], label: 'Tone advisor AI tie-break', description: 'When the suggested letter tone is a close call, adds a button that asks Perplexity to choose between the top three tones, using the job title and advert text only (paid API call of about a tenth of a cent, shown first, cached per advert, never retried). Advice only: it never changes your Letter tone.', risk: 'paid-api' },
  { id: 'tone-coin-toss', env: 'ENABLE_TONE_COIN_TOSS', label: 'Tone coin toss', description: 'Adds an optional coin toss to the tone suggestion: for a role that is not a priority, pick two tones you are equally happy with and the app draws one, 50/50, once per application. Over time this gives a fair comparison of tones on the Tone outcomes page. The draw is advice only: you set the Letter tone yourself.', risk: 'local' },
  { id: 'tone-similarity', env: 'ENABLE_TONE_SIMILARITY', label: 'Tone advisor: adverts like this one', description: 'Adds one more signal to the tone suggestion: the tone you chose for the most similar adverts among your earlier applications (word matching on this PC; no download, no provider call, no cost). Needs at least 20 earlier applications with a recorded tone. Tone tuning shows how often it would have matched your choices. Advice only: it never changes your Letter tone.', risk: 'local' },
  { id: 'background-send-queue', env: 'ENABLE_BACKGROUND_SEND_QUEUE', requires: ['gmail-sending'], label: 'Background send queue', description: 'Adds Approve and queue for sending to each application\'s Outreach queue and a Sending page. You approve an application\'s emails once; JobApp sends them one at a time in the background while you move on. No retries: a problem pauses the queue; an email changed after approval is held for you. At most 100 a day.', risk: 'sends-email' },
  { id: 'outreach-targeting', env: 'ENABLE_OUTREACH_TARGETING', label: 'Targeted contact ticks', description: 'Ticks fewer, better contacts for you: the job poster, up to 5 recruiters or talent people and up to 10 decision-makers in your areas (delivery, programme, PMO, change, transformation, digital, technology), closest to the advert first. Others are listed but not ticked, and anyone emailed in the last 14 days is shown but not ticked. Nothing is blocked; your own ticks always win.' },
  { id: 'application-page-compact', env: 'ENABLE_APPLICATION_PAGE_COMPACT', label: 'Shorter application page', description: 'On the application page, finished sections (Vacancy details, Email domain, CV selection, Tailored CV) and the polishing settings fold to one-line summaries, and the next step shows at the top. Nothing is removed: every control is one click away, and the rail opens the section you choose. Folding pauses while Automate runs.', risk: 'local' },
  { id: 'job-scout-more-boards', env: 'ENABLE_JOB_SCOUT_MORE_BOARDS', requires: ['job-scout'], label: 'Job Scout more job boards', description: 'Lets Job Scout also read job-alert emails from other job boards (read-only; at present Career Alert, alerts@careeralert.co.uk). You tick each board in Job Scout preferences; all start unticked. Import opens the advert, and you add it with "Add an advert from any job site". No paid calls.', risk: 'mailbox' },
  { id: 'job-scout-ai', env: 'ENABLE_JOB_SCOUT_AI', requires: ['job-scout'], label: 'Job Scout AI second opinion', description: 'Lets a manual Job Scout run ask Perplexity about the top ten adverts, within the spending limit you set for that run (paid API call, shown as an estimate first, never retried).', risk: 'paid-api' }
]);

// Features that the code currently limits to development on port 3000. Shown on the page, not switchable.
// Features the page script needs to know about. The shared shell lists the enabled ones on <html data-nmp-features>.
export const PAGE_FEATURES = Object.freeze(['application-page-compact']);

export const DEVELOPMENT_ONLY = Object.freeze([
  { id: 'template-cover-letter', env: null, label: 'Template cover letter', description: 'Local template-based cover-letter documents.' }
]);

const byId = new Map(FEATURES.map(f => [f.id, f]));
const truthy = v => ['true', '1', 'yes'].includes(String(v ?? '').trim().toLowerCase());

export function featureEnabled(id, env = process.env) {
  const feature = byId.get(id);
  if (!feature) return false;
  return env[feature.env] === undefined
    ? String(env.NMP_ENV || 'development') === 'development' && feature.developmentDefault === true
    : truthy(env[feature.env]);
}

function savedStates(env, doc) {
  if (!doc) return Object.fromEntries(FEATURES.map(f => [f.id, featureEnabled(f.id, env)]));
  const defaults = String(env.NMP_ENV || 'development') === 'development'
    ? Object.fromEntries(FEATURES.filter(f => f.developmentDefault === true).map(f => [f.id, true]))
    : {};
  return { ...defaults, ...doc.features };
}

export function featureFilePath(env = process.env) {
  if (env.NMP_FEATURES_PATH) return path.resolve(env.NMP_FEATURES_PATH);
  const mode = String(env.NMP_ENV || 'development');
  const state = path.resolve(env.NMP_STATE_DIRECTORY || 'output');
  // Production state is <root>/shared/data, so the file lives in <root>/shared/config.
  return mode === 'production' ? path.join(state, '..', 'config', 'features.json') : path.join(state, 'features.json');
}

export function readFeatureFile(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  const doc = JSON.parse(raw);
  if (!doc || doc.version !== 1 || typeof doc.features !== 'object' || !Number.isInteger(doc.revision)) throw new Error('Invalid features.json; fix or remove it.');
  const features = {};
  for (const [id, value] of Object.entries(doc.features)) if (byId.has(id) && typeof value === 'boolean') features[id] = value;
  return { version: 1, revision: doc.revision, updatedAt: doc.updatedAt || null, features };
}

function writeAtomic(file, doc) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(doc, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}

export function effectiveStates(saved) {
  const out = {};
  const resolve = (id, seen = new Set()) => {
    if (id in out) return out[id];
    if (seen.has(id)) return false;
    seen.add(id);
    const f = byId.get(id);
    out[id] = saved[id] === true && (f.requires || []).every(r => resolve(r, seen));
    return out[id];
  };
  for (const f of FEATURES) resolve(f.id);
  return out;
}

// Called once at server start, before any module reads the ENABLE_* flags.
export function applyFeatureToggles(env = process.env, { file = featureFilePath(env), now = () => new Date().toISOString() } = {}) {
  const mode = String(env.NMP_ENV || 'development');
  let doc = readFeatureFile(file), seeded = false;
  if (!doc) {
    if (mode !== 'production') return { mode, file, applied: false, seeded: false };
    const features = Object.fromEntries(FEATURES.map(f => [f.id, truthy(env[f.env])]));
    doc = { version: 1, revision: 1, updatedAt: now(), features };
    writeAtomic(file, doc);
    appendAudit(file, { at: now(), action: 'seeded-from-environment', features });
    seeded = true;
  }
  const effective = effectiveStates(savedStates(env, doc));
  for (const f of FEATURES) env[f.env] = effective[f.id] ? 'true' : 'false';
  return { mode, file, applied: true, seeded, revision: doc.revision };
}

function appendAudit(file, entry) {
  try { fs.appendFileSync(path.join(path.dirname(file), 'features-audit.log'), JSON.stringify(entry) + '\n', 'utf8'); } catch { /* audit is best effort */ }
}

export function describeFeatures(env = process.env, { file = featureFilePath(env) } = {}) {
  const doc = readFeatureFile(file);
  const saved = savedStates(env, doc);
  const effective = effectiveStates(saved);
  return {
    environment: String(env.NMP_ENV || 'development'),
    release: env.NMP_RELEASE_COMMIT || 'development',
    file,
    fileExists: Boolean(doc),
    revision: doc ? doc.revision : 0,
    updatedAt: doc ? doc.updatedAt : null,
    features: FEATURES.map(f => {
      const running = featureEnabled(f.id, env);
      return { id: f.id, env: f.env, label: f.label, description: f.description, risk: f.risk, requires: f.requires || [], saved: saved[f.id] === true, effective: effective[f.id], running, restartNeeded: running !== effective[f.id] };
    }),
    developmentOnly: DEVELOPMENT_ONLY.map(f => ({ ...f, running: f.env ? truthy(env[f.env]) : null }))
  };
}

export function setFeature(env = process.env, { id, enabled, expectedRevision, confirmed = false }, { file = featureFilePath(env), now = () => new Date().toISOString() } = {}) {
  const f = byId.get(id);
  if (!f) throw Object.assign(new Error('Unknown or locked feature.'), { status: 400 });
  if (typeof enabled !== 'boolean') throw Object.assign(new Error('enabled must be true or false.'), { status: 400 });
  if (enabled && f.risk === 'sends-email' && confirmed !== true) throw Object.assign(new Error('Sending needs explicit confirmation.'), { status: 400 });
  const current = readFeatureFile(file) || { version: 1, revision: 0, features: savedStates(env, null) };
  if (expectedRevision !== current.revision) throw Object.assign(new Error('Toggles changed elsewhere. Reload the page.'), { status: 409 });
  const features = { ...savedStates(env, current), [id]: enabled };
  // Switching a feature off also switches off anything that depends on it, so saved state stays honest.
  if (!enabled) { let changed = true; while (changed) { changed = false; for (const other of FEATURES) if (features[other.id] && (other.requires || []).some(r => features[r] === false || features[r] === undefined)) { features[other.id] = false; changed = true; } } }
  const doc = { version: 1, revision: current.revision + 1, updatedAt: now(), features };
  writeAtomic(file, doc);
  appendAudit(file, { at: doc.updatedAt, action: 'set', id, enabled, revision: doc.revision, environment: String(env.NMP_ENV || 'development') });
  return describeFeatures(env, { file });
}
