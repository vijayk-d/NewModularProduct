# Outreach targeting and background send queue

**Status:** agreed by Vijay on 12 December 2026. Phase 1 (targeting) is built behind the *Targeted contact ticks* toggle. Phase 2 (send queue) is built behind the *Background send queue* toggle; see "As built" at the end of phase 2. The Automate queue ([automate-queue-design.md](automate-queue-design.md)) is on hold behind this.

## Problem

1. **Too many people per organisation.** A contact is ticked for you when their title contains director, head, chief, VP, partner, talent, recruiter or hiring (`contact-workflow-policy.js:11`). There is no limit, and the person's area is never checked, so a Head of Sales is ticked for a Delivery Manager advert. A large organisation produces 50–80 emails for one advert. That hurts in four ways:
   - it reads as mass mailing to colleagues who compare notes;
   - bounces from guessed addresses risk Gmail deliverability;
   - cold emails under UK data rules must be relevant and proportionate;
   - it costs you time.
2. **Sending makes you wait.**
   - Each row is saved and prepared one at a time in the open page (`outreach-bulk.js`).
   - A batch holds at most 25 emails, so 50–80 emails takes 3–4 rounds of preparing, confirming and sending.
   - Only one send run is allowed at a time (`send-run.js`), so the next application's batch is refused.
   - Confirmations last 5 minutes and are held in memory.
   - The result: you cannot move on to the next application until sending ends.

## Phase 1: targeting rules (quality over quantity)

### Who is ticked for you, per application

Order of the list:
1. **The job poster**, always first.
2. **Up to 5 recruiters or talent people:** titles with recruiter, recruitment, talent, resourcing, hiring, or people or HR lead, manager or business partner.
3. **Up to 10 decision-makers in the role's area:** delivery, programme, PMO, change, transformation, digital or technology leadership. A leader is a title with director, head, chief, VP, partner, lead or manager, plus one of those areas. Examples: Head of Delivery, Programme Director, Head of PMO, Transformation Director, CTO, CIO, Chief Digital Officer, Director of Technology.

Contacts in other areas are listed but not ticked: finance, legal, sales, marketing, commercial, procurement, operations and the like. You can tick any of them yourself.

The limits are counted on ticks made for you. Your own ticks are never limited or undone. The page says, for example: "Ticked for you: job poster, 3 of 5 recruiters, 10 of 14 decision-makers in delivery and technology. 21 others listed but not ticked."

### Ranking when more match than the limit

Within each group, the order is:
1. Titles matching the advert's own area. For example, Head of Delivery or Delivery Director for a Delivery Manager advert.
2. Other leaders in your areas.
3. More senior general titles: CEO, COO, managing director.
4. Within a level, an address found for that person before one guessed from the company's email pattern. Each row shows its source: *found* or *pattern*.

### Recent contact: inform, never block

- **Each row shows its history,** for example "Emailed 12 Nov for Programme Manager, no reply", or "replied 14 Nov (positive)". It is read from the sent-email record and the reply categories.
- **Not auto-ticked within 14 days:** someone emailed in the last 14 days, for any advert, is not ticked for you. One click ticks them; a new role is a valid reason.
- **No limit per organisation, and nothing is blocked.** The existing repeat-application warning and "Send again" protection stay as they are.

### Settings

In a **Ticking rules** box under the contact summary on the application page; they apply to every application. Defaults:

| Setting | Default |
|---|---|
| Recruiters and talent ticked per application | 5 |
| Decision-makers ticked per application | 10 |
| Others ticked per application (added 16 December 2026): the most senior of everyone who is neither; interns, students and former staff are never ticked for you | 0 (off) |
| Your areas | delivery, programme, PMO, change, transformation, digital, technology |
| Recent-contact window (not auto-ticked) | 14 days |

### Build

- **Domain:** `src/domain/outreach-targeting/targeting-rules.js` is pure. It covers role grouping, area match, ranking, limits and the recent-contact flag, with time passed in.
- **Interfaces:**
  - `contact-workflow-policy.js` and `outreach-simple-contacts.js` call the rules instead of the single title pattern;
  - the rows show the source and the history;
  - Automate's queue step keeps using the page's ticks, so it follows the same limits.
- **Data:** read-only use of `outreach_sent_emails`. Each row's history shows the application's recorded outcome, because replies are recorded per application, not per person. The settings go in the existing owner preferences, with no new table.
- **Toggle:** *Targeted contact ticks*, off by default. When off, today's behaviour applies unchanged.

## Phase 2: background send queue and Sending page

### What changes for you

1. On an application, when its letters and Outreach queue rows are ready, you click **Approve and queue for sending**. It lists the recipients once and you confirm. That click is your explicit send decision, as today.
2. JobApp sends the approved emails in the background, one at a time and in order, with a short gap between them. You go straight to the next application, and its approved emails join the end of the queue.
3. **Sending page** (`/sending`), open in any tab:
   - each application's emails, with state, time and reason: waiting, sending, sent, held for re-approval, failed;
   - today's count against the daily limit;
   - **Pause**, **Resume** and **Stop**, and **Remove** for an email not yet sent.
