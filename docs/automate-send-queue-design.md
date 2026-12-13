# Automate ends at the Approve list (background send queue)

**Status:** built (13 December 2026), as agreed: Option B (keep the Gmail drafts), with every queued recipient ticked. It applies to runs started while *Background send queue* is on.

## Problem

Today an Automate run ends with **Create Gmail drafts** and then waits. You open the drafts or the Outreach queue and send them yourself, and the run only finishes once they are sent. With the background send queue live (`5f3e3a0`), the quicker path is to approve the application's emails for the queue and move straight on, but Automate does not offer it. You have to find **Approve and queue for sending** yourself.

## What changes for you

Only when **Background send queue** is on:

1. Automate runs as today up to **Queue job poster and organisation contacts**.
2. **Create Gmail drafts** runs as today.
3. A new last step, **Approve for sending (you decide)**, follows. Automate opens the same Approve list you already use, with this application's queued recipients ticked, and stops there. The panel says: "Check the recipients, then click Queue for sending. Nothing is sent until you do."
4. You untick anyone you don't want and click **Queue for sending**. The run is then complete ("N emails queued for sending; see the Sending page"), and you can start the next application at once.
5. If you'd rather not queue them, **Close** ends the run and leaves the Outreach queue rows as they are, exactly as today.

When the toggle is off, Automate is unchanged: it creates drafts and waits.

## Rules kept

- **Automation stops before Send.** The click on **Queue for sending** is your send decision, as it is when you approve by hand. Automate never clicks it and never calls the approve API.
- Everything the queue already checks still applies: the letter gate, eligibility, repeat-send protection, the mailbox check, holding emails edited after approval, no retries, and the daily limit.
- No new paid calls and no retries.

## Gmail drafts: kept (Option B, chosen by Vijay)

The queue can send either a new email or an existing Gmail draft. So:

- Option A (not chosen): skip the drafts step while the queue is on. It's quicker (no Gmail call per recipient), and the Approve list and Sending page are where you check. The emails sent are the same.
- **Option B (chosen): keep the drafts step**, then open the Approve list. You can check each draft in Gmail first; the queue sends those drafts (send mode "draft"). A draft edited in Gmail after approval is still checked when it is sent, as for any queued draft.

## Build (small)

- **Domain:** `automation-run.js` gets an `approve` step id. A pure helper, `stepsFor({sendQueueOn})`, returns the step list: with the queue on, `approve` comes after `draft`. The existing `review` meaning stays for the toggle-off path. Tests cover both lists and the run's completion rule.
- **Interfaces:**
  - **New module** `automation-send-queue.js`: it opens the Approve panel for the run's application, using the existing `attachApproveButton` and panel in `send-queue-note.js`, exported so it can be opened directly. It listens for "queued" (the panel already announces it on the `jobapp-send-queue` channel) and completes the step.
  - `application-automation.js` (693 lines, near the freeze) gets only a two-line hook that calls this module for the `approve` step. It gets no new logic.
- **Server:** no new endpoint. Automate reads the toggle state from `GET /api/send-queue` (`enabled`).
- No new data or schema. The run state stays in the browser, as today.

## Tests

- **Node:** step lists for toggle on and off; completing the run on "queued"; Close leaves the rows.
- **Playwright** (in `application-automation.spec.js`, stubbed as today):
  - with the queue on, the run ends with the Approve panel open and nothing approved or sent;
  - clicking **Queue for sending** completes the run;
  - with the queue off, the run is unchanged.

## Risks

- **Low.** Nothing is sent without your click, and toggle off means no change.
- **Main risk:** if the run's queue rows changed during the run, the Approve list shows the current rows, which is the same as approving by hand.

## For Vijay to confirm

1. ~~Option A or B?~~ Option B, keep the drafts (Vijay, 13 December 2026).
2. Ticks: every queued recipient of the run starts ticked (they are the contacts ticked on the contacts step). Agreed by Vijay with "Yes, build it".

## As built

- `automation-run.js`: the `approve` step and `stepsFor(run)`. A run started with the queue on records `sendQueue: true`; older runs and runs started with the queue off are unchanged.
- `automation-send-queue.js`: the step waits up to 15 seconds for the Outreach queue, opens the Approve list with `openApprovePanel` (in `send-queue-note.js`) and stops with "Your decision is needed". The panel raises `nmp-send-queue-approved` after your **Queue for sending** click, which completes the run: "Automation complete: N email(s) queued for sending".
- `application-automation.js` gets small hooks only and stays under 700 lines.
- Sending the drafts yourself while the run waits at Approve still ends the run, as at the drafts step.
