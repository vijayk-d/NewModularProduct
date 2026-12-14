# UI layout across all pages: design note

**Status:** draft for Vijay to confirm, 13 December 2026. Nothing is built yet.
**Read with:** [design rules](design-rules.md) (sections 3, 6 and 7), `src/interfaces/http/app-shell.js` and `app-shell.css`.

## 1. Purpose

JobApp's pages were built feature by feature, so each one sets its own width, fonts, cards, buttons and messages. The shared top bar (`attachShell`) makes them feel like one app at the top, but not below it. This note proposes a small shared **layout kit** that pages adopt one at a time, so that every page has the same frame, header, cards, buttons, tables and status messages, works at 390 pixels wide, and is easier to use with a keyboard or screen reader.

It changes presentation only. No data, stores, external effects or letter wording change.

## 2. What the survey found

Survey of the 20 menu pages in `NAV_GROUPS`, from the code (`rendering.js`, `review-page.js`, `review-workspace.css`, the `<feature>-http.js` pages and `cv-library-v1.html`). Phase 0 adds screenshots to confirm each point on screen.

| Area | Problem |
|---|---|
| Page frame | At least 12 pages carry their own inline `<style>` that redefines `body` and `main`. Content widths are 960, 980, 1100, 1200, 1300, 1360 and 1400 pixels, so the page edge jumps as you move between menu items. Body text is 15 or 16 pixels, with or without a line height. |
| Dead styles | Each page sets its own background (`#f5f7fb`, `#f8fafc`, `#f3f6fa`), but `app-shell.css` overrides every one with the environment tint (`!important`). The page styles look as if they matter but do not. |
| Page header | Most pages start with a bare `<h1>`. Some add a lead paragraph, some do not. Page actions (Run, Refresh, Pause) sit wherever the feature put them, often below the first card. |
| Cards | At least four card styles: grey border, radius 8 and padding 16 to 18 (Job Scout, Insights, Tone); a different border and padding 20 (Evidence library); the review page's `--ui-line` cards (radius 9, inside a radius-12 white `main`); and the Next steps list items. |
| Buttons | No shared button classes. Pages mix browser-default buttons, the review page's custom buttons and one-off classes (`secondary-button`, `rich-copy-button`). Primary, secondary and destructive actions (for example "Permanently delete selected contacts") do not look different from each other. |
| Status messages | 41 `role="status"`, 29 `aria-live="polite"` and 8 `role="alert"` regions, styled through `notice`, `notice-pass`/`notice-fail`, `status--success`, `errors` and page-specific classes. Success, warning and error look different on every page, and some errors appear far from the button that caused them. |
| Tables | No shared table style. Wide tables (Outreach queue, Dashboard, Insights data) either squeeze or push the page sideways on narrow screens. |
| Long pages | The application page (`renderApplicationReview`) has about 17 sections in four groups (Role, Prepare, Letter, Outreach). The floating section rail and its status lights help, but every section stays open, so the page is very long and you lose your place. The Dashboard and Outreach queue are also long. The Sending page solved this with folded groups, which is the pattern to reuse. |
| Narrow widths | Design rule 6 says every page's spec checks 390 pixels without sideways scrolling, but only 3 of 46 Playwright specs check it. Below 1,100 pixels the top bar shows icons only, which is fine, but the dropdown groups open on hover or focus, which is awkward on touch. |
| Accessibility | No "Skip to content" link, so keyboard users tab through the whole bar on every page. Dropdown buttons have `aria-haspopup` but no `aria-expanded` and do not close with Escape. Several pages have more than one `<main>`-like wrapper or skip heading levels. The shell's height (66-pixel spacer, 84-pixel scroll padding) is hard-coded in two places. |

### Phase 0 result (13 December 2026)

`tests/ui/page-layout.spec.js` checks 19 menu pages and an application page at 1280 and 390 px (40 checks). Every page has one `<h1>`, one main landmark and named buttons. Two problems are recorded as known:

