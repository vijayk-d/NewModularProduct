# Gmail scheduler

Status: accepted in development; available in production once the owner completes the "Production set-up" below. Production is off until Cloud scheduling is switched on in the Features page.

## Preserved source
Code.gs and appsscript.json are the user's existing self-test pilot and manifest. The installer does not overwrite either file. Scheduler.gs is the new application worker. appsscript.scheduler.json is a proposed extended manifest, NOT an automatically activated manifest. Tampermonkey files and their @version headers are not modified.

## Workflow and limits
The application review freezes the prepared MIME, including signature and one CV attachment. Recipient, body, subject, attachment names/hashes and send instant require fresh explicit approval. The existing send ledger reserves the application/recipient so this app cannot separately send it while reserved. Gmail drafts are scheduled as frozen copies: the original draft is retained and later draft edits do not change the scheduled copy. Do not send that draft manually.

Messages and CV bytes are uploaded as base64 MIME into the existing private scheduler Sheet. Base64 is not encryption. The confirmation explicitly discloses the upload. No credentials or signing key are put in the Sheet. Signed commands and signed status receipts bind the account, exact Sheet ID and namespace. The worker requires owner-only Sheet permissions on every tick and again before dispatch. It never reads the inbox.

Requested time is converted from the displayed browser timezone; review browser time, Europe/London and UTC before confirmation, including DST. Minimum two minutes; maximum 30 days. Google trigger timing is best-effort. One message per tick; maximum 15-minute late window, then MISSED. Encoded MIME limit 4 MiB (smaller than immediate-send limits); oversize mail is rejected, never truncated. Maximum 200 local scheduling records and 10,000 request rows for this candidate. Do not delete cloud job markers, rows or local ledgers to bypass limits; archival/reconciliation needs review.

SENDING is durably recorded before Gmail is called. An interrupted attempt becomes UNKNOWN, with no automatic retry. Gmail API acceptance records its real message ID; this is not delivery or ATS confirmation. Cancellation is only a request until the cloud confirms CANCELLED, and cannot recall an in-flight send. A cancel arriving before an uncertain schedule upload leaves a tombstone that blocks delayed publication.

Local status is under the development state directory in gmail-scheduler-v1/jobs.json. Existing outreach.db uses its existing send ledger; there is no SQL schema change. Do not reset/reseed/restore either state to clear uncertain outcomes. Refreshing cloud status reconciles authenticated terminal outcomes to the existing ledger. If reconciliation fails, preserve the job and Gmail IDs and do not resend. Only one local app instance should control this namespace.

## Installation and offline validation
Extract the delivery ZIP into the repository, stop development on port 3000, leave production on 3100 alone.

    python tools/GmailScheduling/install.py --root . --check
    python tools/GmailScheduling/install.py --root . --apply --verify

The first command validates an isolated candidate checkout using synthetic fixtures, no .env and no network. The installer backs up exactly the five modified baseline files and refuses changed HEAD/source, staging, payload conflicts, symlink paths or a changed pilot manifest. It preserves existing Code.gs/appsscript.json, all Tampermonkey files and all runtime databases. It makes no Git writes or Google calls.

After application source installation, restart development normally and visit /outreach-scheduling. Scheduling remains disabled until explicitly configured. The ordinary outreach queue also has a scheduling link.

    python tools/GmailScheduling/install.py --root . --verify
    python tools/GmailScheduling/install.py --root . --browser

--browser runs the packaged synthetic Playwright UI fixture; it does not use a real mailbox or CV. Full-project release verification and actual cloud acceptance are separate.

