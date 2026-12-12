# Automate queue: several adverts, one after another

**Status:** on hold (12 December 2026). The background send queue and targeting rules in [outreach-targeting-and-send-queue-design.md](outreach-targeting-and-send-queue-design.md) come first, because they remove the wait at sending. Nothing is built.

## Problem

Automate takes one advert from the form to Gmail drafts, then waits for the next click. Running several adverts means coming back after each run to choose the next advert and press Automate again.

Running adverts in parallel was considered and rejected:
- several LinkedIn tabs at once raise the risk of LinkedIn restricting the account;
- stops from several runs would need you at the same time;
- several paid steps would be in flight at once;
- a separate queue server (Redis, RabbitMQ, Postgres) would add a service to install, ship and back up.

## What it does

1. **Add adverts.** You add imported adverts to the queue from the form's advert picker or from Job Scout. Only adverts already imported can be added. Each advert gets its own spend limit, by default the one beside Automate.
2. **Start.** **Start queue** on the form page runs the first advert with today's Automate, unchanged, in that tab.
3. **Next advert.** When a run finishes, that is when every email is a Gmail draft, the item is marked **Drafts ready**. After a short pause (default 2 minutes, for LinkedIn pacing), the tab returns to the form, loads the next advert and starts it.
4. **A stop that needs you holds the queue.** The queue never skips silently. You fix the stop and press **Continue automation** as today, or **Skip this advert** (marked Skipped, with the reason), or **Pause queue**.
5. **End.** When the queue is empty, it plays the finished cue and shows a summary:
   - adverts with drafts ready, each with a link to its application;
   - adverts skipped or stopped, with the reason;
   - the total spend.

Sending stays a separate step: you review and send drafts from the Outreach queue as today. The queue never sends, never retries a failed step, and never starts a paid step above an advert's limit.

## Limits (agreed defaults; you can change them on the page)

| Limit | Default | Why |
|---|---|---|
| Adverts in one queue | 10 | Keeps a session reviewable |
| Total spend for the queue | sum of the adverts' limits, at most $1 | One clear ceiling; reaching it stops before the paid step |
| Pause between adverts | 2 minutes | LinkedIn pacing |
| Advert already applied to, or already in the queue | refused when added | The repeat check still runs at its own step |

## CV choice: decision needed

Today Automate uses the CV and role codes you chose on the form. If none is chosen, it stops and asks. In a queue no one chooses on the form, so each advert would stop at the first step. Options:

- **A (recommended):** queued adverts use "let automation choose the CV" (highest ATS score) unless you set a CV on the queue item when adding it.
- **B:** every queued advert stops for you to choose the CV, which defeats much of the purpose.

## Design

The rules follow docs/design-rules.md.

- **Domain**, `src/domain/automate-queue/automate-queue-rules.js` (pure):
  - item states: waiting, running, drafts ready, stopped, skipped;
  - choosing the next item;
  - the spend ceiling;
  - refusing duplicates and adverts already applied to;
  - the end-of-queue summary.
- **Application**, `src/application/automate-queue/automate-queue.js`: add, remove, reorder, start, pause, skip, record result. Depends on a store port.
- **Infrastructure**, `src/infrastructure/automate-queue/sqlite-automate-queue-store.js`: a new database file `automate-queue-v1.db` with tables `queue_items` and `queue_events`, registered under `additiveStores` (contract version stays 1). No existing table changes.
  - The queue lives on the server, not in browser storage. It survives reloads and restarts, can be seen from any tab, and Job Scout can add to it.
- **Interfaces:**
  - `automate-queue-http.js`: JSON API under `/api/automate-queue`. Writes are accepted only from the app's own page on this computer.
  - `automate-queue-client.js`: the queue box on the form page.
  - An "Add to Automate queue" action on Job Scout rows that are imported.
  - `application-automation.js` gets only a small hook: when a run finishes or stops, tell the queue. It is near the 700-line freeze, so the queue runner lives in its own client file.
- **Toggle:** new feature toggle **Automate queue**, off by default.

Only one tab runs the queue: the tab that pressed Start. Other tabs show the small "Automation running for …" note, as built today.

## Tests

- Node tests for the rules and the use case, with a fake store: order, the spend ceiling, duplicates, skip, pause, and resume after a restart.
- A store test on a temporary SQLite file.
- Playwright: a queue of two synthetic adverts.
  - The first finishes, the second starts after a shortened pause, and the summary lists both.
  - A stop on the second holds the queue, and Skip moves on.
  - No provider, LinkedIn or Gmail calls (stubbed as in the existing Automate specs).

## Phases

1. Store, rules and API, plus the queue box on the form page with add, remove, start and pause, and the hand-over between adverts. The core.
2. "Add to Automate queue" from Job Scout, and the end summary with links.

## Risks

- **Data:** a new database file only, and no change to existing stores.
- **Cost:** never more than the queue's ceiling.
- **LinkedIn:** tabs are opened one advert at a time with a pause between, the same as running Automate by hand, just without the gap.

## For Vijay to confirm

1. Build the Automate queue as above, starting with phase 1.
2. CV choice: option A (automation chooses by ATS score unless you set a CV on the item) or B.
3. The default limits: 10 adverts, at most $1 per queue, 2 minutes between adverts.