- **The top bar is cut off at phone width on every page:** the System menu and the environment badge sit off-screen. Phase 1 fixes the bar.
- **Four pages scroll sideways at phone width:** Email scheduling, Cover-letter library, Feature toggles and Maintenance library (wide tables). Phases 2 to 4 fix them.

### Phase 1 result (14 December 2026)

- **Top bar on phones:** below 640 px the menu wraps onto a second row, so every item and the environment badge stay on screen; dropdowns open full width under the bar. The bar's height is one variable (`--nmp-shell-h`), used by the spacer, the scroll padding and the application page's section rail.
- **Keyboard and screen readers:** a "Skip to content" link comes first on every page with a `<main>` (it gets `id="nmp-main"` and `tabindex="-1"` unless it has its own id). With the shell script, menus open on click or Enter, close with Escape or when you leave them, and carry `aria-expanded`. Pages whose policy blocks scripts (System check) keep the hover and focus behaviour.
- **Page kit:** `page-kit.css` and `page-kit.js` are in place. No page uses them yet. The kit is appended to the `/app-shell.css` response, so it needs no second request, route or policy change.
- The layout spec now expects the bar to fit on every page, the heading to sit below the bar, and checks the menus and skip link.

### Phase 2 result (14 December 2026)

- **Sending, Next steps, Job Scout, System check and Feature toggles** use the page kit: one frame and width (1200 px), a page header with the lead and the page's main buttons, cards, kit buttons (primary for the main action, red outline for Stop) and kit status messages. Their own `body`/`main`/card/button styles are gone; page-specific styles (state pills, score badges, filter chips) stay.
- **Tables on phones:** the Sending, System check and Feature toggles tables show each row as a labelled card below 640 px. Feature toggles no longer scrolls sideways.
- Every id, `data-` hook and existing class used by scripts and specs is kept. The System check Re-authorise button keeps its own markup (its Node test checks it exactly).
- The Sending spec now serves the page with the shell, as the real server does, and checks the phone layout with queued emails.

### Phase 3 result (14 December 2026)

- **Insights, Insights data, Evidence learning, Tone outcomes, Tone tuning, Dashboard and Maintenance library** use the page kit: frame (Insights data and Dashboard at the wide 1400 px), page header, cards, kit tables and buttons, and the explanatory notes as kit information boxes. Insights data has Rebuild now and JSON in its header.
- **Maintenance library** no longer scrolls sideways on a phone (the utility cards and long links now fit). Two pages are left on the known list: Email scheduling and Cover-letter library (Phase 4).
- **Kit fix:** table cells wrap long values without breaking ordinary words; only the stacked phone layout breaks anywhere.
- Dashboard sections are not folded: they stay open as before. Folding them would change what you see on opening, so it is left for a later decision.

### Phase 4 result (14 December 2026)

- **Email scheduling, Cover-letter library, Outreach queue, CV library and Evidence library** use the page kit, one commit each. Email scheduling and the Cover-letter library no longer scroll sideways on a phone, so the layout spec's known list is now empty.
- **CV library** now shows the shared top bar: it was served before the shell was added and had no menu.
- **Outreach queue:** frame, header and the queue section as a card only; the queue's own controls are unchanged (they have their own detailed specs).
- **Kit additions:** opt-in form styles (`.nmp-form`, `.nmp-actions`) for pages whose policy blocks inline styles, and the `hidden` attribute now always wins over kit display rules. This fixes a Phase 2 slip: the Next steps "Turn on desktop notifications" button showed when it should have been hidden.
- **Layout spec:** also fails a page with no top bar or with a hidden element on show.
- **Moved to Phase 5:** Saved applications and the New application form share the application page's `review-workspace.css` and script, which restyle the whole page. They move with the application page so the two styling systems are not mixed.

### Phase 6 result (14 December 2026): layout work finished

