# Job Scout — design note

Approved by Vijay on 6 December 2026 and built on branch `feat/job-scout`.

Job Scout is JobApp's first agent. It reads job-alert emails you already receive, decides which adverts are worth your time, and shows a ranked shortlist. You decide what to import. It never applies, drafts or sends anything, and never changes your mail.

## 1. Sources (read-only, behind a port)
- **Port** `src/application/job-scout/advert-source-port.js`: `collect({after, limit}) → [{sourceKey, title, company, location, workPattern, link, jobId, receivedAt, source}]`. Later sources (Indeed, Reed or Civil Service Jobs alert emails, RSS) are new adapters only.
- **First adapter: Gmail job alerts.** A new read-only action, `find_job_alerts`, in `python-worker/gmail_reply_reader.py`. It uses the same pattern as the existing `find_tracking_alerts`: `gmail.readonly`, mailbox check, a fixed search (`from:jobalerts-noreply@linkedin.com after:<day before the last successful run>`; the first run looks back 7 days), at most 50 messages. It never marks mail as read or changes labels.
- The pure parser `src/domain/scout/parse-job-alert.js` turns each alert into cards (title, company, location, `linkedin.com/jobs/view/<id>`).
- **Limit:** alert emails carry the title, company, location and work pattern, not the full advert. So Scout scores on those. The full advert arrives only when you import it.

## 2. Scoring: pure domain function `src/domain/scout/score-advert.js` (0–100)
| Factor | Weight | Data used |
|---|---|---|
| Role and evidence fit | 50 | Title and snippet terms against each CV's role code and its top 12 evidence statements, using the same top-12 rule as `chooseCvs`. Gives "matches DM evidence 8/12". |
| Location and work pattern | 20 | Your preferences, set on the page: places, plus how much you accept remote, hybrid or on-site. Unknown scores neutral. |
| Past outcomes | 20 | Similarity to past applications (`titleKey` from the repeat check, plus same organisation), weighted by outcome. Interview or offer counts most, then replied, then link clicks or opens. No reply or rejected counts slightly against. Gives "similar to roles that got replies". |
| Freshness | 10 | Days since the alert. |

- **Weak matches:** a score below your weak-match score (default 45), or a job title containing a word on your exclude list (for example "Developer"), goes to a folded "Weak matches" list, so adverts outside your skill set do not crowd the shortlist.
- **Gate, not a score:** if `findRepeatApplications` matches a saved application or an existing import (same LinkedIn ID, same organisation and title, and so on), the card goes to "Already applied or imported" with the reason.
- Each card shows the score, a factor breakdown and one plain-English reason built from the factors. No invented claims.

## 3. Optional AI step (Perplexity, existing adapter)
- Off unless the `job-scout-ai` toggle is on. It runs on manual runs only; daily runs are always free.
- It re-ranks the top 10 and adds one "AI view" line per card. The estimate shows first. You set a per-run limit ($0–$1, default $0). If the estimate is above the limit, the step is skipped. One call, never retried.

## 4. Manual and automatic runs share one use case
- `src/application/job-scout/run-job-scout.js`: `runJobScout({trigger: 'manual'|'daily', sources, stores, now, maxUsd})`. It collects, de-duplicates against earlier candidates, scores, saves and records the run.
- One run at a time, enforced by a lock row. A failed source is recorded as failed and not retried.
- **Manual:** the new page **Insights → Job Scout** (`/job-scout`) has "Run Job Scout now" and "Rescore without reading Gmail" (after changing preferences or importing an advert). The link sits in the Insights menu so the top bar still fits at 1024px.
- **Automatic:** new toggles in `src/config/feature-toggles.js`:
  - `job-scout`: needs `gmail`, off by default;
  - `job-scout-daily`: needs `job-scout`, off by default.
  - An in-process daily trigger in the local server checks every 15 minutes. If daily is on, it runs once per calendar day after `JOB_SCOUT_DAILY_TIME` (default 07:30). Once today's run is recorded, successful or failed, nothing more happens until tomorrow, so there are no retries. It runs only while JobApp is running; there is no Windows scheduled task.

## 5. Shortlist page and Import
- Ranked cards: score, reason, source link, received date. Buttons: **Dismiss** (undo available) and **Import**.
- Preferences on the page: places, how welcome remote, hybrid and on-site work is, title words to leave out, and the weak-match score.
- **Import** reuses the existing job import. It opens the LinkedIn advert in a new tab, and your Tampermonkey reader imports it as usual (full description included). Scout then links the card to that import by LinkedIn job ID and shows "Imported". No scraping, and nothing is fetched by the server.

## 6. Storage (new file only)
- New `job-scout-v1.db` in the state folder, with tables `scout_runs`, `scout_candidates` (unique source key; status new / dismissed / import-opened / imported; score; reasons JSON) and `scout_preferences`. It holds only the card facts, not email bodies.
- Registered in `tools/deploy/storage-contract.json` as an additive store. Existing databases and schemas are unchanged.

## 7. Tests
- node:test: alert parser, scoring (each factor, gate, reason text), use case with fake source and stores (manual and daily, once a day, no retry, spend limit), daily trigger timing, toggles.
- Python unittest: `find_job_alerts` with a fake service.
- Playwright: the `/job-scout` page with a fake source (run, ranked cards, Dismiss, Import link). No network.
