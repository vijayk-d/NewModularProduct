# Career-portal applications: design note

Status: confirmed by Vijay (28 December 2026). All three parts are built.

## The need

Some LinkedIn adverts have an **Apply** button that opens the organisation's own career portal. For those, emailing decision-makers is only half the job: the application should also go in through the portal. JobApp does not record which adverts work this way, or whether the online application was made, so there is no list to follow up.

## Decisions so far (Vijay, 27 December 2026)

1. **Easy Apply is out of scope.** It is treated like emailing people individually. Those adverts get no tick box and never appear in the list.
2. **Email comes first**, because that work produces the cover letter and the CV. The online application follows, using the same documents.
3. **Confirmation emails** from career portals should be used to detect that an online application was submitted.

## How it works for you

1. Import the advert as now. JobApp notes whether it uses a career portal.
2. Prepare the letter and CV, then send the emails, as now.
3. Once the first email is sent, **Next steps** shows **Apply online** for that application.
4. On the application page, a **Career portal** section has **Open career portal**, the existing career-portal version of the letter, and the **Applied online** tick box with its date and an optional reference number.
5. **Check Gmail for confirmations** finds the portal's "we have received your application" email and offers to tick the box for you.

You can tick the box at any time, including when no contact was found to email. Nothing blocks emailing or sending.

## Part 1: tick box and follow-up list

- **Route per application:** Career portal, Not a career portal, or Not known. You can always change it by hand, which covers adverts pasted from other sites or taken from recruiter emails.
- **Portal link:** https only, shown with its site name, opened in a new tab and never fetched by JobApp. The site may be the employer, an agency or a job board; all count as a career portal.
- **Next steps**, for career-portal applications only:

| Situation | Next step shown |
| --- | --- |
| Letter ready, nothing emailed | As now: find contacts and queue the email |
| Emailed, not applied online | **Apply online**, ahead of the ordinary no-reply follow-up |
| Applied online, nobody emailed | Find contacts and queue the email |
| Both done, no reply | As now: follow up after 5 days |
| Outcome is Rejected, Offer or Withdrawn | Closed; no reminder |

Urgent steps, such as a reply waiting for an answer or an uncertain send, still come first. Next steps gets a filter, **Apply online**, to show only this list.

- **Older applications** start as Not known and stay out of the list until you set the route.

## Part 2: detecting the route on LinkedIn

- The advert reader looks at the label of the main Apply button. "Easy Apply" means Not a career portal. A plain Apply that leads off LinkedIn means Career portal. Anything else, including closed adverts and adverts you have already applied to, means Not known.
- It **never clicks** the button. If the page holds the portal's address, the reader sends it. If the address only appears after a click, you paste it into the Career portal section.
- **As built (29 December 2026, reader v0.5.5):** only buttons above "About the job" count, so other jobs on the page are never read. A plain Apply counts as a career portal only with a second sign: the line "Responses managed off LinkedIn", a label such as "Apply on company website", or a link that leaves LinkedIn. Mixed signs give Not known. The route is kept per LinkedIn job, apart from the advert, so it never creates a new advert version. It applies until you save something in the Career portal section; your own choice always wins.
- LinkedIn changes its pages, so an unrecognised button must give Not known, never a guess. The review panel shows the result before import.
- **Release order:** JobApp refuses imports that contain fields it does not know. The JobApp change ships first and accepts both old and new readers; only then is the reader script updated.

## Part 3: confirmation emails

**Complexity:** finding the emails is straightforward. Matching each one to the right application is the harder part.

**Finding them.** A new fixed, read-only search in the Gmail worker, like the Job Scout alert search. It looks for subjects such as "application received" and "thank you for applying", and for the senders used by common recruitment systems (for example Workday, Greenhouse, Lever, SmartRecruiters, iCIMS and Ashby). LinkedIn's own emails are left out, because they concern Easy Apply. It runs when you press the button, one pass, 30 days back by default, with a cap on the number read and no retries.