## Later activation — separate user-approved steps, not part of install
1. Review the candidate manifest additions: Gmail send-only and Drive per-file access, plus advanced Gmail v1 and Drive v3 services. Preserve the existing scopes required by the pilot. No inbox/read/modify Gmail scope is requested. Drive per-file authorisation to this bound Sheet must actually work; failure blocks sending. Do not broaden scopes to bypass a failure.
2. In the SAME existing bound Apps Script project, add Scheduler.gs, leaving Code.gs unchanged. After approving the scope changes, use appsscript.scheduler.json as the project manifest in the Google editor. Ensure the advanced services/APIs are enabled for that Apps Script project. Do not recreate the dedicated OAuth setup or Sheet. No public web app or external endpoint is used.
3. Generate one 32-byte random key locally (64 lowercase hex characters). Store the same value only in local development .env as CLOUD_SCHEDULER_SIGNING_KEY and in Script Properties as NMP_SCHEDULER_KEY. Do not send it in chat or save it in source. Reuse the existing CLOUD_SCHEDULER_OAUTH_* credentials, CLOUD_SCHEDULER_SPREADSHEET_ID, CLOUD_SCHEDULER_NAMESPACE and expected GMAIL_FROM_ADDRESS. Do not change production configuration.
4. Only after reviewing/approving cloud activation, manually run nmpSchedulerInstall and accept its explicit dialog. It initialises only empty Requests/Jobs tables and creates only nmpSchedulerTick. Existing nonempty table layouts are not overwritten. This function sends no email, but enables future already-approved requests to be processed. Do not run optionBPilotTick or create duplicate pilot jobs for this activation.
5. Separately set NMP_ENV=development and enable development flags ENABLE_CLOUD_SCHEDULING=true and NMP_ALLOW_DEVELOPMENT_INTEGRATIONS=true. Existing Gmail flags/configuration needed for the normal send-preview path must also be enabled deliberately; the installer changes no flags. Restart development.
6. Review and approve exactly one self-addressed application-like test with a synthetic attachment. Check scheduled acknowledgment, cancel-before-dispatch, then one approved timed send and real Gmail message ID reconciliation. PC-off execution, signature/attachment fidelity, cancellation race, sharing/permission failure and interrupted dispatch require real acceptance before normal application use. Do not test on recruiters.

The package is not fully accepted Gmail scheduling until the Windows composed app/browser checks and these Google-side checks pass. No automatic setup, authorisation, trigger activation or live send is performed by any installer/test command.

## Production set-up (owner-run, once)
Production has its own scheduler Sheet, namespace, pairing key and signing key, and its own local state
(`shared\data\gmail-scheduler-v1\jobs.json`). It never shares the development Sheet or keys. Verification releases cannot schedule.
Run these from the development folder (`D:\monorepo\NewModularProduct`); the tool only edits scheduler keys in `production.env`
and keeps a backup of it under `var\maintenance\scheduler-setup`.

1. Authorise the dedicated scheduler client against production (the Google sign-in opens in the browser):
   `python tools/maintenance/configure_cloud_scheduler.py --config D:\NewModularProduct-Production\shared\config\production.env --production-config --client-file <scheduler client JSON outside the repo> authorise`
2. Create the private production Sheet ("NewModularProduct - Scheduled Mail (Production)"):
   `python tools/maintenance/configure_cloud_scheduler.py --config ... --production-config create-sheet`
3. Generate the production signing key and the private set-up file:
   `python tools/maintenance/configure_cloud_scheduler.py --config ... --production-config worker-setup-file`
   It prints where the private file is. It holds the Sheet ID, pairing key and `NMP_SCHEDULER_KEY`. Never upload it.
4. Open the production Sheet > Extensions > Apps Script. Add `Scheduler.gs` (and the picker files if you use them), use
   `appsscript.scheduler.json` as the manifest, enable the advanced Gmail and Drive services, and set the Script Property
   `NMP_SCHEDULER_KEY` to the value from the private file. Run `nmpSchedulerInstall` once and accept its dialog.
5. In production, open Features and switch on Gmail connection, Mailbox check, Send emails and Cloud scheduling. Restart production.
6. Open System check: the "Gmail scheduler" row should say Ready. Then schedule one email to yourself, 5 minutes ahead,
   and confirm it arrives and shows as SENT after Refresh. Do not test on recruiters.

To pause production scheduling, switch Cloud scheduling off in Features. That stops new schedules only; cancel existing ones
on the scheduling page and wait for CANCELLED.