- **One palette:** the application pages' `--ui-*` colours now come from the kit tokens (`--nmp-ink`, `--nmp-muted`, `--nmp-line`, `--nmp-accent`, `--nmp-surface`); `--ui-bg` is gone.
- **Dead styles removed:** the shared top bar sets every page's background (by environment colour), so the application page's, the New application form's and the review workspace's own background rules never applied. They are removed.
- **Phase 0 known failures:** all fixed; the layout spec's known list has been empty since Phase 4, and the spec now also checks the top bar is present, keeps its own button style and that hidden elements stay hidden.
- **Where it ended:** every menu page and the application page use the shared top bar and page kit; on a 390 px phone none scrolls sideways. The shorter application page is behind the **Shorter application page** toggle (off by default). Open question for Vijay: reorder the application page's sections into the rail's groups (see the application page layout design note).

## 3. Proposal: a shared layout kit

### 3.1 Files

| File | Content | Size |
|---|---|---|
| `src/interfaces/http/page-kit.css` (new) | design tokens (colours, spacing, radius, widths) and opt-in classes, all prefixed `nmp-` | about 150 lines |
| `src/interfaces/http/page-kit.js` (new) | pure string helpers: `renderPageHeader({title, lead, actions})`, `renderStatus({level, text, live})`, `renderCard({title, body, folded})`, `renderTable({caption, columns, rows})`. Escapes all text. | under 150 lines |
| `app-shell.js`, `app-shell-client.js` | skip link; `aria-expanded`, click and Escape on menu buttons | a few lines |
| `create-local-server.js` | append `page-kit.css` to the `/app-shell.css` response (wiring only) | 1 line |

**Opt-in, no surprises:** apart from its `:root` variables, every rule in `page-kit.css` is scoped to an `nmp-` class or to `body.nmp-page`. Linking it on every page changes nothing until a page adds the classes. That is why the kit needs no feature toggle.

### 3.2 Pieces

- **Page frame** `body.nmp-page > main.nmp-main`: one font (16 px, line height 1.5), two widths only: `--nmp-width` 1200 px for normal pages and `--nmp-width-wide` 1400 px for data-heavy pages (Dashboard, Insights data, application page). Padding 24 px, 12 px below 640 px.
- **Page header** `.nmp-page-header`: `<h1>`, an optional one-line lead ("what this page is for"), and a right-aligned action area that wraps under the title on narrow screens. Every page's main actions live here.
- **Card** `.nmp-card`: one border, radius, padding and gap. `.nmp-card--fold` is a `<details>` card with the summary as its heading, the Sending page's pattern, so any long section can fold without a script.
- **Buttons** `.nmp-button` with `--primary`, `--secondary` and `--danger`, one size and a 40 px minimum touch height. Links that act as buttons get the same look. Destructive buttons are red outlined and still keep their existing confirmations.
- **Status** `.nmp-status` with `--info`, `--success`, `--warning` and `--error`: icon plus text (never colour alone). `role="status"` for progress and success, `role="alert"` only for errors that block. A status sits directly under the control that caused it, and every error says how to fix it (design rule 6).
- **Table** `.nmp-table-wrap > table.nmp-table`: scrolls sideways inside its card, never the page; sticky header row; zebra rows; numbers right-aligned; a `<caption>`. Below 640 px a table can opt into `.nmp-table--stack`, which shows each row as a small card.
- **Tokens** as CSS custom properties (`--nmp-ink`, `--nmp-muted`, `--nmp-line`, `--nmp-accent`, `--nmp-danger`, spacing steps 4/8/12/16/24/32). The review page's `--ui-*` variables are mapped onto them later, not renamed.

### 3.3 Frozen files

`rendering.js`, `review-page.js` and `create-local-server.js` get no new logic. Adopting the kit there means **removing** their inline styles and adding class names, which leaves them smaller (design rule 3 allows moving code out). Anything new for the application page goes in `review-workspace.css`, `workspace-review-v2.js` or a new `*-view.js` module.

## 4. Phases (smallest, highest value first)

Each phase is one `feat/` or `fix/` branch, delivered and shipped on its own.

