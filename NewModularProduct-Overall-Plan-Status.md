# JobApp (NewModularProduct): plan and status

**Status date:** 11 December 2026. **Master:** `90d84e9`.
**Earlier versions:** the dated reconciliations from 30 September to 20 November 2026 are in Git history (`git show 8f9f98d:NewModularProduct-Overall-Plan-Status.md`).
**Read with:**
- [Architecture](NewModularProduct-Architecture.md).
- [Design rules](docs/design-rules.md).
- [Architecture decisions](docs/architecture-decisions.md).
- [Letter formatting rules](docs/letter-formatting-rules.md).

## 1. Release state

| | Commit | Source |
|---|---|---|
| Master | `90d84e9` (11 Dec) | Git |
| Last ship Vijay confirmed | `e48e431` (10 Dec) | Vijay. Job Scout (`44780c1`) has since been tested by Vijay in production, so a later ship has run. |
| Waiting for ship confirmation | everything after the last ship, up to `90d84e9` | check the production commit on the Maintenance page |

Shipping is Vijay's step: wait for CI to go green on master, stop development, then run the ship one-liner in CLAUDE.md.

## 2. What JobApp does today

All of the following is merged to master, with Node and Playwright tests.

### Adverts and applications
- **Advert import:** from LinkedIn with advert reader v0.5.5 (job pages and the Jobs search list); pasted from any job site; picked from a recruiter's Gmail message (a recruiter address you enter, days back 1 to 90, 14 by default).
- **Apply-online leads (toggle, off by default; from 20 Dec 2026):** **Scan for leads** on `/apply-online-leads` reads the replies to emails JobApp sent (read-only, last 14 days by default, up to 90) and lists one card per organisation that asked you to apply online or join its talent community, with its links labelled (careers page, talent community, a specific role). Card actions: Add a role from their site, Joined talent community, Check again on (default 14 days after the reply), Thank them (Reply assistant, Gmail draft only), Done, Not for me. No AI, no cost, nothing sent. New file `apply-online-leads-v1.db` ([docs/apply-online-leads-design.md](docs/apply-online-leads-design.md)).
- **Check drafts in Gmail (from 21 Dec 2026):** on the Sending page, **Check Gmail** (per application) and **Check all in Gmail** under Drafts ready to check find out, read-only, whether you sent or deleted JobApp's drafts in Gmail yourself (at most 25 per press, no retries). A draft sent from Gmail is recorded as sent with Gmail's own time, so it counts as contacted and its replies are tracked; one gone and not found in Sent stays listed until you press **Remove from list**. Works for deleted applications too. The background send queue also marks a draft you sent from Gmail as sent and carries on instead of pausing. No new tables ([docs/check-drafts-in-gmail-design.md](docs/check-drafts-in-gmail-design.md)).
- **Career-portal applications (toggle, off by default; from 28 Dec 2026):** a **Career portal** section on each application holds how to apply (Career portal, Not a career portal, Not known), the portal link, an **Applied online** tick box, its date and a reference. Once someone has been emailed, Next steps shows **Apply online** until it is ticked, with a filter for just that list. Easy Apply is left out. Advert reader v0.5.5 reads the route from LinkedIn's Apply button without clicking it, and sends the portal link when the page holds it; your own choice always wins. **Portal confirmations** (its own toggle, off by default; from 29 Dec 2026) reads the "we have received your application" emails in Gmail when you press the button, matches them to applications and ticks **Applied online** with one click each. Design: [docs/portal-applications-design.md](docs/portal-applications-design.md).
- **Mark as important (toggle, off by default; from 24 Dec 2026):** a **Mark as important** checkbox at the end of the cover letter toolbar. Ticked, the application's drafted and sent emails carry the high-importance headers Outlook and Microsoft 365 show as a red !. Ticked by default for recruitment agencies and unknown advertisers, not for direct employers; your choice is kept per application. The Approve list shows "Marked important"; changing it after approval holds the email for re-approval. Reply assistant replies are never flagged. No new tables ([docs/mark-as-important-design.md](docs/mark-as-important-design.md)).
- **Job Scout:** reads LinkedIn job-alert emails (`jobalerts-noreply@linkedin.com`, read-only) and ranks each advert on CV and evidence fit, location and work pattern, past outcomes and freshness. Import opens the advert for the advert reader. Status filter: All, New, Import opened, Already imported or applied. The AI second opinion is switched on in production (12 Dec); the daily run (07:30) is a separate toggle, still off.
- **Parked adverts:** **Park selected advert** in Imported adverts keeps an advert for later, for example to apply through the organisation's career portal. It is neither removed nor sent, and you can add an optional note, such as the portal link. Parked adverts leave the default list and appear under the **Parked** filter; a later send or export shows as Complete; **Unpark** undoes it. Design: [docs/imported-adverts-parked-design.md](docs/imported-adverts-parked-design.md).
- **Repeat-application warning:** flags an advert that looks like one saved before. The same role in a different location is not a repeat.
- **Saved applications:** Complete or In progress status, readable Saved at, delete.
- **Application address:** Polish, Apply, research, CV choice, contacts and role title all return to the application's own address, so refreshing never resubmits.

