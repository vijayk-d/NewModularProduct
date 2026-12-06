# Automated application workflow (proposal)

Status: first version built 2026-12-03 (feat/automate-application). Code: src/domain/workflow/automation-run.js (rules) and src/interfaces/http/application-automation.js (the Automate button and progress panel).

Goal: one **Automate** button takes one imported advert from "Needs attention" through every step we do by hand for
each application, and **stops before sending**. Sending stays a manual click on **Send emails**.

## Decisions

| Question | Decision |
|---|---|
| Pause to read the polished letter? | No. The run only pauses before sending. |
| Who gets emails drafted? | The job poster and the organisation contacts. |
| Polish scenarios? | No. Scenarios are ticked, not reworded (to explore later). |
| Tailored CV? | Not automated. The run chooses the relevant existing CV and attaches it. |
| How many adverts per run? | One. You choose the advert and press **Automate**. |

## Ground rules

- **Never sends.** The run ends with Gmail drafts ready for review. Nothing is sent or scheduled automatically.
- **No automatic retries of external operations.** If research, the domain lookup, polishing or a Gmail draft fails,
  the run stops at that step, says why, and keeps everything done so far. You fix it or carry on by hand, then press
  **Continue automation** to resume from that step.
- **One cost approval.** Before the run starts, you approve an amount in USD for its paid step, letter polishing. Its
  real estimate is checked against that amount before polishing; if it is higher, the run stops and nothing is spent.
  Organisation research and the email domain run when the application is generated, exactly as they do today.
- **Evidence-led.** Automation only selects and orders your own evidence. It never invents employers, metrics, sectors
  or clearance claims, and it never changes scenario wording in the library.
- **You can stop at any time.** A **Stop** button ends the run after the current step. Nothing done is undone.
- **Visible progress.** A step list on the page shows each step as waiting, running, done, skipped or stopped, with the
  reason.

## The workflow

### Stage 1. Choose the advert (manual)

1. Open the dashboard and choose **Needs attention**.
2. Choose one imported advert.
3. Press **Automate**. The run starts here.

### Stage 2. Prepare the application form (automatic, free)

4. Load the imported advert into the form: job title, organisation, location, job description, advert link and job
   poster.
5. **Repeat check:** if the advert looks like a role you saved before (same company, title or advert text, same
   location), the run **stops** and shows the earlier application. You choose **Continue anyway** or **Cancel**.
6. Tick the relevant **role codes**: those the ATS comparison ranks as a match for the advert, otherwise your last
   choice.
7. Choose the relevant **CV for evidence and attachment**: the best-ranked existing CV among the ticked role codes. No
   CV is tailored or rebuilt.
8. Tick **Import/link explicit job poster(s) as unverified contacts when generating**.
9. Show the **cost approval** for the run. The run continues only after you approve. Cancelling here saves nothing.
10. Press **Generate application**.

### Stage 3. Research and email domain (automatic, paid)

11. When the application page loads, run **Organisation research** (organisation values, recent news, relationship).
12. Find the **Email domain** and save it. This must finish before stage 4: the contact bridge uses the saved domain
    to build contact emails, and skips automatic import without it.

### Stage 4. Organisation contacts from LinkedIn tabs (automatic, free)

13. Make sure **Import contacts automatically from these tabs** is ticked.
14. Open the LinkedIn search tabs: **Company People tab** first, then **LinkedIn people search** (Directors, Heads of
    function, Talent and recruitment).
15. The Tampermonkey contact bridge in each tab waits for the page's results to settle, reads that one page (no
    scrolling, paging or clicking) and imports the clean contacts into the app automatically.
16. The app waits up to about 2 minutes, checking its own contact list (a local check, not a LinkedIn request), until
    the number of imported contacts stops changing.
