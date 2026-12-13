# Background drafting queue

**Status:** built (13 December 2026), as agreed: Automate finishes once its drafts are queued, and **Approve sending** on the Sending page opens the application's Approve list.

## Problem

Gmail drafts are made in the browser, one row at a time, while that application's page waits. This applies to **Draft selected** in the Outreach queue and to Automate's **Create Gmail drafts** step. At about 10 seconds a draft, 15 recipients take about 2½ minutes, and a large application takes longer. Vijay chose to keep the drafts (Option B in [automate-send-queue-design.md](automate-send-queue-design.md)) so he can check them in Gmail. Today that means waiting before moving to the next application.

The background send queue already removed the wait for **sending**. This note does the same for **drafting**.

## What changes for you

Only when **Background send queue** is on:

1. **Queue drafts** sits beside **Approve and queue for sending** in an application's Outreach queue. It opens the same list, with the same ticks, and you confirm once.
2. JobApp creates the Gmail drafts in the background, one at a time, while you move on. Drafts from other applications join the end of the queue. Drafts and sends share one queue and go in the order you approved them.
3. The **Sending** page becomes **Sending and drafting**. Under *Needs you or still to send*, each application shows its drafting progress. When all of an application's drafts are made, it shows **Drafts ready to check**, with a link to the application's Approve list.
4. You check the drafts in Gmail when it suits you, then approve sending as today: from the application's Approve list, or from **Approve sending** on the Sending page for that application.
5. **Automate (Option B):** a run started with the queue on queues its drafts instead of making them in the page. It finishes once they are queued ("N drafts queued; check them in Gmail, then approve sending"), and you can start the next application at once. The Approve step from `9cfdaa7` moves to after the drafts are ready, and it is your own click.

When the toggle is off, nothing changes.

## Safety

- **Drafts only.** A drafting item never sends. It calls the same server function as **Draft selected** (`confirmedDrafts.draftOne`), after the same letter gate (`assertQueueItemPolished`). It keeps that function's duplicate-draft ledger, mailbox check, CV check and signature.
- **No retries.** A failed draft pauses the queue with the reason. A draft with an unknown result (for example after a restart mid-draft) is marked **Check Gmail Drafts** and is never made again automatically. The existing **Retry draft** on the row stays your choice.
- **Content binding:** as for sending. A row edited after you queued its draft is held for re-approval.
- **Sending is separate.** A row is approved for sending only by your own click, after its draft exists. The send step then checks the draft as today.
- **Daily limit:** drafts don't count towards the sending limit of 100.

## Build

- **Domain** (`send-queue-rules.js`): items get a `kind`, either `send` or `draft`. Rules cover the draft outcomes (created, failed, unknown) and an application's drafting state (queued, drafting, ready, needs you).
- **Application** (`send-queue.js`):
  - `queueDrafts({reviewId, queueIds, confirmed})` adds draft items;
  - the worker handles both kinds in one loop, one at a time;
  - draft items call a `drafts` port (`draftOne`);
  - restart recovery covers drafts too.
- **Store** (`send-queue-v1.db`): **no schema change.** `send-queue-v1.db` is a production store, so its tables stay as they are. The item kind is kept in the existing `details` JSON column, and an item without it is a `send`, so every existing row keeps working. The contract version stays 1.
- **Interfaces:**
  - `send-queue-note.js`: the **Queue drafts** button and panel, reusing the Approve list code;
  - `send-queue-page.js`: drafting progress, **Drafts ready to check**, and **Approve sending** per application, which opens the application's Approve list rather than sending from the page;
  - `outreach-queue-http.js`: passes `confirmedDrafts` to the queue (one line).
- **Automate** (`automation-send-queue.js`): with the queue on, the `draft` step queues the drafts and the run finishes. The `approve` step is removed from new runs, because approval now follows the drafts being ready.

## Tests

- **Node:**
  - draft items use only `draftOne` and never the send path;
  - a failed or unknown draft pauses the queue with no retry;
  - an edited row is held;
  - drafts and sends interleave in approval order;
  - restart marks a draft in progress as **Check Gmail Drafts**;
  - existing queue rows (no kind recorded) are still treated as sends, and the tables are unchanged.
- **Playwright:**
  - queue drafts for two applications, see **Drafts ready to check**, then approve sending for one;
  - an Automate run with the queue on finishes after queueing its drafts, with nothing sent.

## Risks

- **Medium build size and low data risk.** There is no schema change; the kind goes in the existing `details` JSON. Sending rules are unchanged.
- **Gmail usage:** about the same number of Gmail calls as drafting in the page, spread over time.

## For Vijay to confirm

1. ~~Should Automate finish once the drafts are queued?~~ Yes, finish early (Vijay, 13 December 2026). You approve sending later, from the Sending page or the application.
2. ~~Where does **Approve sending** open?~~ It opens the application's Approve list, so you check and approve in one place (Vijay, 13 December 2026).

## As built

- **Domain:** `send-queue-rules.js` adds draft items: the `drafting` and `drafted` states, `draftMismatch`, `draftOutcomeOf` and `labelFor`. At the daily sending limit, waiting drafts still go while sends wait.
- **Application:** `send-queue.js` adds `draftPreview`, `queueDrafts` and the `draftOne` worker path; `status().ready` lists the applications whose drafts are made. Items record their kind in the existing `details` JSON, so there is no schema change.
- **Store:** the tidy-up also clears made drafts after 30 days, and drafting items count as active.
- **Interfaces:**
  - **Queue drafts** sits beside **Approve and queue for sending**;
  - the Sending page is titled **Sending and drafting** and shows **Drafts ready to check**;
  - **Approve sending** links to `/applications/<id>?approve=sending`, which opens the Approve list.
- **Automate:** a run started with the queue on records `draftQueue: true`. Its drafts step calls `queueDraftsStep`, which queues the drafts (asking first above 10 rows, as before), and the run finishes. Runs started earlier keep the Approve step.
