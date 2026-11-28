# Gmail scheduler: maintenance and troubleshooting

How to diagnose and fix the cloud Gmail scheduler: the app, the private scheduler Sheet, and Scheduler.gs in its bound Apps Script project. Nothing here sends email. Never delete Jobs rows or script properties: they are the receipts and the replay protection.

## Start here: read the reason

Since 28 Nov 2026 every scheduler failure shows its real reason:

- **Batch results** (outreach queue, after Schedule): "Schedule publication unconfirmed (…reason…)".
- **Tidy the Sheet again / Clear** (Scheduled emails page): "The Sheet tidy request could not be sent (…reason…)".

| Reason contains | Cause | Fix |
|---|---|---|
| `Google sign-in for the scheduler failed: the saved authorisation has expired or was revoked` | The scheduler's OAuth refresh token is dead | [Re-authorise](#re-authorise-the-scheduler) |
| `Google API error 403` / `PERMISSION_DENIED` | The account lost access to the Sheet, or an API is disabled in the scheduler's Google Cloud project | Check the Sheet still belongs to the sender account and that the Drive and Sheets APIs are enabled |
| `Request archival required` | The Requests tab is near 10,000 rows | [Tidy the Requests tab](#requests-tab-still-holds-rows) |
| `Sheet identity mismatch` / `Account mismatch` | `production.env` points at a different Sheet or account | Compare with the setup receipt under `var/maintenance/scheduler-setup`; do not create a new Sheet |
| `Scheduler operation lock exists` | An earlier app operation was interrupted | Stop the app, check Scheduled emails after restart, then ask before removing `gmail-scheduler-v1/operation.lock` in the state folder |
| `Google could not be reached` | Network | Try again later by hand (there is no automatic retry) |

"No send reserved" in the message means nothing was created for that email, so it is safe to schedule again. "Publication unconfirmed" without it means a reservation may exist: click Refresh on Scheduled emails before scheduling that email again.

## Re-authorise the scheduler

Symptom: every schedule and tidy fails with the sign-in reason above.

**Root cause seen on 28 Nov 2026.** The scheduler's OAuth app was in **Testing** status. Google expires refresh tokens of Testing apps after 7 days, so production stopped 8 days after go-live. The app was published to **In production** that day, so new tokens no longer expire on a timer. They can still be revoked: by a password change, by removing access at myaccount.google.com/permissions, or after six months unused.

1. **Google Cloud Console**, in the dedicated scheduler project (not the Gmail project). Go to Google Auth Platform → Audience: the publishing status must be **In production**.
   - If **Publish app** is greyed out, go to Branding and fill in the app name, the support email, the developer contact, and a home page and privacy policy link. A public `https://github.com/vijayk-d` is fine; the repository is private. Add `github.com` under Authorised domains and click **Save**, then publish.
   - Do not upload a logo: that forces Google verification.
2. **The Desktop-client JSON.** It is kept outside the repository on purpose. Find it (file names only):
   ```powershell
   Get-ChildItem -Path "$HOME\Downloads","$HOME\Documents","$HOME\Desktop" -Filter 'client_secret_*.json' -Recurse -ErrorAction SilentlyContinue | Select-Object FullName, LastWriteTime
   ```
   If it is missing, go to Google Auth Platform → Clients → the Desktop client, and either click Download JSON or use **Add secret** and download the new secret. Use the same client production already uses; the tool refuses a different client ID.
3. **Stop production**, then run from the development folder:
   ```powershell
   $ErrorActionPreference='Stop'; Set-Location 'D:\monorepo\NewModularProduct'; python tools\maintenance\configure_cloud_scheduler.py --config 'D:\NewModularProduct-Production\shared\config\production.env' --production-config --client-file 'C:\path\to\client_secret.json' authorise; if ($LASTEXITCODE -ne 0) { throw 'Authorise failed' }
   ```
   - Type `AUTHORISE`, then sign in as the sender account. On an "unverified app" screen, choose Advanced → Go to the app.
   - The tool must end with "Scheduler credentials saved locally…". It backs up `production.env` and replaces only the three `CLOUD_SCHEDULER_OAUTH_*` values. For development, omit `--config` and `--production-config`.
4. **Start production** (`start-production.bat`). The new token is read at start.
5. **Check:** click Refresh on Scheduled emails, then **Tidy the Sheet again** (it should say "Sheet tidy requested…"), then schedule again.

## Requests tab still holds rows

The Requests tab stores a signed copy of each scheduled email until it is tidied. Clearing completed records in the app sends a tidy request, and the next one-minute tick deletes the copies of finished jobs (SENT, CANCELLED, MISSED, BLOCKED). Pending and UNKNOWN jobs keep theirs on purpose.

In the Apps Script editor (always paste the latest `apps-script/gmail-scheduler/Scheduler.gs` from master first):

1. Run **`nmpSchedulerTidyCheck`**. It is read-only and reports counts in the execution log:

   | Field | Meaning |
   |---|---|
   | `rowsByAction` | What the Requests tab holds |
   | `requestsRejected` | Tidy or schedule requests the script refuses, with the reason (usually a key or Settings mismatch) |
   | `storedJobStatuses` | Status of every job that still has stored rows |
   | `rowsOfFinishedJobs` | Rows that are safe to delete |
   | `verdict` | What to do next |

2. If finished rows are listed but no tidy request is waiting, run **`nmpSchedulerTidyFinished`**. Running it is the confirmation; there is no dialog, because dialogs cannot open from the editor and would hang until timeout. It deletes only finished copies and logs "Manual tidy: deleted N of M…".
3. If the app's tidy never arrives, read the app's message: it now gives the reason (see the table above).

Each tick also logs "Sheet tidy: deleted N row(s)…" or "Scheduler busy…" under Executions. A tick with no such line found no tidy request.

## Leave alone

- **Jobs tab.** One small signed receipt per job, no email content. The app's Refresh reads it to confirm final status. The script stops at 2,000 rows; archive properly before then, never by hand.
- **Script properties `NMP_JOB_V1_*`.** These are the replay protection: they stop a frozen email from ever being sent twice.
- **The scheduler key** (`NMP_SCHEDULER_KEY`) and `production.env` signing values. Changing either makes every signed request invalid.

## Where things live

- `apps-script/gmail-scheduler/Scheduler.gs`: the cloud worker (tick, tidy, tidy check, manual tidy).
- `python-worker/scheduler_sheet_worker.py`: the app's Sheet transport (inspect and append) and safe failure reasons.
- `src/application/gmail-scheduling.js`: schedule, cancel, clear, re-tidy.
- `tools/maintenance/configure_cloud_scheduler.py`: authorise, inspect and setup.
- `tools/maintenance/diagnose_gmail_scheduler.mjs`: a read-only readiness check.