17. Refresh the **Organisation contacts** table and link the job poster.
18. With **Keep these tabs open until Gmail drafting starts, then close them** ticked (the default, remembered in this
    browser), the LinkedIn tabs stay open after their import, so you can still press Import on any tab yourself. When
    Gmail drafting starts (the queue's Draft button, whether you or automation clicks it), the page closes the tabs it
    opened, and contact bridge 0.9.6 or later closes them too even if the application page was reloaded. The bridge
    waits up to 60 seconds for the app's import receipt.

#### Verified: how the contact tabs behave today

Checked against `src/interfaces/http/review-page.js` (`openSearchTabsStep`) and
`tampermonkey/Clean-LinkedIn-Contact-Bridge-v0.9.6-dual-port.user.js`.

- **The bridge registers tabs on the button click.** It listens for a click on the app's search-tab button and
  remembers those LinkedIn addresses for **3 minutes**, so only tabs the app opened import automatically. An automated
  click on the same button registers them in the same way.
- **The domain comes from the app.** The bridge copies the domain saved on the application. With no saved domain, it
  skips automatic import, which is why step 12 must come first.
- **Pop-up blocker.** A browser allows a new tab only from a real click. Today, when tabs are blocked, the button opens
  what it can and asks you to click again. For an automated run, **allow pop-ups for 127.0.0.1:3100** (and :3000 for
  development) in the browser once. Otherwise the run stops at step 14 and asks you to click **Open tabs**, and the
  rest then continues.
- **Timing.** The bridge waits up to 25 seconds of the tab being visible, or stops sooner once the contact count is
  the same twice in a row. Background tabs can be slow, because browsers slow down hidden tabs, so 60 seconds or more
  is normal. That is why step 16 waits on the app's contact count rather than a fixed time.
- **Tampermonkey must be installed and on.** If no contacts arrive within the wait, the run does not retry. It
  continues with the job poster only and lists "No organisation contacts imported" for your review.
- **LinkedIn use stays light.** The bridge reads one page per tab, at most 12 tabs per click, and only when you are
  signed in to LinkedIn in that browser.

### Stage 5. Evidence and cover letter (automatic, partly paid)

18. **Scenarios:** run **Find and rank evidence for this application**, then **Tick suggested only** (at least the top
    four closest scenarios). Scenarios are not polished.
19. **Polish cover letter** with the application's evidence, then **Use proposal as current draft**. No pause for
    reading.
20. Run the **letter quality check**: bullet length, repeated phrases, certification wording and closing. Warnings are
    listed for review at the end. Automation does not rewrite the letter to clear them.
21. Run **Keywords**: highlight the requirements the letter covers and list the essential requirements it misses.
    Missing essentials are listed for review, not added automatically.
22. Save the letter and subject.

### Stage 6. Outreach (automatic, free, no sending)

23. Set the chosen CV (step 7) as the **CV attached to recruiter emails**.
24. **Queue selected linked contacts**: the job poster.
25. **Queue organisation contacts**: the imported organisation contacts that have an email address.
26. **Draft selected eligible recipients**: create Gmail drafts with the letter, subject, email background and CV
    attached.
27. Show the **Approved Gmail draft preview** for each recipient.

### Stage 7. Pause for you (manual)

28. The run **stops** with a summary:
    - what was done and what it cost, against the approved estimate;
    - warnings to review (letter quality, missing essential keywords, unverified contacts, no organisation contacts
      imported, a possible repeat);
    - the drafts ready to send.
29. You review the drafts and click **Send emails** yourself (or **Schedule**). Automation never does this step.
30. Optional afterwards: **Save pack to folder**, and record the **Outcome** when you hear back.

## When the run stops early

| Situation | What happens |
|---|---|
| Possible repeat application | Stops at step 5; you continue or cancel |
| More than 10 rows in the outreach queue | Stops before drafting ("Your decision is needed"); remove unwanted rows, or carry on to draft them all |
| Polish click refused by the page (its cost check still running) | Automate waits for the check first; if the page still refuses, it stops with the page's reason, nothing spent, and Continue tries the click again |
| Saved job title and advert title differ | Stops after the repeat check (and again before polishing if still open): "Your decision is needed", with the role-title box opened and highlighted. Choose the title, click Confirm application role, then Continue automation |
| You decline the cost approval | Stops at step 9; nothing saved |
| An estimate is above the approved amount | Stops before that step; nothing spent on it |
| Organisation research fails | Stops; the application is saved; carry on by hand or press **Continue automation** |
| No email domain found | Stops at step 12; enter the domain by hand, then continue |
| The browser blocks the LinkedIn tabs | Stops at step 14; click **Open tabs**, then the run continues |
| No contacts arrive from the tabs | Continues with the job poster only; listed for review |
| Polishing fails | Stops; the unpolished draft stays as the current letter |
| A Gmail draft fails | Stops; nothing is sent; use **Retry draft** by hand |
| The page is closed or the app restarts | The run ends; completed steps stay saved; **Continue automation** resumes |

## Build outline (for later)

- A local run planner (application layer) that runs the existing services in this order and records each step's
  state. It adds no new paid services and no new Gmail actions.
- A progress panel on the application page with **Stop** and **Continue automation**.
- The run's choices (role codes, CV) stored in the existing owner preferences table.
- Tests with fake adapters for each stop rule, a fake contact bridge for stage 4, and a Playwright spec that runs the
  whole flow up to the pause before **Send emails**.

## Adverts from a recruiter's email

Under "Add an advert from any job site", choose **A recruiter emailed me**. Enter the recruiter name and email, the agency (optional), the job title and the job description from the email. Enter the end client only if the email names it.

- The advert gets an internal link on the reserved host `recruiter-email.invalid`, so status tracking and repeat checks work. That link is never sent to the AI or printed in a letter.
- Generate adds the recruiter as a contact (address as typed, not verified) and links them to the application. No organisation research runs for the agency.
- The letter is written from the CV and evidence only. The end client is never named, guessed or described beyond the words of the job description. The opening thanks the recruiter and has no link.
- Automate skips the LinkedIn contacts step and queues the recruiter.
