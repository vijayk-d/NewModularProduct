# Backup and restore of JobApp's private files

JobApp's private files are not in Git: production and development data, settings with secrets, the CV library, the original CVs, saved application files and Claude's working notes. `tools\maintenance\backup_private_files.py` copies them every day into **one encrypted 7-Zip archive** (AES-256, file names hidden too). It writes that archive to the cloud folders you choose.

- Sources are only read. Live databases are copied safely and checked.
- Nothing is sent anywhere except the encrypted archive written to your folders.
- A failed run is not retried; the next day's run tries again.
- Design: [private-backup-and-recovery-design.md](../private-backup-and-recovery-design.md).

## One-time set-up

Run each block from PowerShell.

1. **Settings.** These are the default sources, plus `D:\OneDrive\JobApp-backups`. Add your personal cloud folder as a second destination:
   ```powershell
   $ErrorActionPreference='Stop'; Set-Location 'D:\monorepo\NewModularProduct'; python tools\maintenance\backup_private_files.py configure --add-destination 'X:\YourCloud\JobApp-backups'; if ($LASTEXITCODE -ne 0) { throw 'configure failed' }
   ```
   It lists every source, and marks any it cannot find. To change things later, run `configure` again with `--add-destination` or `--remove-destination`, or use `--reset` to go back to the defaults. The settings live in `%LOCALAPPDATA%\JobApp-backup\config.json`.

2. **Passphrase.** First save a long passphrase (at least 16 characters) in your password manager. Then:
   ```powershell
   $ErrorActionPreference='Stop'; Set-Location 'D:\monorepo\NewModularProduct'; python tools\maintenance\backup_private_files.py set-passphrase; if ($LASTEXITCODE -ne 0) { throw 'set-passphrase failed' }
   ```
   - It is stored encrypted for your Windows account only (Windows data protection).
   - **Without the passphrase no archive can be opened.** Keep it in the password manager.
   - On a new PC, run `set-passphrase` again with the same passphrase.

3. **First backup now:**
   ```powershell
   $ErrorActionPreference='Stop'; Set-Location 'D:\monorepo\NewModularProduct'; python tools\maintenance\backup_private_files.py run; if ($LASTEXITCODE -ne 0) { throw 'backup failed' }
   ```

4. **Daily at 21:00.** It catches up next time the PC is on if 21:00 was missed:
   ```powershell
   $ErrorActionPreference='Stop'; Set-Location 'D:\monorepo\NewModularProduct'; python tools\maintenance\backup_private_files.py install-schedule --time 21:00; if ($LASTEXITCODE -ne 0) { throw 'schedule failed' }
   ```

5. **Restore drill.** Do it now, then monthly; see below.

## Checking it works

- The **System check** page has a row, *Daily encrypted backup to the cloud*:
  - green after a backup in the last 2 days;
  - amber when it is older, when there were warnings, or when it was never set up;
  - red when the last run failed.
- `python tools\maintenance\backup_private_files.py status` shows the last result and when the daily task runs next.
- A history of runs is kept in `%LOCALAPPDATA%\JobApp-backup\backup-log.txt`.

Each destination keeps the newest archive of each of the last 14 days, and of each of the last 8 weeks. Older `JobApp-backup-*.7z` files are removed. Nothing else in the folder is ever touched.

## Restore drill (monthly)

```powershell
$ErrorActionPreference='Stop'; Set-Location 'D:\monorepo\NewModularProduct'; python tools\maintenance\backup_private_files.py drill; if ($LASTEXITCODE -ne 0) { throw 'drill found a problem' }
```

1. It takes the newest archive and extracts it into a new folder, `D:\JobApp-restore-drill\<date-time>`. It never extracts over anything.
2. It checks every file against the archive's `manifest.json` (size and SHA-256), and runs an integrity check on every database.
3. It prints "passed", or names each problem. The report is saved as `drill-report.json` in that folder.

Look through the folder if you like, then delete it. Use `--archive <file>` to test an older archive.

## Restoring for real

The archive holds one folder per source: `production-data`, `production-config`, `development-env`, `development-output`, `development-data`, `development-evidence`, `cv-library`, `cv-originals`, `job-applications`, `job-applications-dev` and `claude-memory`.

1. Extract the chosen archive with `drill --archive <file>`, or with 7-Zip itself (right-click, then 7-Zip, then Extract, and type the passphrase) into a new folder.
2. **One file or one store:** stop production, copy the file from `production-data` back into `D:\NewModularProduct-Production\shared\data`, then start production. Restore databases only while the app is stopped.
3. **New PC:**
   1. Follow [developer-setup.md](../developer-setup.md) to install the tools and clone the repository.
   2. Copy `development-env` back to `.env`.
   3. Copy the CV library, the original CVs and the application folders back to their old paths.
   4. Rebuild production from master with ship.
   5. Stop production, then copy `production-data` and `production-config` into `shared\data` and `shared\config`.
   6. Start production.
   7. Run `set-passphrase` and `install-schedule` again.

## If something goes wrong

| Message | What to do |
|---|---|
| 7-Zip was not found | Install 7-Zip from https://www.7-zip.org. |
| No passphrase is stored on this PC | Run `set-passphrase`. |
| wrong passphrase | The archive was made with another passphrase. Check the password manager. |
| … overlaps the backed-up folder / is inside … | Choose a destination outside JobApp's folders. |
| Not found, so not backed up: … | That source folder is missing or unplugged. The rest was still backed up. |
| The database copy failed its check | Keep the original. Run System check and look at the Databases row. |

Production's own release backups (`shared\backups`) remain as before. They are made at each ship, on the same disk.