### CVs and evidence
- **CV ranking:** from the full indexed CV text, with role codes as a shortlist and a match percentage per evidence CV.
- **Evidence library:** assignments and approved scenarios, imported from a starter pack, with a read-only export script. Requirement themes and an advert gap check.
- **Evidence picker:** suggests scenarios for each application from its advert, role and sector. At most four employers and two scenarios per employer, ticked only when nothing is ticked yet.
- **Tailored CV:** a copy of the Word CV with only the Summary, employer bullets and an optional Key achievements section changed. Word-made PDF.
- **Export pack:** Word and PDF letter from the private template, the CV in the chosen format, and Save to folder with an Open folder button.

### Letters
- **Structured letter:** opening, two to four evidence bullets, employer alignment, the strong-fit paragraph (which adds evidence the bullets do not already show), an optional early-weeks paragraph, a clearance line when the advert asks, and an audience closing (direct employer, recruitment agency or public sector). See the [letter formatting rules](docs/letter-formatting-rules.md).
- **Polish:** Perplexity polish with Standard, Extended or custom length; an "Allow over the word limit" tick box, ticked by default (automation stops for a length check before applying a letter over the limit); the polish gate before queueing, drafting or sending.
- **Keywords:** advert requirements in four groups, phrase highlights (at most five, one per paragraph, never the job title), and evidence matched in any word order.
- **Tone advisor (phases 1 to 5):** suggests a tone with reasons, with an optional AI tie-break, reply-category outcomes, tuning you approve, an optional coin toss, and "adverts like this one" (the AI tie-break, coin toss and "adverts like this one" are switched on in production since 12 Dec). Automate sets the tone unless you picked one; elsewhere it is advice only.
- **Suggested tone preselected:** until an application is polished, its Letter tone starts on the tone advisor's suggestion. Change it to make it your choice; a suggestion left as it was does not teach Tone tuning. A saved tone always stays.

