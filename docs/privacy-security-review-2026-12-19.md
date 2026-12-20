# Privacy and security review, 19 December 2026

**Scope** ([programme note](programme-2026-11-20.md), areas 28–30): how long data is kept, what leaves the PC (Perplexity, Gmail, the scheduler Sheet, the link tracker), and the email copies held at rest in the scheduler Sheet. It also covers a quick check of secrets in Git and the local server's exposure.

**Method.** Code reading on master `5fc029c`, plus read-only checks: production System check, and one request to production with a foreign Host name. No personal data, CV, `.env` file, database or the production folder was opened. File names and sizes were listed only.

## Findings

| # | Finding | Risk | Proposed fix | Effort |
|---|---|---|---|---|
| 1 | **Scheduler Sheet keeps full email copies.** Each scheduled email sits in the Requests tab as a full email (base64 MIME), with the recipient, body and attachments (CV, cover letter). The copy is signed but not encrypted. It is deleted only when you click Clear on finished records in JobApp, or run `nmpSchedulerTidyFinished`. Once a message is sent, Gmail's Sent folder holds the same email, so the Sheet copy is redundant. | Medium: anyone who gets into the Sheet (a sharing slip or a compromised Google account) can read past applications and CVs. | The Apps Script tick also deletes the stored copy of every job that has been finished (SENT, CANCELLED, MISSED, BLOCKED) for more than 7 days. The rule is the same as today's tidy: UNKNOWN and pending jobs keep their copies, and receipts stay, so nothing can be replayed. Plus a one-off check by you that the Sheet is shared with no one. | Small: script change plus a redeploy by you |
| 2 | **Contact details go to Perplexity unnecessarily.** Letter polishing and evidence drafting send the full text of the selected CV, and letter polishing also sends the LinkedIn profile PDF text. These usually contain your phone number, email address and postal address, which the letter does not need. | Medium (data minimisation): personal contact details sit with a third-party AI provider. | Remove email addresses, phone numbers and postal-address lines from the CV and profile text before any AI request. This would be one pure domain function, used by every adapter that sends CV or profile text, with tests. The letter's contact block is added locally, so nothing is lost. | Small to medium |
| 3 | **Old `.env` backups in the development folder.** `.env.shared-cv-….bak` (29 Oct) and `.env.before-gmail-read-…` (23 Nov) hold secrets from that time. Git ignores them, but they are spare copies of keys that may still work. | Low | You delete them once the encrypted backup holds the current settings. (Claude cannot read or delete them.) | Minutes |
| 4 | **Recruiters' messages go to Perplexity.** Reply drafting sends the recruiter's message, their name and the job, which is someone else's personal data. | Low: needed for the feature, sent only when you click, and one call. | Keep. State it on the Reply assistant page, so it is a visible choice. | Small (optional) |
| 5 | **No deletion rule for contacts.** Imported recruiter contacts and outreach records stay until you delete them. No automatic retention rule was found. | Low | Later: a "contacts not used in 12 months" list for you to review and delete. Nothing would be deleted automatically. | Medium (later) |
| 6 | **Your name is written into the code** (43 files, 88 places). | Information: the repository is private. | Only if the code is ever shared: move it to configuration. | n/a |

## Checked and fine

- **Local server:** it listens on 127.0.0.1 by default, and every request with a Host name other than `localhost`, `127.0.0.1` or `[::1]` is refused. A test request to production with `Host: evil.example` got HTTP 403, so DNS-rebinding pages are blocked. Write routes also check the origin, the loopback address and, where used, a form token.
- **Secrets in Git:** a scan of tracked files found no API keys, OAuth refresh tokens, client secrets, private keys, owner email address or phone numbers. The test files use made-up addresses, and the Job Scout fixture was anonymised and checked by you.
- **Backups:** daily 7-Zip AES-256 archives with encrypted file names, a passphrase protected by Windows DPAPI, automatic pruning of old archives, and a restore drill.
- **Link tracker:** it records only a random link id, which link, the time and a scanner flag. No IP address, location or device is stored, records expire after 90 days, and there is a public `/privacy` page.
- **Gmail permissions:** read-only, compose (drafts and sending) and the Drive file permission. No full-mailbox permission is requested, and Gmail sign-in currently passes in production.
- **Job Scout** reads only fixed alert senders, read-only.

## Not covered (outside this code)

- **Your Google account:** 2-step verification, and the sharing settings of the scheduler Sheet (finding 1).
- **Perplexity:** the API account's data-retention settings. Check them in Perplexity's API settings; this review does not assume what they are.
- **The production folder,** which is never opened by Claude.

## Progress

- **20 Dec 2026, finding 1:** `Scheduler.gs` 0.5 deletes stored copies of jobs finished more than 7 days ago, at most once an hour. It takes effect once you paste the new `Scheduler.gs` into the Apps Script editor. Your check that the Sheet is shared with no one is still open.
- **20 Dec 2026, finding 2:** a pure domain function (`src/domain/privacy/strip-contact-details.js`) removes email addresses, phone numbers and postal-address lines from the CV and LinkedIn profile text before cover-letter polishing and evidence drafting send them to Perplexity. CV polishing already sends only the summary and bullets.

## Suggested order

1 (scheduler auto-tidy), then 2 (strip contact details), then 3 (your one-off clean-up). Each fix goes on its own branch with tests. Findings 4 and 5 can wait.
