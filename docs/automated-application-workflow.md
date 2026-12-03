# Automated application workflow (proposal)

Status: proposal for review, not built. Written 2026-12-03.

Goal: one **Automate** button takes an imported advert from "Needs attention" through every step we do by hand for each
application, and **stops before sending**. Sending stays a manual click on **Send emails**.

## Ground rules

- **Never sends.** The run ends with Gmail drafts ready for review. Nothing is sent or scheduled automatically.
- **No automatic retries.** If a step fails, the run stops at that step, says why, and leaves everything done so far
  saved. You fix it or carry on by hand, then press **Continue automation** to resume from that step.
- **Paid steps need your approval up front.** Before the run starts, it shows one estimate for all paid steps
  (organisation research, letter polishing, scenario polishing, CV drafting). You approve that total once. Any step
  whose real estimate is higher than the approved amount stops the run instead of spending more.
- **Evidence-led.** Automation only selects and orders your own evidence (scenarios, achievements, CV lines). It never
  invents employers, metrics, sectors or clearance claims, and it never rewrites scenario wording in the library.
- **You can stop at any time.** A **Stop** button ends the run after the current step. Nothing done is undone.
- **Visible progress.** A step list on the page shows each step as waiting, running, done, skipped or stopped, with the
  reason.

## Before the run: choices you make once

These are remembered and used for every automated run until you change them.

| Setting | Default |
|---|---|
| Role codes to tick when the advert does not suggest any | Your last choice |
| CV for evidence and attachment | The best-ranked CV among the ticked role codes |
| Import/link explicit job poster(s) as unverified contacts | On |
| Polish the cover letter with AI | On (paid; uses your polishing model) |
| Polish selected scenarios | Off (paid) |
| Build a tailored CV | On, with Make PDF |
| Queue organisation contacts as well as the job poster | Off |
| Spending limit for one run | Set per run on the approval screen |

## The workflow

### Stage 1. Choose the advert (manual)

1. Open the dashboard and choose **Needs attention**.
2. Choose an imported advert (the first selection).
3. Press **Automate**. The run starts here.

### Stage 2. Prepare the application form (automatic, free)

4. Load the imported advert into the form: job title, organisation, location, job description, advert link and job
   poster.
5. **Repeat check:** if the advert looks like a role you saved before (same company, title or advert text, same
   location), the run **stops** and shows the earlier application. You choose **Continue anyway** or **Cancel**.
6. Tick the relevant **role codes**: those the ATS comparison ranks as a match for the advert, otherwise your saved
   default.
7. Choose the relevant **CV for evidence and attachment**: the best-ranked CV among the ticked role codes.
8. Tick **Import/link explicit job poster(s) as unverified contacts when generating**.
9. Show the **cost approval** for the whole run (all paid steps, with the spending limit). The run continues only after
   you approve. Cancelling here leaves nothing saved.
10. Press **Generate application**.

### Stage 3. Research (automatic, paid)

11. When the application page loads, run **Organisation research** (organisation values, recent news, relationship).
12. Find the **Email domain** for the organisation and save it.
13. Refresh the **organisation contacts** and link the imported job poster as an unverified contact.

### Stage 4. Evidence and cover letter (automatic, partly paid)

14. **Scenarios:** run **Find and rank evidence for this application**, then **Tick suggested only** (at least the top
    four closest scenarios).
15. If scenario polishing is on: **Polish wording (optional, paid)** for the ticked scenarios and use the polished
    wording for this application only. The library keeps your original wording.
16. **Polish cover letter** with the application's evidence, then **Use proposal as current draft**.
17. Run the **letter quality check**: bullet length, repeated phrases, certification wording and closing. Any warning
    is listed for your review at the end. Automation does not rewrite the letter to clear warnings.
18. Run **Keywords**: highlight the requirements the letter covers and list the essential requirements it misses.
    Missing essentials are listed for your review; they are not added automatically.
19. Save the letter and subject.

### Stage 5. Tailored CV (automatic, paid draft)

20. **Draft tailored CV** from the chosen CV, ranked against the advert.
21. **Check ATS match (free)**.
22. **Build tailored CV (DOCX)**, then **Make PDF**.
23. Set the tailored CV as the **CV attached to recruiter emails**.

### Stage 6. Outreach (automatic, free, no sending)

24. **Queue selected linked contacts**: the job poster, plus organisation contacts if that setting is on.
25. **Draft selected eligible recipients**: create Gmail drafts with the letter, subject, email background and tailored
    CV attached.
26. Show the **Approved Gmail draft preview** for each recipient.

### Stage 7. Pause for you (manual)

27. The run **stops** with a summary:
    - what was done and what it cost, against the approved estimate;
    - warnings to review (letter quality, missing essential keywords, unverified contacts, a possible repeat);
    - the drafts ready to send.
28. You review the drafts and click **Send emails** yourself (or **Schedule**). Automation never does this step.
29. Optional afterwards: **Save pack to folder** and record the **Outcome** when you hear back.

## When the run stops early

| Situation | What happens |
|---|---|
| Possible repeat application | Stops at step 5; you continue or cancel |
| You decline the cost approval | Stops at step 9; nothing saved |
| An estimate is above the spending limit | Stops before that step; nothing spent on it |
| Organisation research or domain lookup fails | Stops; the application is saved; carry on by hand or press **Continue automation** |
| No email domain or no contact found | Stops at Stage 6; add a contact by hand, then continue |
| Polishing fails | Stops; the unpolished draft stays as the current letter |
| CV build or PDF fails | Stops; the original CV can still be attached by hand |
| Gmail draft fails | Stops; nothing is sent; use **Retry draft** by hand |
| The page is closed or the app restarts | The run ends; completed steps stay saved; **Continue automation** resumes |

## Open questions for you

1. Should the run pause for you to read the polished letter before building the CV and drafting emails, or only at
   the end?
2. Organisation contacts: queue the job poster only, or always also the top organisation contacts?
3. Scenario polishing: off by default (to keep cost down), or on?
4. If several adverts are selected in "Needs attention", should Automate run them one after another, each stopping
   before sending?

## Build outline (for later)

- A local run planner (application layer) that runs the existing services in this order and records each step's
  state. It does not use new paid services or new Gmail actions.
- A progress panel on the application page with **Stop** and **Continue automation** buttons.
- Remembered settings stored in the existing owner preferences table.
- Tests with fake adapters for each stop rule, and a Playwright spec that runs the whole flow up to the pause before
  **Send emails**.