### Outreach and Gmail
- **Contacts:** contact bridge v0.9.7 imports a company's People results (at most 15 a tab) under the application's email domain. Email domains save themselves. Rail items show contact counts.
- **Outreach queue:** server-side pagination, fast queries, rows ticked on arrival, delete Gmail drafts per row or in bulk.
- **Targeted contact ticks (toggle, off by default):** ticks the job poster, up to 5 recruiters or talent people and up to 10 decision-makers in your areas, closest to the advert first. Leaders in other areas are listed but not ticked. Anyone emailed in the last 14 days is shown with their history but not ticked; nothing is blocked. The rules can be changed in Ticking rules on the application page. Design: [docs/outreach-targeting-and-send-queue-design.md](docs/outreach-targeting-and-send-queue-design.md).
- **Background send queue (toggle, off by default):** **Approve and queue for sending** on an application's Outreach queue approves its emails once; JobApp sends them one at a time in the background while you move to the next application. The **Sending page** (`/sending`) shows each application's emails (waiting, sent, held for re-approval, not sent, check Gmail Sent) with Pause, Resume, Stop, Remove and Approve again, and **Try again** on a "Not sent" item (from 20 Dec 2026: it goes back to Waiting and is sent only after you press Resume; "Check Gmail Sent" items are never tried again). A "Not sent" message now names the step that failed (Gmail sign-in, Gmail error, CV file, email) and how to fix it. An email changed after approval is held; a problem pauses the queue and nothing is retried; at most 100 a day (`SEND_QUEUE_DAILY_LIMIT`). New file `send-queue-v1.db`. **Background drafting:** **Queue drafts** makes an application's Gmail drafts in the background (nothing is sent); the page, now **Sending and drafting**, shows **Drafts ready to check** with **Approve sending**. With the queue on, an Automate run queues its drafts and finishes; you approve sending later ([docs/drafting-queue-design.md](docs/drafting-queue-design.md); the earlier Approve-step ending is in [docs/automate-send-queue-design.md](docs/automate-send-queue-design.md)).
- **Gmail drafts and sending:** drafts on an explicit action; Send emails runs approved batches on the server; a draft already sent from Gmail is recorded as sent.
- **Re-authorise Gmail (System check):** when the Gmail sign-in check fails, a button opens Google sign-in (PKCE, temporary 127.0.0.1 listener). It checks both Gmail permissions and the sender mailbox, backs up the settings file, replaces only `GMAIL_OAUTH_REFRESH_TOKEN` and uses it at once without a restart. One attempt per click; the Maintenance command stays as a fallback.
- **Cloud scheduling:** Apps Script scheduler in production since 20 November.
- **Automate one advert:** from the form to Gmail drafts. It picks the CV you chose (or the highest ATS-scored one if you tick that option), opens the company People tab once, drafts every row, and is complete once every email is a Gmail draft. It stops before Send emails. Pause, Continue, sound cues and a movable panel. It stops if the browser blocks LinkedIn tabs.
- **Reply assistant:** reads the recruiter's reply from Gmail (read-only), suggests evidence-led answers by topic, drafts the reply in the recruiter's own Gmail thread, and drafts follow-ups after interviews, applications and rejections.

### Outcomes and insights
- Outcome per application. Replies update Outcome. Email opens come from Mailsuite reports. Link clicks come through the Cloudflare link tracker, with opt-outs.
- Insights page, evidence learning, the history dashboard (accuracy fixes, charts, pagination), next steps and the activity indicator.