| Phase | What | Pages | Toggle |
|---|---|---|---|
| **0. Baseline** | New spec `tests/ui/page-layout.spec.js`: for every menu page at 1280 and 390 px, one `<h1>`, one `<main>`, no sideways scroll, every button has an accessible name. Pages that fail today are listed as known and fixed in later phases. Screenshots saved as test attachments for review, not compared pixel by pixel. | all | none |
| **1. Kit and shell** | `page-kit.css`, `page-kit.js`, the skip link, `aria-expanded` and Escape on the top-bar menus (the small `app-shell-client.js` already exists; menus still work without it). One shell-height variable instead of the hard-coded 66 and 84 px. | none adopt yet | none |
| **2. Small pages** | Adopt frame, header, card, button and status on the self-contained pages: Sending, Job Scout, System check, Next steps, Feature toggles. Delete their inline `body`/`main` styles. | 5 | none |
| **3. Insights and data pages** | Insights, Insights data, Evidence learning, Tone outcomes, Tone tuning, Dashboard, Maintenance library. Tables move to `.nmp-table`. Dashboard sections fold with `.nmp-card--fold`, open by default. | 7 | none |
| **4. Outreach and libraries** | Outreach queue, Email scheduling, Cover-letter library, CV library, Evidence library. One page per commit, so each is easy to review and revert. | 5 | none |
| **5. Application page** | (a) a slim sticky summary strip under the top bar: role, employer, status, next step; (b) the four section groups as headings, matching the rail; (c) finished sections fold, so the page opens near your next step; (d) on narrow screens the rail becomes a horizontal chip bar. Built in `review-workspace.css`, `workspace-review-v2.js` and a new `application-summary-view.js`. Saved applications and the New application form, which share `review-workspace.css`, move to the kit in the same phase. | 3 | (a), (b), (d) none; (c) **`application-section-folding`, off by default**, because it changes what is visible when the page opens |
| **6. Finish** | Remove the dead per-page background styles, map `--ui-*` onto the kit tokens, mark all Phase 0 known failures fixed, and update the plan-status document. | all | none |

Phases 2 to 4 can run in any order after Phase 1. Phase 5 is the largest and is worth its own short follow-up note once Phases 1 and 2 have settled the kit.

## 5. Tests

- **Node tests:** `tests/interfaces/page-kit.test.js` covers each helper's HTML (escaping, roles, levels, folded cards). `app-shell` tests cover the skip link, the `/page-kit.css` link and `aria-expanded`.
- **Playwright:** `page-layout.spec.js` (Phase 0) is the shared check; each phase removes pages from its known-failures list. Each page's own spec gains a 390 px check when the page adopts the kit. Specs run with `NMP_ENV=verification`.
- **Test tiers:** add `page-layout.spec.js` to `smoke`; add `src/interfaces/http/page-kit.css` and `page-kit.js` to the `hubs` map in `tests/ui/test-tiers.json`, pointing at `page-layout.spec.js` and the smoke specs. `app-shell.css` is already a `fullTriggers` file, so Phase 1 runs the full suite.
- **While developing:** `npm run test:changed`; every test that passed on master must still pass.

## 6. Risks and assumptions

- **Assumption:** the survey is from code. Phase 0's screenshots may show further problems; they will be added to its known list, not fixed silently.
- **Risk, existing selectors:** specs and page scripts find elements by id and current classes. Pages keep every id and existing class; the kit only adds classes. Removing an old class happens only when no script or spec uses it.
- **Risk, review page:** `workspace-review-v2.js` rearranges the application page in the browser. Phase 5 changes it in small steps with its existing specs (`review-workspace-v2.spec.js`) at each step.
- **Data, schema, cost:** none. No new store, no external call, no letter or scenario wording changes.

## 7. Questions for Vijay

1. Are two content widths (1200 px, and 1400 px for data pages) right, or do you prefer one?
2. For Phase 5, should finished application sections fold (behind the toggle), or stay open with only the summary strip and group headings added?
3. Any page you would like first, instead of the order above?