4. Every JobApp page shows a small "Sending 12 of 40" note linking to the Sending page.

### Safety

- **Approval is tied to content.** It records each email's content fingerprint, as the confirmation tickets do today. If you edit a letter or email after approving, that email is **held for re-approval** and never sent with changed content.
- **No automatic retries.** A failed or uncertain email pauses the whole queue with the reason, and you choose Resume, or Remove for that email. Nothing is retried on its own.
- **Restarts.** The queue is saved in SQLite. An email that was mid-send when JobApp stopped is marked "check Gmail Sent" and never re-sent automatically. The rest wait for **Resume**.
- **Daily limit.** The default is 100 emails a day, adjustable. When it is reached, the queue pauses until the next day.
- **Same protections as today:** the letter gate, repeat-send protection, the same sending mailbox check and the Sent-in-Gmail check. Automate still stops before Send.
- **Toggle:** *Background send queue*, off by default. When off, today's batch sending applies.

### Build

- **Domain:** `src/domain/send-queue/send-queue-rules.js` covers item states and their changes, the next email, the daily limit, and holding on a fingerprint change.
- **Application:** `src/application/send-queue/send-queue.js` covers approve, enqueue, the worker loop (one email at a time, one attempt each), pause, resume, stop and remove. It reuses the existing prepare and commit path on the server, so the page no longer prepares rows.
- **Infrastructure:** `src/infrastructure/send-queue/sqlite-send-queue-store.js` uses a new file `send-queue-v1.db` with tables `send_queue_items` and `send_queue_events`, registered under `additiveStores` (contract version stays 1). The existing outreach tables are unchanged, and sent emails are still recorded where they are today.
- **Interfaces:**
  - `send-queue-http.js` provides `/sending` and `/api/send-queue`;
  - `send-queue-client.js` provides the page and the small note;
  - an **Approve and queue for sending** button sits beside the Outreach queue's Send.
- `create-local-server.js` gets wiring only.
- **The existing in-memory send run stays as is.** While the queue is on, its 25-email limit and its "one run at a time" refusal do not apply to queued emails, which go one at a time anyway.

### As built (12 December 2026)

- The queue is created next to the existing send service in `outreach-queue-http.js`, so it uses exactly the same prepare and commit; `create-local-server.js` and `run-local-server.js` only pass the store, the toggle and the daily limit.
- The page script is `send-queue-page.js`; `send-queue-note.js` adds the small note and the **Approve and queue for sending** button. The note shows on application and Outreach queue pages ("Sending: 12 sent today, 28 waiting", "Sending paused: 3 waiting" or "Sending needs you: 1 email").
- Approval binds the queue row's edit version (the same fingerprint the Send button uses), the recipient, the sending mailbox and the mode (new email or Gmail draft). Any difference at send time holds the email; **Approve again** on the Sending page sends it as it is now.
- One email at a time with a 3-second gap. A failed or uncertain email pauses the queue, and nothing is retried. **Stop** pauses and takes the waiting emails off; the Outreach queue rows stay.
- After a restart the queue is paused until you press **Resume**; an email that was mid-send is marked "Check Gmail Sent".
- The daily limit is 100 (UK days). To change it, set `SEND_QUEUE_DAILY_LIMIT` (1 to 500) in `.env`. There is no page control for it yet.
- **Sending page layout (13 December 2026):** **Sending** is in the Outreach menu when the toggle is on. The page has three parts: *Needs you or still to send* (always open, what needs you first), *Sent today* (one folded line per application) and *Earlier* (one folded line per day; a day's emails load when opened, 50 at a time). Sent emails leave the page after 30 days; they stay in the outreach history and Gmail Sent, and emails that need you are never tidied away. The page refreshes every 2 seconds while emails are going out, every 30 seconds otherwise, never while hidden, and at once when you approve emails in another tab.

## Tests

- **Phase 1:**
  - rules tests: grouping, area match, ranking, limits, the 14-day flag;
  - a Playwright spec where a synthetic organisation with 40 contacts ticks the poster, 5 recruiters and 10 decision-makers, ranked, with Sales and Finance unticked and history shown.
- **Phase 2:**
  - rules and use-case tests with a fake sender: order, pause on failure, hold on edit, daily limit, restart recovery, no re-send of an uncertain email;
  - store tests on a temporary file;
  - a Playwright spec: approve two applications, see both on the Sending page, edit one email and see it held, then pause and resume.
- Fakes only: no Gmail calls.

## Risks

- **Data:** new files and preferences only; no existing schema changes.
- **Cost:** none, because no AI calls are added.
- **Sending:**
  - every email still needs your approval for its application;
  - a mailbox problem pauses the queue rather than skipping emails;
  - the daily limit protects the Gmail account.

## For Vijay to confirm

1. The targeting rules above: poster first, 5 recruiters or talent, 10 decision-makers in your areas ranked by closeness to the advert, others listed but not ticked, a 14-day "inform, don't auto-tick" window, and no block.
2. The background send queue with the Sending page, with a default daily limit of 100.
3. Build order: phase 1, then phase 2, each on its own branch.
