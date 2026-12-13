# Automate ends at the Approve list (background send queue)

**Status:** draft for Vijay to confirm (13 December 2026). Nothing is built.

## Problem

Today an Automate run ends with **Create Gmail drafts** and then waits. You open the drafts or the Outreach queue and send them yourself, and the run only finishes once they are sent. With the background send queue live (`5f3e3a0`), the quicker path is to approve the application's emails for the queue and move straight on, but Automate does not offer it. You have to find **Approve and queue for sending** yourself.

## What changes for you

Only when **Background send queue** is on:

1. Automate runs as today up to **Queue job poster and organisation contacts**.
2. The last step becomes **Approve for sending (you decide)**. Automate opens the same Approve list you already use, with this application's queued recipients ticked, and stops there. The panel says: "Check the recipients, then click Queue for sending. Nothing is sent until you do."
3. You untick anyone you don't want and click **Queue for sending**. The run is then complete ("N emails queued for sending; see the Sending page"), and you can start the next application at once.
4. If you'd rather not queue them, **Close** ends the run and leaves the Outreach queue rows as they are, exactly as today.

When the toggle is off, Automate is unchanged: it creates drafts and waits.

## Rules kept

- **Automation stops before Send.** The click on **Queue for sending** is your send decision, as it is when you approve by hand. Automate never clicks it and never calls the approve API.
- Everything the queue already checks still applies: the letter gate, eligibility, repeat-send protection, the mailbox check, holding emails edited after approval, no retries, and the daily limit.
- No new paid calls and no retries.

## Gmail drafts: keep or skip? (for Vijay)

The queue can send either a new email or an existing Gmail draft. So:

- **Option A (recommended): skip the drafts step while the queue is on.** It's quicker (no Gmail call per recipient), and the Approve list and Sending page are where you check. The emails sent are the same.
- **Option B: keep the drafts step** and then open the Approve list. The queue sends the drafts. Choose this if you like checking each draft in Gmail first.

## Build (small)

- **Domain:** `automation-run.js` gets an `approve` step id. A pure helper, `stepsFor({sendQueueOn})`, returns the step list: Option A drops `draft` and adds `approve`; Option B adds `approve` after `draft`. The existing `review` meaning stays for the toggle-off path. Tests cover both lists and the run's completion rule.
- **Interfaces:**
  - **New module** `automation-send-queue.js`: it opens the Approve panel for the run's application, using the existing `attachApproveButton` and panel in `send-queue-note.js`, exported so it can be opened directly. It listens for "queued" (the panel already announces it on the `jobapp-send-queue` channel) and completes the step.
  - `application-automation.js` (693 lines, near the freeze) gets only a two-line hook that calls this module for the `approve` step. It gets no new logic.
- **Server:** no new endpoint. Automate reads the toggle state from `GET /api/send-queue` (`enabled`).
- No new data or schema. The run state stays in the browser, as today.

## Tests

- **Node:** step lists for toggle on and off (Options A and B); completing the run on "queued"; Close leaves the rows.
- **Playwright** (in `application-automation.spec.js`, stubbed as today):
  - with the queue on, the run ends with the Approve panel open and nothing approved or sent;
  - clicking **Queue for sending** completes the run;
  - with the queue off, the run is unchanged.

## Risks

- **Low.** Nothing is sent without your click, and toggle off means no change.
- **Main risk:** if the run's queue rows changed during the run, the Approve list shows the current rows, which is the same as approving by hand.

## For Vijay to confirm

1. Option A (skip drafts while the queue is on) or Option B (keep drafts)?
2. Should all queued recipients be ticked, or only those the targeting rules ticked on the contacts step?
