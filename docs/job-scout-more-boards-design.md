# Job Scout: more job boards (design note)

**Status:** confirmed by Vijay on 19 December 2026, with the proposed answers to all five questions in section 8. Building waits for the sample emails (section 5).

From the Job Scout review on 19 December 2026: the daily run goes on, the AI second opinion stays on, and Job Scout should also read the alert emails from Civil Service Jobs, Indeed, Reed, Jobs.co.uk and CV-Library. This note covers the new boards only. It keeps the design of [job-scout-design.md](job-scout-design.md): read-only sources behind the same port, scoring unchanged, and you decide what to import.

## 1. What changes for you
- Job Scout also lists adverts from the alert emails these boards already send to your Gmail. Each card shows its board ("Civil Service Jobs", "Indeed" and so on).
- You choose which boards Scout reads, with a tick box per board in the Job Scout preferences. All are unticked at first.
- **Import:** a LinkedIn card works as now (it opens the advert for the advert reader). A card from another board opens that board's advert in a new tab. You then copy the advert into JobApp with the existing "paste from any job site" import, so no new userscripts are needed.
- **The same job on two boards:** if two cards share the same organisation and job title within 14 days, Scout shows one card and lists the other board on it, so you don't review the same job twice.

## 2. Reading the emails (Python worker, read-only)
- `find_job_alerts` in `python-worker/gmail_reply_reader.py` takes a `source` id. Each id maps to one fixed Gmail search on that board's alert sender, held in an allow-list in the worker, for example `civil-service-jobs → from:<sender address>`. No free-text search is accepted.
- The rest stays as now: `gmail.readonly`, the mailbox check, `messages.list` and `messages.get` only (no read-state or label changes), and at most `MAX_JOB_ALERTS` a run.
- One worker call per ticked board, each with its own result. If one board fails, the others still show, and the failed board says why and how to fix it. No retries.

## 3. Parsing and sources (application and domain)
- One pure parser per board: `src/domain/scout/parse-<board>-alert.js` turns an alert email's text into cards (title, organisation, location, salary, work pattern, link, job id where the board has one).
- One source factory per board in `src/application/job-scout/advert-sources.js`, with the same shape as the LinkedIn one. `sourceKey` is `<board>:<job id>`, or `<board>:<hash of the link>` when the board gives no id.
- Scoring (`score-advert.js`), the weak-match list, the repeat check and the AI second opinion are unchanged. They already work on title, organisation, location and work pattern.
- Alert links are often tracking redirects. Scout stores the link as it comes and opens it only when you click Import. It never visits it in the background.

## 4. Settings, toggle and cost
- New feature toggle `job-scout-more-boards` (needs `job-scout`), off by default in development and production.
- Board choice is saved with the existing Job Scout preferences (`/api/job-scout/preferences`); no new store or table. If a new field is needed, it is additive only.
- No new paid calls. The daily run stays free. The AI second opinion still covers the top 10, whichever board they came from.

## 5. Samples needed before building
Each board's email layout is different, and I can't see your mailbox. For each board, please save **one recent alert email** (in Gmail: ⋮ > Download message, which gives an `.eml` file) to a private folder outside the repository, for example `D:\Private\job-alert-samples\`. I read them once to write the parser, then build test fixtures with your name, email address and any tracking codes replaced by made-up values. Only the anonymised fixtures are committed, and you check them first.

## 6. Build order
One board per branch, so each can be checked against your real emails before the next. The suggested order follows public-sector fit: Civil Service Jobs, then Reed, Indeed, CV-Library, Jobs.co.uk.

**Update, 19 December 2026:** Vijay chose **Career Alert** (`alerts@careeralert.co.uk`, careeralert.co.uk) as the first board, because its alerts are already arriving and no Civil Service Jobs alert was in the mailbox yet. It is built on `feat/job-scout-career-alert`: worker source `careeralert`, `src/domain/scout/parse-career-alert.js`, `src/domain/scout/job-boards.js`, `src/domain/scout/same-job.js` and `createCareerAlertSource`. Career Alert gives no job id, so a card's key is organisation, title and location; its tracking links change in every email. A job already listed from another board is not added again: the existing card says "Also in a Career Alert email", with that board's link. The worker also now reads text that is labelled UTF-8 but written in Windows-1252, so "£" survives. Then the other boards follow, in the order above.

## 7. Files
- `python-worker/gmail_reply_reader.py`: the sender allow-list and the `source` parameter. Python tests.
- `src/domain/scout/parse-civil-service-jobs-alert.js` (and one file per later board), with node:test tests from the anonymised fixtures.
- `src/application/job-scout/advert-sources.js`: one factory per board. Plus the cross-board duplicate rule in a small domain function, `src/domain/scout/same-job.js`.
- `src/config/feature-toggles.js`: `job-scout-more-boards`.
- `src/interfaces/http/job-scout-http.js` and `job-scout-client.js`: board tick boxes, the board name on cards, and Import opening the advert for non-LinkedIn cards. A Playwright spec in `tests/ui`.

## 8. Questions for Vijay (proposed answers in brackets)
1. Are these the right boards, and is the build order right? [Civil Service Jobs, Reed, Indeed, CV-Library, Jobs.co.uk]
2. Is "Jobs.co.uk" the board at jobs.co.uk, or did you mean Totaljobs? [jobs.co.uk; confirm with a sample email]
3. Should importing from other boards use the existing paste import, rather than new userscripts per board? [Yes]
4. Should the same job on two boards show as one card? [Yes, matched on organisation and title within 14 days]
5. One toggle for all new boards plus a tick box per board, rather than five toggles? [Yes]
