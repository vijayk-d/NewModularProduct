# Mark as important: design note

Status: proposed, waiting for Vijay to confirm (24 December 2026).

## What it does

Adds a **Mark as important** checkbox to the cover letter's rich text toolbar. When it is ticked, the emails JobApp
makes for that application carry the standard high-importance headers:

- `Importance: High` (Outlook and Microsoft 365 show a red **!** and can sort or filter by importance);
- `X-Priority: 1` and `X-MSMail-Priority: High` (older mail programs).

It does not move the email up the recipient's inbox (Outlook still sorts by date) and does not decide Focused or Other.
Some organisations strip the flag from outside email.

## Default per advertiser (Vijay, 24 December 2026)

| Advertiser relationship (first page) | Checkbox starts as |
| --- | --- |
| Recruitment agency (`recruitment-intermediary`) | Ticked |
| Not known (`unknown`) and any other value | Ticked |
| Direct employer (`direct-employer`) | Not ticked; you can tick it for this application |

Once you tick or untick it yourself, your choice is kept for that application and the default no longer applies. If you
have not touched it and the relationship changes, the checkbox follows the new default.

## Where it shows

- In the toolbar of the cover letter draft on the application page, at the end, after the Keywords check:
  `[✓] Mark as important`, with the tooltip "Adds the high-importance flag that Outlook shows as a red !. Ticked by
  default for recruiters and unknown advertisers, not for direct employers."
- The Outreach queue and the Approve list show "Marked important" next to each email that will carry the flag, so
  you see it before you approve.

## How it is built

- **Domain** `src/domain/outreach/mark-important.js` (pure): `defaultImportant(relationship)` and
  `isImportant(formData)` (your saved choice, otherwise the default).
- **Page script** `src/interfaces/http/mark-important-controls.js`, attached to the toolbar like
  `letter-keyword-controls.js` (rendering.js is frozen, so it is not changed beyond loading the script). It saves the
  choice through the existing application save as `formData.markAsImportant` (`true`, `false`, or absent for the
  default).
- **Queue rows**: the message snapshot records `importance: 'high'` or nothing when an email is queued, and the
  approval version (`messageEditVersion`) includes it. Changing the checkbox after approval holds the email for
  re-approval, the same as any other change.
- **Workers**: `_build_message` in `python-worker/gmail_draft_worker.py` (used by drafts and sending) adds the three
  headers only when `importance == 'high'`. No other header changes.
- **Toggle** `mark-as-important` (`ENABLE_MARK_AS_IMPORTANT`), requires `gmail`, off by default. With it off, the
  checkbox is hidden and no headers are added, whatever was saved.

## Drafts you send from Gmail

The headers go on drafts too. Whether Gmail keeps them when you open a draft and press Send in Gmail is not documented.
Before this is relied on, one manual test: make one draft with the flag to your own Outlook address, send it from
Gmail, and check for the red **!**. If Gmail drops it, the Approve list says "The important flag is kept only when
JobApp sends the email" for drafted emails.

## Rules kept

- Nothing is sent by this feature; it only adds headers to emails you already approve.
- No new tables or schema changes: the choice is one more field in the saved application, the flag one more field in
  the queue snapshot.
- No AI calls and no cost.
- Letter and subject wording are untouched.

## Questions for Vijay

1. Should the checkbox apply to every email of the application (as proposed), or would you like to untick it for one
   recipient on the Outreach queue, for example a director contacted through a recruiter's advert?
2. Replies made in the Reply assistant: keep them unflagged (as proposed), or follow the same checkbox?
