# Apply-online leads: design note (20 Dec 2026, answers confirmed by Vijay)

## The idea

Some organisations answer an outreach email with "we don't keep speculative CVs; apply on our careers site" or "join our talent community". Today such a reply is only visible inside that application's Reply assistant, so it is easy to miss. This feature gathers those replies into one list, with their links, so that you can apply online, join the talent community, check back for new roles, and keep the contact warm.

Example (Percona, 18 Dec): a careers page (`percona.com/careers`) and a talent community form (`jobs.ashbyhq.com/percona/form/talent-community`).

## What already exists

- The Gmail reply reader (`python-worker/gmail_reply_reader.py`) finds replies in the threads of emails JobApp sent. It is read-only and per application, at most 5 threads and 10 replies a request.
- `src/domain/replies/recruiter-response-topics.js` already recognises the topic **Asked you to apply online** (cues such as "apply directly", "careers site", "application portal", Workday).
- Sent emails are recorded with their Gmail message IDs (`outreach_sent_emails`).

## Proposal

**A new page, Apply-online leads** (`/apply-online-leads`, behind a new toggle `apply-online-leads`, off by default).

1. **Scan for leads** (a button; no automatic run). JobApp looks through replies to the emails it sent in the last 14 days (changeable on the page, up to 90), in batches of 5 threads (the reader's limit), and keeps the replies whose own words (quotes and signatures left out) match **Asked you to apply online** or a new cue for **talent community / job alerts / "we don't keep speculative CVs"**. Read-only Gmail, one pass per click, no retries, no AI and no cost.
2. **One card per organisation**, newest first:
   - organisation, sender name and address, date, and two or three lines of their own words;
   - the links found in the reply, each labelled: **Careers page**, **Talent community or job alerts**, **A specific role** (a link to one vacancy), **Other link**. Links are https only, opened in a new tab and never fetched by JobApp;
   - the application it came from, linked.
3. **What you can do on a card** (each a click; nothing is sent):
   - **Add a role from their site:** opens "Add an advert from any job site" with the organisation filled in, so that a role you find goes through the normal advert flow;
   - **Joined talent community** (tick, with the date);
   - **Check again on** a date (default 14 days later). The card shows **Check their careers page** from that date, so that the lead is not forgotten;
   - **Thank them** (optional): opens the Reply assistant for that reply to make a short Gmail **draft** thanking them and saying you have joined the community or applied. Draft only; you send it from Gmail;
   - **Done** or **Not for me**: hides the card (it can be shown again).
4. **Storage:** a new file `apply-online-leads-v1.db` (one table: lead id = Gmail message id, organisation, links, your ticks and dates), registered under `additiveStores` in `tools/deploy/storage-contract.json`. No existing table changes.

## Architecture

- `src/domain/leads/`: pure rules: is this reply a lead, extract and label its links, next-check date.
- `src/application/apply-online-leads/`: scan use case (uses the existing reply reader port and the outreach history), list and update use cases.
- `src/infrastructure/apply-online-leads/sqlite-apply-online-leads-store.js`.
- `src/interfaces/http/apply-online-leads-http.js` and `apply-online-leads-client.js`.
- The Python reader is reused unchanged.

## Rules kept

Gmail read-only, apart from the optional draft. Never sends. No automatic retries. No AI call. Toggle off by default. Synthetic fixtures only in tests (the Percona text is not committed).

## Answers (Vijay, 20 Dec 2026)

1. Scan only replies to emails JobApp sent.
2. Look-back: 14 days by default, changeable on the page up to 90.
3. Check again: 14 days by default.
4. Thank them: include it, as a Gmail draft only.

## Questions asked

1. **Which emails to scan?**
   - (a) Only replies to emails JobApp sent (recommended: precise, and each lead links to its application); or
   - (b) also any inbox email in the last 30 days with this wording, for replies to emails you sent outside JobApp (wider, with more false matches).
2. **Look-back:** 30 days by default, changeable on the page up to 90. Is that right?
3. **Check again:** 14 days by default. Is that right?
4. **Thank them** as a Gmail draft: include it, or leave it out for now?
