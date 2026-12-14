# Application page layout (UI layout Phase 5): design note

**Status:** confirmed by Vijay on 14 December 2026 (questions 1 to 3 answered yes). 5a merged (ba7486a); 5b built behind the toggle, off by default.
**Read with:** [UI layout design](ui-layout-design.md) (Phase 5), [design rules](design-rules.md) sections 3 and 6.

## 5a result (14 December 2026)

- **Top bar:** the application page's stylesheet no longer restyles the top bar's buttons. The layout spec now fails any page that gives them a border or margin; it failed on the New application form, the application page and the Outreach queue before the fix.
- **Heading:** names the application, for example "Delivery Manager · Example Ltd", with "Application review" as a small label above it and in the browser tab ("Delivery Manager · Example Ltd — Application review"). With no role or organisation it stays "Application review". Built in `application-summary-view.js`.
- **Group headings: not built.** The page's sections are not in group order (Outcome and the current letter come before CV selection; Polishing comes after Research), so headings would repeat the same group up to eight times. Grouping the page needs the sections reordered first; that is Vijay's call, raised as a question below.
- **Saved applications** is a kit page: the search sits in the page header, the table stacks into cards on a phone, and Resume and Delete are kit buttons. It no longer loads the application page's stylesheet and script.
- **New application form:** kit page header; its 187 lines of inline styles moved from `rendering.js` to `application-form.css` (served by the application review handler), so the frozen file is smaller. It keeps the application page's frame, because the two share `review-workspace.js`.

**New question:** should the application page's sections be reordered into the rail's groups (Role, Prepare, Letter, Outreach), so the page reads top to bottom in the same order as the rail? It changes where things sit on the page, so it would go behind the 5b toggle.

## 5b result (14 December 2026)

Behind the toggle **Shorter application page** (`application-page-compact`, `ENABLE_APPLICATION_PAGE_COMPACT`), off by default. The shared shell lists page features on `<html data-nmp-features>`; `application-compact.js` does the rest in the browser.

- **Folding:** Vacancy details (unless the role title needs confirming), Email domain (once it has a domain), CV selection (once a CV is chosen) and Tailored CV (once a version exists) show a one-line summary with **Show details**. Polishing shows its settings in one line with **Change settings**, and the **Polish cover letter** button stays visible; the settings stay open until the first polish, or while the form shows a warning.
- **Nothing is removed:** folding only hides. The rail, a link to a section and the Next step open a folded section before moving there. Your Show/Hide choice holds until the page reloads.
- **Automate:** while the Automate panel is on the page, CSS shows everything and hides the summaries, so a run never meets a hidden control. Automate's specs pass with the toggle on.
- **Next step:** a slim line under the top bar with this application's next step and a Go link, from `/api/next-steps`. It shows only when a step is red or amber.
- **Measured on the test application after a polish:** Polishing from about 3,100 px to about 200 px; the page from about 9,000 px to about 5,700 px on a desktop.
- **Not done:** reordering the sections into the rail's groups, still open as the 5a question.
- **With the toggle on,** two `review-workspace-v2.spec.js` tests that check the full Vacancy details fail, as expected; CI runs with the toggle off.

## 1. Purpose

The application page (`/applications/<id>`) is where most of the work happens, and it is the longest page in JobApp. This phase makes it shorter and easier to find your place in, and moves Saved applications and the New application form onto the page kit. They share the page's stylesheet (`review-workspace.css`) and script.

## 2. What it looks like today

Measured on the test application (one saved review, no contacts, no polish history):

| | Desktop (1440 px) | Phone (390 px) |
|---|---|---|
| Page height | about 9,000 px | about 16,000 px |
| Polishing section | 3,050 px | 6,540 px |
| Current letter | 1,400 px | 2,350 px |
| Outreach queue | 810 px | 1,830 px |

- **Polishing is a third of the page.** Its form shows every setting in full every time: advertiser relationship (280 px of choice cards), letter length (150), model and cost (410 plus cost lines), tone (250 plus advice), scenarios (330), reference examples (570), personal instructions, web search and early-weeks ticks. Most of these keep their value from one polish to the next.
- **The page does not say which application it is.** The heading is "Application review" on every application. The role and organisation sit inside Vacancy details.
- **Groups exist only on the rail.** The section rail groups sections into Role, Prepare, Letter and Outreach, but the page itself has no matching headings, so the groups are not visible as you scroll.
- **Finished sections stay open.** Vacancy details, Email domain, CV selection and Tailored CV keep their full forms after they are done.
- **Style leak into the top bar:** `review-workspace.css` styles every `button` on the page, so on this page (and Saved applications and New application) the top-bar menu buttons get a border and background they do not have elsewhere.
- **Phone:** the rail already becomes a horizontal bar of icons under the top bar, which works. The length is the problem, not the navigation.
- **Saved applications** and the **New application form** use the review-workspace white panel, not the kit. The New application form's styles sit inline in `rendering.js` (frozen).