## Rollback
Before any cloud jobs are published, restore only source files from the install backup and remove only the new files recorded in installation.json. Never restore databases or mail-history state. After activation/publication, request cancellations and obtain terminal cloud acknowledgment, then pause the worker using nmpSchedulerPause; an in-flight send cannot be recalled. Preserve local and cloud state/tombstones and reconcile outcomes before rolling back source. Do not delete an operation lock without checking whether its process is still running.

## Local flags, queue deletion and cloud execution
Turning local flags off, closing the laptop, stopping port 3000, deleting a queue row or rolling back application source does NOT cancel an accepted cloud schedule. Use explicit cancellation and wait for signed cloud acknowledgment. If local API access is disabled, nmpSchedulerPause can stop future trigger runs after explicit confirmation, but it does not cancel jobs or recall an in-flight message. Never assume a pause/disable is a cancellation.

Use only the existing bound Apps Script project for this Sheet/namespace. Do not create another worker project or clone scheduling state to bypass reservations. Do not rotate the signing key while pending/uncertain jobs exist.

## Tidying the Sheet (Clear all completed)

Each scheduled email is stored in full (including the CV attachment) in the `Requests` tab until it is tidied. The tab holds at most 10,000 rows, after which scheduling stops.

- **Clear** and **Clear all completed** on the Recorded schedules list now also send one signed `tidy` request. It lists the cleared records whose stored copy has not been tidied yet, up to 200 per click.
- On its next run (within a minute or two), `Scheduler.gs` deletes the `Requests` rows of those jobs, but only when their cloud status is SENT, CANCELLED, MISSED or BLOCKED. Pending and UNKNOWN jobs are never touched, so an uncertain send keeps its copy for inspection.
- The tidy request's own rows are deleted too. `Jobs` receipts and script-property records are kept, so a deleted request can never be replayed or sent again.
- Records cleared before this change are included in the next Clear. If nothing new is left to clear, **Clear all completed** stays enabled while older records still need tidying.
- If the tidy request cannot be sent, the records are still cleared in the app and the message says so. Nothing retries automatically; click Clear again later.
- **Tidy the Sheet again** (Recorded schedules list) is the safety net if the Sheet still holds cleared copies, for example because the script was out of date or the old tidy rows were removed by hand. It asks again for every cleared record, 200 per click; use **Clear all completed** for any remaining batches. Copies already gone are skipped, so asking again is harmless. One request per click, never automatic.
- **Automatic tidy (from 0.5, 20 Dec 2026):** you no longer need to click Clear for the Sheet to be tidied. At most once an hour the tick deletes the `Requests` rows of every job that finished (SENT, CANCELLED, MISSED or BLOCKED) more than 7 days ago. Pending and UNKNOWN jobs keep their copies, and receipts stay, so nothing can be replayed. Gmail's Sent folder keeps every sent email.
- The app now limits **active** (not cleared) schedules to 200, so clearing completed records also frees room for new schedules.

**One-off step after shipping:** open the scheduler Sheet > Extensions > Apps Script, replace the contents of `Scheduler.gs` with the version in this folder and save. The trigger and keys stay as they are. Until you do this, tidy requests are ignored safely and their rows simply wait in the Sheet; the updated script removes them on its first run.

## When the Requests tab is not tidied

In the Apps Script editor choose `nmpSchedulerTidyCheck` and click Run. It is read-only and sends nothing. It reports counts only: rows by action, any rejected request with the reason, the scheduler status of each job listed for tidy, how many rows the next tick would delete, and a one-line verdict. Only SENT, CANCELLED, MISSED and BLOCKED copies are ever deleted; pending and UNKNOWN jobs keep theirs. Each tick also writes a "Sheet tidy" or "Scheduler busy" line under Executions.

If the check shows rows of finished jobs but no tidy request, run `nmpSchedulerTidyFinished` from the editor. Running it is the confirmation (dialogs cannot open from the editor); the result is in the execution log. It deletes only the stored copies of SENT, CANCELLED, MISSED and BLOCKED jobs, sends nothing, and keeps receipts and replay protection.

Full maintenance and troubleshooting runbook (expired authorisation, untidied Requests rows, what to leave alone): `docs/maintenance/gmail-scheduler.md`.
