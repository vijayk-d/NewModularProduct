# Shorter application page, part 2 (5c): design note

**Status:** confirmed by Vijay on 15 December 2026 (proposals and questions 1 to 3 accepted as written). Built on feat/ui-layout-phase5c, behind the same toggle, off by default.
**Read with:** [application page layout design](application-page-layout-design.md) (5b result), [design rules](design-rules.md).

## 5c result (15 December 2026)

- Built as proposed, in `application-compact.js` (new `FOLDS` entries and the widened Polishing rule), `application-summary-view.js` (summary text) and `outreach-queue-browser.js` (10 rows per page).
- **Change from the note:** Organisation contacts folds through the same summary bar as the other sections, so `organisation-contacts-collapse.js` is unchanged.
- **Sticky open:** a long-list section that is unfinished when the page loads (for example, no contact linked yet) stays open until the page reloads, so it never folds while you work in it. Sent history is judged once its list has loaded.
- **The queue's usual size was 50 rows, not 25** as the note first said; the toggle-off default stays 50.
- **Tests:** unit tests for the new summaries; `application-compact.spec.js` now has 6 tests. With the toggle on, Automate's and the Outreach queue's specs pass (38 tests). `test:changed` passed (172 tests).
- **Not measured on a real application:** the development app was stopped. Try it on the Costa Coffee application; the expected result is about 8,000 px, down from 29,000.

## 1. Why

With **Shorter application page** on (5b), a real application is still about **29,000 px** long. 5b folds the short sections at the top, but the long sections sit further down and 5b does not touch them. Measured on 15 December 2026 on a real application in development (desktop; 38 linked contacts, 23 organisation contacts, 44 queued emails):

| Section | Height now | 5b folds it? |
| --- | ---: | --- |
| Polishing | 6,700 px | No: it folds only while a proposal is on the page; here the letter was already polished and the proposal accepted |
| Linked/imported contacts | 6,050 px | No |
| Outreach queue | 4,050 px (table 3,300) | No |
| Organisation contacts | 3,430 px | No (its panel opens itself whenever it has contacts) |
| Current letter | 2,200 px | No, and it should stay open: it is the work |
| Sent history | 1,860 px | No |
| Selected achievement evidence | 1,020 px | No |
| Imported LinkedIn advert | 670 px | No |
| Vacancy, Email domain, CV | about 150 px each | Yes |

## 2. Proposal

Everything stays behind the same toggle (`application-page-compact`), off by default. The 5b rules still hold:
- folding only hides, and every control stays in the page;
- the rail, a `#section` link and the Next step open a folded section before going there;
- your Show/Hide choice holds until the page reloads;
- while the Automate panel is on the page, everything shows.

| Section | When it folds | One-line summary (example) | Stays visible |
| --- | --- | --- | --- |
| Polishing (5b rule widened) | Once the letter has been polished at least once, that is, a proposal **or** a previous polishing attempt is on the page, and the form shows no warning | Same settings line as 5b | **Polish cover letter** button |
| Linked/imported contacts | Once at least one contact is linked | "38 linked contacts · 12 imported, not linked" | Nothing else |
| Organisation contacts | Always folded on load when it has contacts (the panel's own open-when-it-has-contacts rule is skipped in compact mode) | Its existing heading, for example "Organisation contacts (23)" | Nothing else |
| Outreach queue | Never folds: it is where outreach happens | Not applicable | Everything. In compact mode the table starts at **10 rows per page** instead of 50 (10 is added to Rows per page). A page size you pick yourself still wins, as today. |
| Sent history | Once it has at least one sent email | "10 sent emails · latest 14 Dec" | Nothing else |
| Selected achievement evidence | Once a cover letter draft exists | "12 achievements selected" | Nothing else |
| Imported LinkedIn advert | Always, once imported | "Imported advert: Lead Agile Delivery Manager" | Nothing else |
| Current letter, Outcome, Reply assistant, Application questions, Research | Never | Not applicable | Everything |

**Expected result on the measured application:** about **29,000 px down to about 8,000 px**. Polishing goes from 6,700 to about 250 px, the contacts sections from 9,500 to about 150 px, the queue table from 3,300 to about 800 px, and Sent history, Achievements and the advert from 3,550 to about 200 px.

**Next step bar:** when the next step points at a folded section (for example "Link contacts"), **Go** opens it, as it does today.

## 3. Files

- `application-compact.js`: new entries in `FOLDS` (contacts, organisation, history, achievements, import) and the widened Polishing rule; it is 137 lines now and about 200 after. The queue page-size default comes in through one small exported hook.
- `application-summary-view.js`: summary text for the new sections, as pure functions with unit tests.
- `organisation-contacts-collapse.js`: skips its auto-open when the compact toggle is on (one guarded line).
- `outreach-queue-browser.js`: offers 10 in Rows per page and takes the compact default when there is no saved choice.
- `review-workspace.css`: none expected; the 5b hide rule covers the new folds.
- No server, store, schema or frozen-file changes. `rendering.js` and `review-page.js` are untouched.

## 4. Tests

- Unit: the new summary functions, the widened Polishing rule, and the queue default (10 in compact mode, a saved choice wins).
- `application-compact.spec.js` adds:
  - the contacts, organisation and history sections fold with the right summary, and Show details opens them;
  - a rail link opens a folded contacts section;
  - with the Automate panel present, everything shows;
  - the queue starts at 10 rows in compact mode and at 50 with the toggle off.
- With the toggle off, every existing spec still passes. Automate's specs also pass with the toggle on, as in 5b.

## 5. Risks

- **A hidden control in a flow you use:** linking contacts is often the next job. Mitigation: the Next step and the rail open the section, and **Link and add selected to queue** is one click after Show details.
- **Queue at 10 rows:** you page more on big applications. Picking 25, 50, 100 or 200 is remembered, as today.
- **Cost or data:** none. Presentation only, with no API calls and no record writes.

## 6. Questions for Vijay

1. Is the Outreach queue right as **open, 10 rows per page**, or should it fold too once every email is sent or drafted?
2. Should Linked/imported contacts fold once a contact is linked, or only once its emails are queued?
3. Is **Current letter** right staying fully open?
