# JobApp (NewModularProduct): architecture

**Status:** current architecture, rewritten on 11 December 2026 against master `90d84e9`.
**Earlier versions:** the original design document (30 September 2026) and its dated additions up to 18 November 2026 are in Git history (`git show 38014ee:NewModularProduct-Architecture.md`).
**Companion documents:**
- [Design rules](docs/design-rules.md): how new code must be shaped, so the code does not turn into a monolith.
- [Architecture decisions](docs/architecture-decisions.md).
- [Letter formatting rules](docs/letter-formatting-rules.md).
- [Plan and status](NewModularProduct-Overall-Plan-Status.md).

---

## 1. Purpose

JobApp is Vijay's personal, local job-application system. It runs on his Windows PC as a small Node web server, with Python helpers and two browser user scripts. It:

1. imports job adverts (from LinkedIn through the advert reader, pasted from any job site, picked from a recruiter's Gmail message, or found by Job Scout in LinkedIn and Career Alert job-alert emails);
2. ranks his CVs against each advert and lets him pick evidence (approved scenarios) for it;
3. writes an evidence-led cover letter and, when asked, polishes it with Perplexity;
4. tailors a copy of his Word CV, and builds an export pack for career portals;
5. finds organisation contacts (LinkedIn contact bridge) and prepares outreach emails as Gmail drafts;
6. sends or schedules those emails only on an explicit, confirmed action;
7. tracks outcomes (replies, opens, link clicks) and turns them into insights, follow-ups and tone advice.

Nothing is applied for, sent or deleted without Vijay's explicit action. Automation stops before **Send emails**.

## 2. Environments

| | Development | Production | Release verification |
|---|---|---|---|
| Folder | `D:\monorepo\NewModularProduct` (Git working copy) | `D:\NewModularProduct-Production` (`releases\<commit>` plus `shared\`) | temporary copy during ship |
| Address | http://127.0.0.1:3000 | http://127.0.0.1:3100 | http://127.0.0.1:3200 |
| `NMP_ENV` | development | production | verification |
| State folder | `output\` or `NMP_STATE_DIRECTORY` | `shared\data` | copy of production data |
| Marker | green border and badge | red border, "PRODUCTION ·" tab title | purple |

Claude works only in development. The production folder is never opened or edited.

Runtime: Node 26 (ES modules, built-in `node:sqlite`), Python 3.13 workers, Microsoft Word through PowerShell for PDFs, Chrome with Tampermonkey.

## 3. Shape of the system

```
 Browser pages (server-rendered HTML + one small client script per page)
        |                         ^
        v                         |
 src/interfaces/http   one handler module per feature, wired by create-local-server.js
        |
        v
 src/application       use cases; depend on domain and on ports (plain objects passed in)
        |
        v
 src/domain            pure rules: no I/O, no clock, no environment, imports only domain
        ^
        |
 src/infrastructure    adapters behind the ports: SQLite stores, Perplexity, documents, files
        |
 python-worker         Gmail, Word/PDF, CV tailoring and Sheet workers (JSON over stdin/stdout)

 Outside the server:
 tampermonkey/         LinkedIn advert reader (v0.5.5) and contact bridge (v0.9.7), post to the local API
 apps-script/          Gmail scheduler bound to a private Google Sheet (cloud scheduling)
 tools/link-tracker/   Cloudflare Worker that redirects signed LinkedIn links and counts clicks
 tools/deploy/         ship, release verification, backups, storage contract, CI verification
 tools/maintenance/    bootstrap, audits, Gmail authorisation, evidence export and other owner tools
```

### 3.1 Layer rules

- **Domain** (`src/domain`, 53 files): pure functions. Takes everything as arguments, including `now`. Never imports from another layer. Checked: no domain file imports outside the domain.
- **Application** (`src/application`, 108 files): use cases. It receives stores, workers and adapters as arguments (ports) and never constructs them. One known exception to remove: `unsent-letter-update-service.js` imports `renderCoverLetterHtml` from `interfaces/http/cover-letter-html.js`.
- **Infrastructure** (`src/infrastructure`, 53 files): implements ports. SQLite stores open their own database file through `sqlite-open.js`. Perplexity adapters build one request, apply a time limit and never retry.
- **Interfaces** (`src/interfaces/http`, 106 files; `src/interfaces/cli`, 7 files): HTTP handlers, page rendering and browser scripts. `create-local-server.js` builds the use cases and passes them to the handlers. `run-local-server.js` reads configuration, opens the real stores and starts timers.
- **Config** (`src/config`): runtime settings, feature toggles (`feature-toggles.js`) and deployment runtime.

The [design rules](docs/design-rules.md) say how to add code within these rules.

### 3.2 HTTP pattern

Every feature since November follows the same pattern:

- `<feature>-http.js` exports `create<Feature>Handler({useCase, enabled, sendJson, sendHtml, sendText})`. The handler returns a function `(req, res, url) => boolean`, which returns `false` for routes that are not its own.
- `<feature>-client.js` (or `-controls.js`) is the page's browser script, served by the same handler. Script tags carry `nonce="__SCRIPT_NONCE__"` to satisfy the content security policy.
- Write routes check the origin. Pages outside development send `referrer-policy: no-referrer`, so a plain form POST arrives with `Origin: null`. That is accepted only with `Sec-Fetch-Site: same-origin` (see `sameOrigin` in `tone-outcomes-http.js`). JSON write routes also require a loopback connection and `content-type: application/json`.
- `create-local-server.js` currently wires 32 handlers in this way, including Job Scout, the tone advisor, the Reply assistant, outreach, CV tailoring and maintenance.

**Known monoliths.** These are the two largest files. They are frozen for new feature logic and must shrink over time (see the design rules):

| File | Lines | What it still does |
|---|---|---|
| `src/interfaces/http/create-local-server.js` | 2,364 | wiring for every feature, plus older inline routes and helpers from before the handler pattern |
| `src/interfaces/http/rendering.js` | 2,246 | shared page rendering for the older application, review and outreach pages |

Other large files are `review-page.js` (962), `application-automation.js` (669) and `outreach-queue-browser.js` (518).

## 4. Features and where they live

| Area | Domain | Application | Infrastructure / worker | Interface |
|---|---|---|---|---|
| Advert import | `job-description/`, `keywords/advert-requirements.js` | `linkedin-job-import.js`, `web-advert-import.js`, `recruiter-email-advert.js`, `vacancy-identity.js` | `applications/` job-import store | `job-import-http.js`; advert reader user script |
| Repeat-application check | `workflow/repeat-application.js` (`findRepeatApplications`) | called from review, automation and Job Scout | review and job-import stores | `repeat-application-http.js` |
| CV ranking and choice | `ats/ats-engine.js`, `cv/` | `recommend-cvs.js`, `cv-text-index.js`, `application-intelligence.js` | `cv-inventory/`, `cv_docx.py` | `cv-documents.js`, `cv-library-v1.*` |
| Evidence library and picker | `evidence/` | `assignment-evidence-library.js`, `achievement-evidence.js`, `evidence-learning.js`, `selected-cv-evidence-loader.js` | `assignment-evidence-library-v1.db` | `assignment-evidence-http.js`, `achievement-preparation-*` |
| Cover letter | `cover-letter/` (generation, validation, quality policy, portal letter, outreach closing) | `prepare-application.js`, `refine-cover-letter.js`, `structured-letter-policy.js`, `role-focused-letter-policy.js`, `senior-cover-letter-instructions.js`, `letter-keywords.js` | `refinement/perplexity-cover-letter-refinement-adapter.js` | `application-review-http.js`, `review-page.js`, `letter-*-controls.js` |
| Tone advisor | `cover-letter/tone-*.js` | inside the review and automation flows | `tone-advisor/sqlite-tone-decision-store.js`, `tone-decisions-v1.db` | `tone-advice-http.js`, `tone-outcomes-http.js` |
| Tailored CV | `cv/cv-tailoring-policy.js`, `cv/tailored-cv-ats.js` | `cv-tailoring.js` | `cv_tailor.py`, `documents/word-pdf-converter.js`, `cv-tailoring-v1.db` | `cv-tailoring-http.js`, `tailored-cv-controls.js` |
| Export pack and Save to folder | `cover-letter/portal-letter.js` | `export-application-pack.js` | `cover_letter_template_worker.py`, `applications/application-output-folder.js` | `application-export-controls.js` |
| Organisation research | — | `organisation-research-cache.js`, `research-organization.js` | `research/perplexity-company-research-adapter.js`, `workflow-automation-v1.db` | review page |
| Contacts | `outreach/` | `recruiter-contact-store.js`, `import-recruiter-contacts.js`, `email-domain-*.js`, `organisation-contact-actions.js` | stores, JSON files | `organisation-contact-http.js`; contact bridge user script |
| Outreach queue, drafts, sending | `outreach/` | `outreach-queue-service.js`, `gmail-*.js`, `send-run.js`, `compose-outreach-letter.js` | Gmail workers, `outreach.db`, `gmail-draft-deletions-v1.db` | `outreach-queue-http.js`, `outreach-*.js` |
| Cloud scheduling | — | `gmail-scheduling.js`, `scheduler-readiness.js`, `cloud-scheduler-runner.js` | `scheduler_sheet_worker.py`, Apps Script | `gmail-scheduling-*.js` |
| Automate one advert | — | uses the use cases above | — | `application-automation-http.js`, `application-automation.js`, `automation-sound.js` |
| Reply assistant | `replies/` | `recruiter-reply.js`, `gmail-reply-reader.js`, `gmail-reply-draft.js` | `gmail_reply_reader.py`, `gmail_reply_draft_worker.py`, `recruiter-replies-v1.db` | `recruiter-reply-http.js` |
| Outcomes and insights | `insights/` | `insights-snapshot.js`, `history-dashboard.js`, `dashboard-view.js`, `email-open-tracking.js`, `link-click-tracking.js`, `next-steps.js` | `application-insights-v1.db`, JSON signal files, link tracker | `insights-http.js`, `history-dashboard-http.js`, `next-steps-http.js` |
| Job Scout | `scout/` | `job-scout/` | `job-scout/sqlite-job-scout-store.js`, `perplexity-job-scout-adapter.js`, `gmail_reply_reader.py` (`find_job_alerts`) | `job-scout-http.js`, `job-scout-client.js` |
| Career-portal applications | `portal-applications/` | `portal-applications/` | `portal-applications/` (two sqlite stores), `gmail_reply_reader.py` (`find_portal_confirmations`) | `portal-applications-*.js`, `portal-confirmations-*.js` |
| Maintenance and system check | — | `maintenance-commands.js`, `maintenance-library.js`, `system-check.js` | `system_probe.py` | `maintenance-http.js`, `system-check-http.js` |

The newest features (Job Scout, the tone advisor) show the target shape: their own folders in domain, application and infrastructure, their own store file, and their own handler and client script.

## 5. Local data

Each environment has its own state folder. The release tool backs up the whole folder before every ship. `tools/deploy/storage-contract.json` (version 1, which must not change) states that schemas are never migrated automatically, and lists the additive stores.

| File | Holds | Owner |
|---|---|---|
| `application-reviews-v1.db` | applications, letters, versions | review |
| `job-imports-v1.db` | imported adverts | advert import |
| `outreach.db`, Gmail ledgers | outreach queue, drafts, sends | outreach |
| `gmail-draft-deletions-v1.db` | Gmail draft deletions (kept separate so the `outreach.db` schema did not change) | outreach |
| `application-intelligence-v1.db` | CV assessments | CV ranking |
| `application-insights-v1.db` | insights snapshots and outcomes | insights |
| `application-answers-v1.db` | answers to application questions | application questions |
| `assignment-evidence-library-v1.db` | assignments and approved scenarios | evidence library |
| `workflow-automation-v1.db` | organisation research cache, automatic-call count, portal exports | automation |
| `cv-tailoring-v1.db` | tailored CV versions; `cv_preferences` per CV | tailored CV |
| `recruiter-replies-v1.db` | Reply assistant threads | Reply assistant |
| `tone-decisions-v1.db` | tone suggestions, choices, AI tie-breaks, reply categories, tuning, coin tosses | tone advisor (additive) |
| `job-scout-v1.db` | Job Scout runs, candidates, preferences | Job Scout (additive) |
| JSON files | email-domain resolutions, imported contacts, link tracking and clicks, email-open signals, owner certifications, advert requirements, `features.json` | various |
| `tailored-cv-pdfs\`, `cover-letter-export\` | Word-made PDFs; the private letter template | documents |

The shared CV catalogue (`D:\NewModularProduct-Shared\cv-library\catalogue.json`) is used by both environments. Original CV files stay in `CV_FOLDER` and are never written. Files Vijay chooses to keep go to `APPLICATION_OUTPUT_FOLDER` (production `D:\JobApplications`, development `D:\JobApplications-Dev`). The app never overwrites them; a changed file gets `_copy2`.

## 6. External effects and their guards

| Effect | Guard |
|---|---|
| **Gmail read** (replies, recruiter emails, job alerts, mailbox check) | `gmail.readonly`; fixed searches; read-only calls (`messages.list`, `messages.get`); expected mailbox address checked. |
| **Gmail drafts** | `gmail.compose`; only on an explicit action or the Automate draft step; exact-content and version checks. |
| **Gmail send** | Only on the confirmed **Send emails** action, or a confirmed schedule. Approved send batches run on the server. Never automatic and never retried. |
| **Gmail delete drafts** | Only drafts the app created, per row or in bulk, on request. |
| **Perplexity** (Claude Haiku 5.5 via the Agent API) | Organisation research (automatic once per organisation, capped per day), letter polish, CV polish, tone tie-break, Job Scout second opinion. Cost is estimated first where the call is optional. Time limit applies. Never retried. |
| **Word** | PDF creation on request, with a 120-second limit. |
| **Cloudflare link tracker** | Signs LinkedIn links in outgoing emails; counts clicks. Recipients can opt out. |
| **Apps Script scheduler** | Private Sheet, its own pairing and signing keys; sends at the scheduled time. |
| **Files** | Writes only to the state folder and `APPLICATION_OUTPUT_FOLDER`. Never overwrites. |

Feature toggles (`src/config/feature-toggles.js`) gate every external effect. In production, `features.json` is the source of truth and a missing entry means off. Toggles that depend on others (for example Send emails needs Gmail and Mailbox check) are switched off when what they depend on is off.

## 7. Browser user scripts

- **LinkedIn advert reader v0.5.5** (`tampermonkey/LinkedIn-Job-Advert-Reader-v0.5.5-dual-port.user.js`): reads a LinkedIn job page, or the job shown beside a Jobs search or collection list, and posts it to port 3000 or 3100. It never takes the job title for the company. It reads, and never clicks, the Apply button to tell a career portal from Easy Apply.
- **Contact bridge v0.9.7** (`tampermonkey/Clean-LinkedIn-Contact-Bridge-v0.9.7-dual-port.user.js`): loads a company's People results (at most 15 people a tab), imports them under the application's email domain, tells the JobApp page about each import, and keeps LinkedIn tabs open until Gmail drafting starts.

Older versions remain in the folder as a record. Only the newest version is installed.

## 8. Testing

- **Node tests** (`node --test "tests/**/*.test.js"`, about 2,260 tests, around 7 seconds of test time). They use fake adapters, an in-memory SQLite database and no network.
- **Python worker tests**: `python -m unittest` with fake Gmail services.
- **Playwright browser specs** (`tests/ui`). Each spec builds its own `createLocalServer` with fakes, and stubs LinkedIn pages with `context.route`.
- **Test tiers** (`npm run test:smoke | test:changed | test:full`, rules in `tests/ui/test-tiers.json`). Every tier runs all Node tests. `changed` adds the specs at risk from the changed files, and is the tier to use while developing. Browser specs run with `NMP_ENV=verification`.
- **CI** (`.github/workflows/ci.yml`, Windows runner) runs `python tools/deploy/ci_verify.py`, the full suite, on pull requests and on master.

## 9. Release

`tools\deploy\ship.cmd` runs `local_delivery.py`, which:

1. copies master to `releases\<commit>`;
2. verifies it with a memory guard, Node, Python and the risk-based browser specs (`ship -Full` runs every spec);
3. backs up `shared\data`, then smoke-tests against a copy;
4. promotes the release.

A failed release folder, or a lock left by an interrupted ship, is moved aside on the next ship. Production server output goes to `shared\logs\production-*.log`.

## 10. Known gaps

- The two monoliths in section 3.2.
- The application-to-interfaces import in `unsent-letter-update-service.js`.
- `src/application` is mostly a flat folder of 108 files. Only `job-scout/` has its own folder.
- `src/interfaces/http` is one flat folder of 106 files, including a stray `responses.js.current-backup`.
- `tampermonkey/` keeps superseded user-script versions.
- Several old documents in `docs/` describe completed patch kits. They are records, not current guidance; the [plan and status](NewModularProduct-Overall-Plan-Status.md) says which documents are current.