### Operations
- `ship.cmd`: verification with risk-based browser specs, a backup of every store, smoke test, promotion. Failed releases and stale locks are moved aside.
- Test tiers: `npm run test:smoke | test:changed | test:full`. CI runs the full suite on master.
- **Runtime: Node 26 and Python 3.13** (from 18 Dec, in CI too). After this PC moved to Node 26 and Python 3.13, production refused to start the active release ("Node runtime changed"). The recovery is to correct the Python path in the launcher, trust the repository in git, then ship a new commit; it is in [tools/deploy/README.md](tools/deploy/README.md#after-a-node-or-python-reinstall). Delivery used to refuse that new commit too, because it checked the old release's runtime when it only needed its storage contract; since 18 Dec it checks only the old release's files, and the runtime check still guards starting and rolling back.
- **UI layout** ([docs/ui-layout-design.md](docs/ui-layout-design.md)): a layout spec checks every menu page at desktop and phone width (Phase 0). Phase 1: the top bar fits on a phone, a Skip to content link, keyboard-friendly menus, and the shared page kit (`page-kit.css`, `page-kit.js`). Phase 2: Sending, Next steps, Job Scout, System check and Feature toggles use the kit. Phase 3: the Insights and Tone pages, Dashboard and Maintenance library use it too. Phase 4: Outreach queue, Email scheduling and the three libraries; the CV library now has the top bar. Phase 5a: the application page heading names the application, the top bar keeps its own style there, Saved applications uses the kit and the New application form's styles moved out of rendering.js. Phase 5b: a shorter application page behind the Shorter application page toggle (application-page-compact, off by default): finished sections and the polishing settings fold to one-line summaries, and the next step shows at the top. Phase 5c (same toggle; [docs/application-page-compact-lists-design.md](docs/application-page-compact-lists-design.md)): the long lists fold too (linked and organisation contacts, sent history, selected achievements, the imported advert), Polishing folds once the letter has been polished, and the queue starts at 10 rows per page. Phase 6 (finish): the application pages take their colours from the page kit and unused page backgrounds are removed. The UI layout work is complete; open question: reorder the application page's sections into the rail's groups.
- Maintenance page, System check (including the Gmail sign-in), database size report, slow-step log, Gmail token check and reset.
- Daily encrypted backup of every private file (AES-256 7-Zip archive to OneDrive and a second cloud folder, 14 daily + 8 weekly kept) and a monthly restore drill: `tools\maintenance\backup_private_files.py`, runbook [docs/maintenance/backup-and-restore.md](docs/maintenance/backup-and-restore.md).

## 3. Decisions in force

See [architecture decisions](docs/architecture-decisions.md), ADR-009 onwards, for the reasoning. In short:
- Perplexity stays the AI provider (8 December).
- New data only in new files or tables.
- Gmail is read-only except for explicit drafts and sends.
- No automatic retries.
- Automation stops before Send emails.
- The tone advisor only sets the tone inside Automate.
- Feature toggles are off by default.
- Every change follows the [design rules](docs/design-rules.md).

## 4. Next candidates, in Vijay's order (set 19 December 2026)

1. **Evidence library owner inputs:** NS&I and Home Office engagements, supplier, statement-of-work and service-level work, stage gates, and one setback. Vijay supplies these; they are saved through the app with his approval per scenario.
2. **Job Scout more job boards:** reviewed on 19 December 2026. The daily run goes on (Vijay switches the `job-scout-daily` toggle in production) and the AI second opinion stays on. First board: Career Alert (Vijay's choice), behind the `job-scout-more-boards` toggle (off by default) and a tick box in Job Scout preferences. Next: Civil Service Jobs, Reed, Indeed, CV-Library and Jobs.co.uk alert emails, one board per branch ([design note](docs/job-scout-more-boards-design.md), confirmed 19 December 2026; building waits for one sample email per board).
3. **Re-authorise Gmail button:** built (System check); try it the next time the sign-in check fails.
4. **Privacy and security review:** done on 19 December 2026 ([review](docs/privacy-security-review-2026-12-19.md)). Next fixes: the scheduler deletes its email copies 7 days after a job finishes; contact details are removed from CV and profile text before AI calls; Vijay deletes the two old `.env` backups.
5. **Monolith reduction, alongside feature work** ([design rules section 9](docs/design-rules.md#9-clean-up-backlog-do-when-touching-the-area)): move inline routes out of `create-local-server.js`, split `rendering.js` by page, and fix the application-to-interfaces import.
6. **Recovery drill:** built as `backup_private_files.py drill`; run it once after set-up, then monthly.
7. **Explained, not requested:** automation runs in several tabs at once (this would need per-advert runs).
8. **Interview tracking (parked for the future, 19 December 2026):** stages, dates and preparation notes per application, building on Outcome and the Reply assistant follow-ups. Design note on branch `docs/interview-tracking-design`, not yet confirmed.
9. **Portal confirmations, follow-up** ([design note](docs/portal-applications-design.md)): check the rejection wording against a real rejection email, and tick strong matches automatically only once they have proved reliable.

## 5. Current documents

| Document | Use |
|---|---|
| [README.md](README.md) | setup, environments, documentation map |
| [CLAUDE.md](CLAUDE.md) | rules for Claude Code sessions |
| [NewModularProduct-Architecture.md](NewModularProduct-Architecture.md) | current architecture |
| [docs/design-rules.md](docs/design-rules.md) | how to shape new code |
| [docs/architecture-decisions.md](docs/architecture-decisions.md) | decisions with reasons |
| [docs/letter-formatting-rules.md](docs/letter-formatting-rules.md) | letter and email formatting rules |
| [docs/job-scout-design.md](docs/job-scout-design.md) | Job Scout design note |
| [docs/job-scout-more-boards-design.md](docs/job-scout-more-boards-design.md) | Job Scout: more job boards (confirmed) |
| [docs/cover-letter-template.md](docs/cover-letter-template.md) | export pack template |
| [docs/maintenance/](docs/maintenance/) | Gmail authorisation and scheduler runbooks |
| [docs/cicd-guide.md](docs/cicd-guide.md), [docs/commands.md](docs/commands.md), [docs/developer-setup.md](docs/developer-setup.md), [tools/deploy/README.md](tools/deploy/README.md) | operations |

The other files in `docs/` record earlier patch kits, plans and checkpoints. Keep them as history, but do not take them as current guidance where they differ from the documents above.
