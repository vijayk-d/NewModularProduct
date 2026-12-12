# Design note: daily encrypted backup, recovery drill and Re-authorise Gmail button

**Status:** agreed by Vijay on 12 December 2026 (parts A, B and C; both application folders included; daily at 21:00). Parts A and B built.
**Follows:** [design rules](design-rules.md). This is owner tooling under `tools/maintenance/`. It adds no app data store and changes no schema.

## 1. Why

Everything outside Git sits on the D: drive: development state, production data and its release backups, the CV library, secrets and saved application files. The release backups (`shared\backups\before-…`) live inside the production folder on the same disk, so a disk failure, theft or ransomware would lose both the data and every backup.

## 2. Part A: daily encrypted backup to the cloud

### What it copies (a manifest file, read-only towards every source)

| Item | Source | Notes |
|---|---|---|
| Production data | `D:\NewModularProduct-Production\shared\data` | Databases are copied with SQLite's backup API, then `quick_check`, so a running app is safe. |
| Production settings | `…\shared\config\production.env` | Secrets: Gmail, Perplexity and scheduler keys. |
| Development settings and state | `D:\monorepo\NewModularProduct\.env`, `output\`, `data\`, `evidence\` | About 63 MB. |
| Shared CV library | `D:\NewModularProduct-Shared\cv-library` | catalogue, ownership, evidence database (text indexes rebuild themselves, so they are skipped). |
| Original CVs | the `CV_FOLDER` named in `.env` | Read only. |
| Saved application files | `D:\JobApplications`, `D:\JobApplications-Dev` | Can be left out if they are large. |
| Claude memory | `C:\Users\vijay\.claude\projects\D--monorepo-NewModularProduct\memory` | So working notes survive a new PC. |

Not copied: `node_modules`, release folders (they can be rebuilt from Git), `shared\backups` (older copies of the same data), logs, `var\`.

### How

1. A Python script, `tools/maintenance/backup_private_files.py`, builds a staging copy in `%LOCALAPPDATA%\JobApp-backup\staging`. It checks every database it copies and writes `manifest.json`, with each file's size and SHA-256.
2. 7-Zip (already installed) packs the staging copy into **one AES-256 archive with encrypted file names** (`-mhe=on`): `JobApp-backup-<yyyy-mm-dd>-<hhmm>.7z`. A 7z archive opens on any PC with 7-Zip and the password. JobApp is not needed to restore.
3. The archive is written to each destination folder you list: `D:\OneDrive\JobApp-backups` and your personal cloud folder. Each is written to a temporary name and renamed when complete, so the sync never uploads half a file. The staging copy is then deleted.
4. **Retention:** keep the newest 14 daily archives and the newest archive of each of the last 8 weeks, in each destination. Only files that match `JobApp-backup-*.7z` are ever removed.
5. A small status file (`last-backup.json`: time, size, result, destinations) is shown on the System check page. It turns amber after 2 days without a successful backup.

### The password

- You choose a long passphrase **and keep it in your password manager**. Without it, the archives cannot be opened, even by you.
- The script stores it once, locally, encrypted with Windows' own user protection (DPAPI, via PowerShell `ConvertFrom-SecureString`). Only your Windows account on this PC can read it, and Claude never sees it. On a new PC you type it in again.
- The passphrase reaches 7-Zip through standard input, not the command line, so it never appears in the process list or logs.

### Daily schedule

- `backup_private_files.py install-schedule --time 21:00` registers a Windows scheduled task under your account. It runs daily, and catches up after a missed run (for example when the PC was off).
- No automatic retry: a failed run is recorded and shown, and the next day tries again.
- `uninstall-schedule` removes the task. `run` makes a backup now. `status` shows the last result.

### Safety rules

- Sources are opened read-only. Nothing in production or development is changed or moved.
- The script refuses a destination inside the repository, the production folder or a source folder.
- Claude builds and tests it against fake folders only. **You** run it against your real folders. Claude never runs it against production.

## 3. Part B: recovery drill (roadmap step 5)

`backup_private_files.py drill` proves the backups can be restored:

1. It takes the newest archive (or one you name) and extracts it into a **new** folder, `D:\JobApp-restore-drill\<date>`. It never extracts over anything.
2. It checks every file against `manifest.json` (size and SHA-256) and runs `PRAGMA integrity_check` on each database.
3. It writes a short drill report. You delete the drill folder afterwards.

**Change while building:** the optional `--open` step is dropped. Starting JobApp against restored production settings could switch on Gmail or scheduled jobs from a throw-away copy. The file and database checks prove the restore without that risk.

Run it once now, and then monthly. The report names any file that fails, and why.

The same document, `docs/maintenance/backup-and-restore.md`, will also say how to restore one file, a whole store, or everything onto a new PC.

## 4. Part C: Re-authorise Gmail button (small item)

**Today:** when the Gmail token dies, you stop production and run `gmail_read_access.py reset` in PowerShell, then start production again.

**Proposed:** a **Re-authorise Gmail** button on the System check page, shown only when the Gmail sign-in check fails.
- It opens Google's consent page in a new tab, using the same PKCE flow as the reset tool, with a redirect back to the local app.
- Only a callback that matches the same-origin and state checks is accepted. The app then checks that the mailbox matches `GMAIL_FROM_ADDRESS` and has every permission it needs.
- It saves the new refresh token by backing up the settings file and replacing only `GMAIL_OAUTH_REFRESH_TOKEN`, like the tool does today. It then reloads the token without a restart.
- Nothing is sent, and drafts are untouched. A wrong mailbox or a missing permission saves nothing.
- This needs one new route in a new `gmail-authorisation-http.js`, plus a use case under `src/application/gmail-authorisation/`. The command-line tool stays as the fallback.

## 5. Other small items

- **Backup branch** `backup/automation-company-people-tabs-22a74bf`: delete at the next maintenance round, as you asked.
- **Actions minutes:** check them yourself under GitHub → Settings → Billing and plans, since Claude can no longer read the private repository's details.
- **Toggles now on** (Job Scout AI second opinion; tone AI tie-break, coin toss, adverts like this one): to be recorded in the plan-status document with this change.

## 6. Tests

- Python unit tests use temporary folders, a fake 7-Zip and a fake password store:
  - the manifest and staging;
  - database checks;
  - retention;
  - refusing unsafe destinations;
  - no overwrite on restore;
  - a drill that catches a damaged file.
- One test packs and unpacks a real 7z archive when 7-Zip is present, and is skipped otherwise.
- The Gmail button gets Node tests with a fake Google token endpoint, and one Playwright spec. No network.

## 7. Risks

- **Lost passphrase means lost backups.** It must be kept in your password manager.
- **The cloud holds encrypted personal data.** It is AES-256 with file names hidden, but the passphrase strength matters.
- **Size:** about 70–150 MB per archive, depending on the saved application files. 14 daily plus 8 weekly archives is about 2–3 GB per destination. You can leave out `D:\JobApplications*` to shrink it.
- **The app is not involved.** No schema, store or production change, and no cost.

## 8. Decisions needed

1. The path of your personal cloud folder (besides `D:\OneDrive`).
2. Whether to include `D:\JobApplications` and `D:\JobApplications-Dev`.
3. The time of day for the daily run (default 21:00).
4. Whether to build Part C now, or after Parts A and B.