## 3. Proposal

### 5a. Presentation only (no toggle)

1. **Fix the style leak:** scope `review-workspace.css` button rules to `main`, so the top bar looks the same on every page.
2. **Name the application:** the heading becomes the role and organisation, for example "Delivery Manager · Example Ltd", with "Application review" as a small label above it. The page title (browser tab) gets the same. Built in a new `application-summary-view.js`; `rendering.js` only calls it (a move, not new logic).
3. **Group headings in the page:** a slim heading before the first section of each group (Role, Prepare, Letter, Outreach), the same names as the rail. Added by `workspace-review-v2.js`, which already knows the groups.
4. **Saved applications on the kit:** page header with the search box as its action, the table as a kit table that stacks into cards on a phone, Delete as a red outline button.
5. **New application form on the kit:** page header, kit buttons and form styles. Its inline styles move out of `rendering.js` into a new `application-form.css`, so the frozen file gets smaller.

### 5b. Shorter page (toggle `application-page-compact`, off by default)

This changes what you see when the page opens, so it sits behind a toggle.

1. **Polishing settings summary:** the Polishing section shows one line, for example "Agency · Standard length · Claude Haiku 5.5 · Professional tone · 2 scenarios", with **Change settings** to open the full form, and the Polish button always visible. The form opens by itself when a setting needs attention (a warning or a missing choice) or the application has never been polished. Expected: Polishing from about 3,050 px to about 400 px on a desktop.
2. **Finished sections fold:** Vacancy details, Email domain (once saved), CV selection (once chosen) and Tailored CV (once made) show a one-line summary, for example "CV: Delivery Manager (ATS 70%)", and open with a click. The section you came for (from the rail, Next steps or a link with `#section`) always opens. The rail already opens a folded section before moving focus (`openCollapsed`).
3. **Summary strip:** a slim sticky line under the top bar with the application's next step (from `/api/next-steps`, already used by the rail lights) and a Go link.

Nothing is removed: every control is still on the page, one click away.

### Automate and folding

Automate clicks controls inside these sections. While an Automate run is active on the page, folding is suspended (everything open), so a run never meets a hidden control. Automate's existing specs must pass with the toggle on and off.

## 4. Files

| File | Change |
|---|---|
| `src/interfaces/http/application-summary-view.js` (new) | heading, settings summary line, finished-section summary lines; pure string functions |
| `src/interfaces/http/workspace-review-v2.js` | group headings; folding and summary strip when the toggle is on (157 lines today, stays under 400) |
| `src/interfaces/http/review-workspace.css` | scope button rules; group heading, fold and strip styles |
| `src/interfaces/http/application-form.css` (new) | New application form styles moved out of `rendering.js` |
| `src/interfaces/http/application-review-http.js` | Saved applications markup on the kit |
| `src/interfaces/http/rendering.js` (frozen) | remove the inline form styles; call the heading helper; no new logic |
| `src/config/feature-toggles.js` | `application-page-compact`, off by default, no `requires` |

## 5. Tests

- **Node:** `tests/interfaces/http/application-summary-view.test.js` for the heading, the settings summary and each finished-section line (escaping, missing values).
- **Playwright:**
  - `review-workspace-v2.spec.js`: group headings follow the rail; the heading names the application; with the toggle on, Polishing shows the summary and opens with Change settings, a finished section folds and opens from the rail, and the page height drops below a set limit.
  - `application-automation.spec.js` runs with the toggle on as well as off.
  - `page-layout.spec.js` already covers the three pages at both widths; it gains a check that the top bar's buttons look the same on the application page as elsewhere.
- **Tiers:** `application-summary-view.js` goes in the `hubs` map next to `workspace-review-v2.js`.

## 6. Order and risks

- **Order:** 5a first (one branch; small and visible), then 5b (one branch, behind the toggle). You switch the toggle on in development, try it, then in production.
- **Risk, existing specs:** many specs find controls on this page by label or id. Nothing is renamed or removed; folding only hides, and only with the toggle on.
- **Risk, h1 change:** four tests checked the heading or tab title text and were updated. Automate does not use it.
- **Data, schema, cost:** none. No new store, no external call, no change to letter or scenario wording.

## 7. Questions for Vijay

1. Should the heading name the application ("Delivery Manager · Example Ltd"), with "Application review" as a small label above it?
2. Are the four sections to fold when finished right (Vacancy details, Email domain, CV selection, Tailored CV)?
3. Is a one-line Polishing settings summary with **Change settings** what you want, or should only the less-used settings (model, reference examples, personal instructions) fold?
