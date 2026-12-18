# Interview tracking (design note)

Status: draft for Vijay to confirm, 18 December 2026. Nothing is built yet.

## Purpose
Keep each application's interview rounds in the app: the stage, date and time, who you meet, preparation notes, notes afterwards, and the result. Next steps then says when to prepare, when to thank them and when to follow up. Everything is recorded by you and stays local. Nothing is sent, fetched or worked out by AI.

## How it works today
- **Outcome** (`src/domain/insights/application-outcome.js`, store `sqlite-application-insights-store.js`, section `application-outcome-controls.js`) keeps one dated entry per event: No reply, Recruiter replied, Interview, Rejected, Offer, Withdrawn. The current outcome is the latest one. A recruiter reply moves the outcome forward, never back (`replyMovesOutcome`).
- **Next steps** (`src/domain/workflow/next-steps.js`) shows "Prepare for the interview" in red for 14 days after you record an Interview outcome. It knows only that an interview happened, not when it takes place or how many rounds there are.
- **Reply assistant** (`src/application/recruiter-reply.js`) already drafts "Thank you after an interview" and "Follow up after an interview (no decision yet)" in the recruiter's Gmail thread, using the existing polishing setting.

So the app records that there was an interview, but not the rounds themselves, their dates or your notes.

## Proposal
1. **Interview rounds.** Each application gets a list of rounds. Each round has:
   - **Stage:** Screening call, First interview, Second interview, Technical or panel, Assessment centre, Final interview, or Other (with a short label).
   - **Date:** required. An optional start time (24-hour, UK local time). A future date is allowed.
   - **Format:** Phone, Video or In person, plus an optional location or meeting link (plain text; the app shows it but never opens or fetches it).
   - **With:** optional plain text, for example "Jane Smith, Head of PMO".
   - **Preparation notes:** optional plain text, up to 2,000 characters.
   - **Notes afterwards:** optional plain text, up to 2,000 characters: what they asked and how it went.
   - **Status:** Scheduled, Done or Cancelled.
   - **Result** (once Done): Awaiting decision, Moved to next round, or Not progressed.

   You can add, edit and remove rounds. Rounds are listed by date.
2. **Section on the application page.** A new **Interviews** section in the rail's Outreach group, after Outcome and the Reply assistant. It shows the next scheduled round at the top ("Second interview · Tue 6 Jan, 10:00 · Video"), then the rest. For quick preparation it links to sections that already exist on the page (the advert, selected achievements, application questions). It copies nothing.
3. **Outcome stays yours, with one forward move.** Saving the first round moves the Outcome forward to **Interview**, dated today. It follows the same forward-only rule replies already use: it never overwrites Interview, Offer, Rejected or Withdrawn. A round marked **Not progressed** does not record Rejected by itself. The section offers a **Record Rejected** button, so the decision stays yours.
4. **Next steps.** When an application has rounds, they drive its next step. Otherwise today's Outcome-based rule stays as it is.
   - **Red:** "Prepare for the Second interview on Tue 6 Jan", from 7 days before the round until the day itself.
   - **Amber:** "Thank them for the interview", for 2 days after a round is marked Done with no thank-you recorded. The link opens the Reply assistant with "Thank you after an interview" selected.
   - **Amber:** "Follow up after the interview", when a Done round has been Awaiting decision for 7 days or more. The link opens the Reply assistant with "Follow up after an interview" selected.
   - **Green:** "Waiting for the decision".

   A thank-you counts as sent when the Reply assistant puts one in Gmail for that application, or when you tick **Thank-you sent** on the round.
5. **Reply assistant.** The only change is that it can open with a purpose already chosen. Round notes are never sent to Perplexity automatically. If you want them in a reply, paste them into the reply's own note as you do today.
6. **Toggle.** A new toggle, `interview-tracking` ("Interview tracking"), with local risk and nothing it depends on. Like every new toggle, it is off by default, in development as well as production. When it is off, the section is hidden and Next steps behaves as today.

