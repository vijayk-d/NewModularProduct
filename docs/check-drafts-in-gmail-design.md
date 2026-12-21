# Check drafts in Gmail: design note

Status: confirmed by Vijay (21 December 2026).

## Problem

JobApp makes Gmail drafts, and you sometimes send or delete them in Gmail yourself. JobApp finds this out only when it
tries to send the draft: the send check looks in Sent, records the email as sent and sends nothing again. Until then the
rows stay "Draft made".

When the application was deleted (for example Kernel – Client Delivery Lead, 7 drafts sent from Gmail), nothing ever
tries, so the emails are never recorded as sent. As a result:

- they are missing from Sent today and the Outreach history;
- Apply-online leads and reply tracking do not read their replies, because both use recorded sends;
- JobApp does not know those addresses were already contacted.

## Proposal

A **Check Gmail** button in "Drafts ready to check" on the Sending page, for each application, including deleted ones.
It runs one read-only check of that application's made drafts, with no retries:

| What Gmail shows | What JobApp does |
| --- | --- |
| The draft is still a draft | Nothing; it stays under Drafts ready to check. |
| The draft is gone and was sent (Sent email to the same single recipient, same subject, sent after the draft was made) | Records it as sent, with Gmail's own message ID and send time. It moves to Sent and counts as contacted. |
| The draft is gone and no matching Sent email was found | Records nothing. It stays listed as "Gone from Gmail; not found in Sent" (see decision 3). |

The status line then says, for example: "7 checked: 7 sent from Gmail (recorded), 0 still drafts, 0 gone from Gmail. Nothing
was sent."

## How it is built (the existing parts are reused)

- **Worker:** a new read-only action `check_drafts` in `python-worker/gmail_reply_reader.py`. For each draft (at most 25
  per press) it calls `drafts().get`; if that returns 404, it runs the same Sent check as the send worker
  (`sent_in_gmail`: the draft's own message, then `in:sent to:<recipient> after:<draft time>` with the same subject).
  This needs only the read-only Gmail permission.
- **Use case:** `src/application/check-drafts/check-drafts.js`. It records results through the existing
  `recordConfirmedSend({queueId, sendingAccount, messageId, threadId, sentAt})` and
  `recordDraftDeletion({operationId, draftId, outcome: 'already_gone'})` (the second only when you press Remove from list).
- **Queue:** the send queue items of those drafts are marked done, with the message "Sent from Gmail by you" or "Removed
  from the list: gone from Gmail", the same way as the queue fix of 21 December 2026 (it does not count towards the daily limit).
- **HTTP:** `POST /api/send-queue/check-drafts {reviewId}` (no reviewId: Check all) and
  `POST /api/send-queue/remove-gone-draft {id}` in send-queue-http.js; the buttons go in send-queue-page.js.
- **Toggle:** none; it uses the existing "Gmail connection" feature and the read-only Gmail permission, and says how to switch it on if it is off.

## Rules kept

- Read-only Gmail. It never sends, makes, changes or deletes a draft.
- One check per press, no automatic retries, and no checks in the background or when the page opens.
- No paid AI calls. No new tables or schema changes: both records already exist.
- If Gmail refuses (rate limit, permission), it stops, shows Gmail's reason and records nothing for the unchecked drafts.

## Decisions (Vijay, 21 December 2026: "go with your recommendations")

1. A **Check Gmail** button for each application, and one **Check all** button above the list.
2. A draft you deleted in Gmail leaves the list.
3. A draft that is gone from Gmail but cannot be matched in Sent (for example you edited the subject or recipient
   before sending) is never recorded as deleted on its own, so that a real send is never recorded as a deletion.

Gmail deletes a discarded draft for good, so JobApp cannot tell "deleted" from "edited, then sent". Both decisions are
kept this way: a gone, unmatched draft stays listed as "Gone from Gmail; not found in Sent" with a **Remove from list**
button. Pressing it records the draft as already gone (`recordDraftDeletion`, outcome `already_gone`) and it leaves the
list. Nothing in Gmail changes.