**Matching them.** Only career-portal applications created before the email arrived are considered.

| Evidence in the email | Result |
| --- | --- |
| Employer, plus the job title or reference, fitting one application | **Strong:** offered with the box ready to tick |
| Employer only, or more than one application fits | **Possible:** you choose the application |
| No employer recognised | Listed as not matched; nothing changes |

**As built (29 December 2026, from five real examples)**

- **Where:** the **Portal confirmations** page (`/portal-confirmations`), opened from the Outreach group of the menu bar (shown while the toggle is on) or the Apply online list in Next steps. You choose 30, 60 or 90 days; one check reads at most 60 emails.
- **Search by wording, in the subject or the message.** Some portals put only the job title in the subject, so subjects alone miss them. Sender systems are used to name the employer (for example `employer@myworkday.com`), not to search.
- **Not known applications** are offered too, but only as Possible, because adverts imported before Part 2 have no route. Ticking one sets its route to Career portal. Applications marked Not a career portal are never offered.
- **A more senior title is another job:** "Principal Delivery Manager" does not match an application for "Delivery Manager".
- **Email text** is held in memory until JobApp restarts and never saved.
- The rejection wording is tested on made-up emails only; no real rejection has been checked yet.

**Cases it must handle**

- **Rejections** often begin "Thank you for applying". They still prove that you applied, but they are labelled as a possible rejection, and you are asked whether to record the Outcome.
- **Replies are left out** (30 Dec 2026): a subject starting "RE:", or an automatic reply, answers an email you sent. The page says how many were left out.
- **Several that fit** are listed newest first; the one saved last before the email came is labelled Most likely (30 Dec 2026). You still choose.
- **"Finish your application" reminders** and account or password emails are not confirmations.
- **Agency adverts** may not name the employer, so their emails usually give a Possible match.
- **No email found does not mean you did not apply.** Some portals send none, or send it to another address. JobApp never unticks the box or reports "not applied" on that basis.

## Data, privacy and cost

- A second new file, `portal-advert-routes-v1.db`, holds the route and link found on each LinkedIn advert (Part 2). It is separate because ship guards the structure of databases already in use.
- One new file, `portal-applications-v1.db`, registered under `additiveStores`: route, link, tick, date, reference, and how it was confirmed (by you or by email). No existing database changes.
- For a matched email, only its Gmail message ID, sender domain and date are kept, not its text.
- Gmail stays read-only. Nothing is sent, no form is filled in and no AI call is made, so there is no added cost.
- Two toggles, both off by default: `portal-applications`, and `portal-confirmations`, which requires `portal-applications` and `gmail`.

## Architecture

- `src/domain/portal-applications/`: route rules, follow-up rule, confirmation recognition and matching (pure).
- `src/application/portal-applications/`: use cases for saving, listing and checking confirmations.
- `src/infrastructure/portal-applications/`: the sqlite store.
- `src/interfaces/http/portal-applications-http.js` and `portal-applications-client.js`.
- `create-local-server.js`: wiring only. `rendering.js`: loads the script only.
- The Gmail search is a new action beside `find_job_alerts` in the Python reader.
- Tests use made-up emails and pages only.

## Delivery

One branch each, each useful on its own:

1. Tick box, portal link, route set by hand, and the Next steps list.
2. LinkedIn detection: the JobApp change ships, then the reader script is updated.
3. Confirmation emails.

## Not included

Filling in or submitting portal forms, clicking LinkedIn's Apply button, a scheduled confirmation check, and wording in the outreach email that mentions the online application. The last is letter wording, to be agreed separately.

## Answers (Vijay, 28 December 2026)

1. **Strong matches:** one click from Vijay at first; automatic only once the matches have proved reliable.
2. **Apply online appears** as soon as the first email is sent, because portals can close early. While other emails are still queued, or something urgent comes first, the application keeps that step and is marked "Also: apply online"; the Apply online filter lists it either way.
3. **Career portals send to the same Gmail account** that JobApp reads.