## Layers and files (as Job Scout)
- `src/domain/interviews/interview-round.js`: stages, formats, statuses and results; `validateRound(input, {now})` (real date, a time as HH:MM, plain-text limits, no HTML); sorting and the next scheduled round.
- `src/domain/interviews/interview-next-step.js`: the rules in point 4, pure, with `now` passed in. `src/domain/workflow/next-steps.js` calls it when rounds exist; that file stays small (63 lines today).
- `src/application/interviews/interview-tracking.js`: `createInterviewTracking({store, reviews, outcomes, now})` with `list`, `add`, `update`, `remove` and `markThanked`. It makes the forward Outcome move through the Outcome store's existing `record` and checks the application exists.
- `src/application/next-steps.js`: gains an optional `interviews` port; the existing behaviour stays when it is missing.
- `src/infrastructure/interviews/sqlite-interview-store.js`: the store (below).
- `src/interfaces/http/interviews-http.js`: `createInterviewsHandler`, with JSON routes under `/api/reviews/:id/interviews`. The usual origin and loopback checks apply, and it returns 503 if the store did not open.
- `src/interfaces/http/interviews-client.js`: the section's browser script, loaded like `application-outcome-controls.js`. One line in `workspace-review-v2.js` adds the section to the rail.
- Wiring: about 10 lines in `create-local-server.js` (wiring only). `run-local-server.js` opens the store only when the toggle is on. One entry in `src/config/feature-toggles.js`.
- Frozen files `rendering.js` and `review-page.js` are not changed.

## Data
- A new file `interviews-v1.db` in the state folder, with one table:
  `interview_rounds(id INTEGER PRIMARY KEY AUTOINCREMENT, review_id TEXT NOT NULL, stage TEXT NOT NULL, stage_label TEXT NOT NULL DEFAULT '', on_date TEXT NOT NULL, at_time TEXT NOT NULL DEFAULT '', format TEXT NOT NULL, location TEXT NOT NULL DEFAULT '', with_whom TEXT NOT NULL DEFAULT '', prep_notes TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, result TEXT NOT NULL DEFAULT '', thanked_at TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`, indexed on `review_id`.
- It is registered under `additiveStores` in `tools/deploy/storage-contract.json` (version stays 1). No existing table changes. Ship backs up every `.db` file in the state folder.
- Interviewer names and notes are personal data. They stay in this file and are never exported, sent or included in an AI call.

## External effects
None. There is no Gmail access, no paid call and no calendar access. Opening the Reply assistant is a link; any Gmail draft still needs its own click, as today.

## Tests
- `tests/domain/interviews/`: validation (dates, times, limits, plain text), ordering, next round, and the next-step rules at each boundary (7 days before, the day itself, 2 days after, 7 days awaiting).
- `tests/application/interviews/`: add, edit and remove with a fake store; the forward-only Outcome move (never over Offer, Rejected or Withdrawn); an unknown application is refused.
- `tests/interfaces/interviews-http.test.js`: routes, validation messages, origin checks, and 503 when the store is missing.
- Next steps: the existing tests are unchanged and still pass with no rounds; new cases cover rounds.
- `tests/ui/interviews.spec.js`: with the toggle on, add a round, edit it, mark it Done, see the Next steps pill change, then remove it. With it off, the section is absent. The page fits a 390-pixel phone. Added to the `hubs` map in `tests/ui/test-tiers.json` for Next steps.

## Risks
- **Data:** one new additive file. If it fails to open, only this feature turns off.
- **Behaviour:** Next steps changes only for applications that have rounds, and only with the toggle on.
- **Cost:** none.
- **To check while building:** whether the daily encrypted backup of private files covers the whole state folder, so that `interviews-v1.db` is included without a config change.

## Out of scope (possible later steps)
- AI-suggested interview questions from the advert and your evidence (a paid call, with an estimate first).
- A calendar file (.ics) to download for a round.
- Interview-stage figures in Insights. Insights keep using Outcome.

## Questions for Vijay
1. Should saving the first round move Outcome forward to Interview automatically, using the forward-only rule? (Proposed: yes. The alternative is to leave Outcome entirely manual.)
2. Should Not progressed only offer a **Record Rejected** button, not record it itself? (Proposed: offer only.)
3. Are the Next steps windows right: prepare from 7 days before, thank within 2 days, follow up after 7 days awaiting? (Proposed: yes.)
4. Is the stage list right, or do you use other stages (for example a presentation or a case study)? (Proposed: the list in point 1, plus Other with your own label.)
5. Should the toggle be off by default in development too, so you switch it on to try it? (Proposed: yes, off everywhere.)
