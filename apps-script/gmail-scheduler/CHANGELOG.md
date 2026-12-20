# Changelog

## 0.5 — Automatic tidy (20 Dec 2026)
- Privacy review finding 1: at most once an hour the tick deletes the stored copies (`Requests` rows) of every job recorded as SENT, CANCELLED, MISSED or BLOCKED more than 7 days ago, without waiting for Clear in JobApp.
- Same rule as `nmpSchedulerTidyFinished`: pending and UNKNOWN jobs keep their copies; `Jobs` receipts and script-property records stay, so nothing can be replayed. No email is sent.
- The last run time is kept in the script property `NMP_AUTO_TIDY_AT`.
- Until this version is pasted into the Apps Script editor, nothing changes: copies are still tidied only by Clear.

## 0.4 — Replies in the recruiter's thread (9 Dec 2026)
- Accepts `version: 2` schedule requests: a reply to a recruiter's emailed advert picked from Gmail. It must carry the recruiter's Gmail `threadId` and is sent with `Gmail.Users.Messages.send({raw, threadId})`, so it stays in their thread with the "Re:" subject.
- Version 1 requests are unchanged. A version 1 request that names a thread is blocked.
- Until this version is deployed, the old scheduler rejects version 2 requests ("envelope does not match"), so a reply is never sent as a new email.

## 0.3 — Tidy check (28 Nov 2026)
- New read-only `nmpSchedulerTidyCheck`: reports row counts by action, rejected requests with the reason, the scheduler status of every job listed for tidy, how many rows the next tick would delete, trigger count and lock state, plus a plain-English verdict. Counts only; nothing changed or sent.
- The check also reports the scheduler status of every job that still has stored rows, and how many rows belong to finished jobs.
- New owner-run `nmpSchedulerTidyFinished`: run from the editor (no dialog; it never holds the lock while waiting), deletes the stored copies of every job recorded as SENT, CANCELLED, MISSED or BLOCKED, without needing a request from the app. Pending and UNKNOWN jobs, receipts and replay protection are kept.
- Ticks now log what they did (busy lock, rows tidied) in Executions. Request checking is unchanged.

## 0.2 — Sheet tidy (27 Nov 2026)
- Signed `tidy` command: deletes stored request rows of finished jobs (SENT, CANCELLED, MISSED, BLOCKED) when the app clears them. Receipts and replay protection kept; pending and UNKNOWN jobs untouched.

## 0.1 — development candidate
- Existing Code.gs and appsscript.json remain the self-test pilot baseline.
- Add signed private-Sheet transport and a separate Google-hosted Gmail send worker.
- Add application schedule/review/cancel/status controls and existing-ledger reconciliation.
- Add offline protocol, service, HTTP, cloud-mock, worker and browser-fixture tests.
- Not live cloud-accepted or production-enabled; no Tampermonkey version changed.
