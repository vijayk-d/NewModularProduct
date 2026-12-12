# Gmail authorisation: drafts, signature and Reply assistant

The app's own Gmail token (`GMAIL_OAUTH_CLIENT_ID`, `GMAIL_OAUTH_CLIENT_SECRET`, `GMAIL_OAUTH_REFRESH_TOKEN` in the app configuration) is used to read your Gmail signature, find replies, and create drafts. It belongs to the **Gmail** Google Cloud project, which is separate from the scheduler project (see [gmail-scheduler.md](gmail-scheduler.md)). Nothing here sends email.

## Start here: read the reason

Since 30 Nov 2026 a signature failure shows its real reason, for example in Reply assistant → Create Gmail draft:

| Message contains | Cause | Fix |
|---|---|---|
| `Google sign-in for Gmail failed (invalid_grant): the saved authorisation has expired or was revoked` | The Gmail refresh token is dead | [Re-authorise Gmail](#re-authorise-gmail) |
| `Google API error 403` with `insufficient authentication scopes` | The token lacks a permission | Run `check` below, then `authorise` |
| `The authorised Gmail mailbox is not the configured sender` | The token was made for a different account | Re-authorise, signing in as `GMAIL_FROM_ADDRESS` |
| `Your Gmail signature is empty or too large` / `has no readable text` | The send-as signature in Gmail settings | Set a text signature for the sending address in Gmail |
| `Google could not be reached` | Network | Try again later by hand (there is no automatic retry) |

The signature needs only `gmail.readonly` (or `gmail.compose` plus `gmail.readonly`, which the app already asks for); `gmail.settings.basic` is not required to read it.

## Re-authorise Gmail

**Quickest way (from 12 Dec 2026), with JobApp running:**

1. Open **System check**.
2. When *Gmail sign-in (saved token still works)* shows **Fix**, click **Re-authorise Gmail**.
3. Sign in as the sender and tick every Gmail permission.
4. You return to System check with the result. Nothing else is needed:
   - the previous settings file is kept beside it as `<file>.before-gmail-reset-<time>`;
   - only `GMAIL_OAUTH_REFRESH_TOKEN` is replaced;
   - JobApp uses the new sign-in at once, without a restart.

A wrong mailbox, a missing permission or a cancelled sign-in changes nothing. An unfinished sign-in expires after 5 minutes. If the button is missing, or JobApp was started without a settings file, use the command-line steps below.

**Cause seen on 30 Nov 2026.** Reply assistant drafting failed with "Your Gmail signature could not be read". Read access was added on 23 Nov, which issued a new Gmail refresh token. If the Gmail project's OAuth app is in **Testing** status, Google expires that token after 7 days, exactly as happened to the scheduler on 28 Nov. Drafts, sending and finding replies all use the same token, so they fail too.

1. **Confirm it** (read-only, prints permissions only, never the token):
   ```powershell
   $ErrorActionPreference='Stop'; Set-Location 'D:\monorepo\NewModularProduct'; python tools\maintenance\gmail_read_access.py check --env 'D:\NewModularProduct-Production\shared\config\production.env'; if ($LASTEXITCODE -ne 0) { throw 'Check failed' }
   ```
   `Token refresh failed (HTTP 400, invalid_grant)` means the token is dead. A list of permissions that includes `gmail.readonly` and `gmail.compose` means the token is fine, so read the reason in the app instead.
2. **Google Cloud Console**, in the **Gmail** project (the one whose client ID matches `GMAIL_OAUTH_CLIENT_ID`, not the scheduler project). Go to Google Auth Platform → Audience: the publishing status must be **In production**. If it says Testing, click **Publish app**.
   - If **Publish app** is greyed out, fill in Branding as described for the scheduler in [gmail-scheduler.md](gmail-scheduler.md#re-authorise-the-scheduler). Do not upload a logo.
   - Gmail permissions are restricted, so Google shows an "unverified app" screen at sign-in. That is expected for a personal app; no verification is needed for your own account.
3. **No client JSON is needed.** The tool reads the client ID and secret already in `production.env`; only the refresh token is replaced.
4. **Stop production**, then reset the token from the development folder (also on the Maintenance page as **Gmail token: reset (expired or revoked)**):
   ```powershell
   $ErrorActionPreference='Stop'; Set-Location 'D:\monorepo\NewModularProduct'; python tools\maintenance\gmail_read_access.py reset --env 'D:\NewModularProduct-Production\shared\config\production.env'; if ($LASTEXITCODE -ne 0) { throw 'Reset failed' }
   ```
   - `reset` ignores the dead token and asks afresh for drafting and reading permissions. Until this branch is merged, `authorise` does the same job for a dead token.
   - Sign in as the sender account. On the "unverified app" screen, choose Advanced → Go to the app, and tick every Gmail permission shown.
   - The tool must end with "Gmail authorisation reset. Backup of the previous file: …". It backs up `production.env` and replaces only `GMAIL_OAUTH_REFRESH_TOKEN`; nothing is saved if the mailbox differs or a permission is missing.
5. **Start production** (`start-production.bat`). The token is read at start.
6. **Check:** run step 1 again (it should list the permissions and say "YES - nothing to do"), then Reply assistant → Create Gmail draft. Look in Gmail Drafts; nothing is sent.

After publishing, the token no longer expires on a timer. It can still be revoked by a password change, by removing access at myaccount.google.com/permissions, or after six months unused.

## Where things live

- `python-worker/gmail_signature_reader.py`: reads the send-as signature; returns a safe failure reason.
- `src/application/gmail-message-presentation.js`: runs the reader and adds the signature.
- `src/application/recruiter-reply.js`: Reply assistant drafting.
- `tools/maintenance/gmail_read_access.py`: `check` and `authorise` for the Gmail token.
