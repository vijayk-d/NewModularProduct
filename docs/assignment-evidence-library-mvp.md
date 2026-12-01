# Assignment Evidence Library MVP — development candidate, 23 October 2026

Manual local assignment and scenario editor at `/evidence-library`. Create an assignment first, then multiple scenarios. Fill only what you know: missing facts stay blank. Separate employer, contracting entity and client. Capture diagnosis, options, personal actions, team contribution, tactical response, documented strategic connection, outcomes and learning.

## Evidence and approval
Default is needs-clarification, not approved. Source-supported requires a reference/version plus passage; user-confirmed requires explicit confirmation and basis. These labels are user assertions, not automated verification. Restricted/unsupported/needs-clarification scenarios cannot be approved externally. A separate approved-wording field is required. Editing scenario fields clears approval in the browser. Changing assignment context makes previous approvals stale; re-open, review and explicitly reapprove. Conflicting edits from another tab are rejected, not overwritten. Immutable saved-version snapshots are retained and viewable.

## Outputs
Private TXT dossier includes assignment fields, scenario notes, evidence passages, missing-field markers and an interview-question outline. It requires a private-export confirmation. Approved-extract TXT includes only current supported/confirmed approved wording, not private assignment/scenario titles or source notes. Nothing is automatically sent into cover-letter polishing, CV files, Gmail, or an ATS.

## Storage and scope
Startup creates `assignment-evidence-library-v1.db` under the existing development state directory (normally output), only for NMP_ENV=development. It is a new independent SQLite store; existing application/contact/queue/history databases are not migrated. Data is private local text, NOT encrypted by this MVP. Protect the machine and state directory; do not commit or share the database, exported dossier, or real evidence. Foreign/unsupported schemas are refused rather than reset. Startup errors disable the library with an explicit unavailable message, not an empty-success claim. Production does not initialise the store; the navigation link may show an unavailable response there. Verification fixtures inject isolated stores.

## Deliberately deferred
No AI ingestion/extraction, paid calls, automatic company/metric inference, CV rewriting, polishing integration, interview-answer generation, retention/deletion UI, or production enablement. Interview output contains prompts and your saved notes, not generated answers. JSON/text import and search/ranking are future slices. This MVP is the assignment pilot/manual evidence foundation, not the full library roadmap.

## Acceptance
Create an assignment and scenario, save/reload, approve supported wording, download private and approved outputs, inspect history, then change assignment context and confirm approved output excludes stale wording. Reopen after a server restart to verify local persistence. No existing application letter or queue should change.

## Shared library and production (3 Nov 2026)

This section supersedes the original MVP's development-only storage and deferred integration notes. With the existing absolute `NMP_CV_LIBRARY_DIRECTORY` configured identically in development and production, both use `<NMP_CV_LIBRARY_DIRECTORY>\evidence\assignment-evidence-library-v1.db` and edit the same private library, not separate copies. The evidence folder is created automatically. Keep this shared directory outside both application checkouts/releases, protect its permissions and back it up; SQLite data is not encrypted.

The **Evidence library** toggle defaults on in development and off in production. Existing production feature files with no entry leave it off. Enable it in production at `http://127.0.0.1:3100/settings/features` after shipping, then restart production normally for the setting to take effect. Without a shared directory production remains unavailable; development without one retains its existing state-directory database. Verification continues to use isolated injected fixtures. Navigation hides the link when the toggle is off; unavailable direct page/API requests retain their existing 503 response.

### One-off copy from development

Save browser edits and stop both development (3000) and the production supervisor/server (3100) normally before copying. From the updated development checkout run Windows PowerShell 5.1:

```powershell
Set-Location D:\monorepo\NewModularProduct
powershell -ExecutionPolicy Bypass -File tools\maintenance\move-evidence-to-shared.ps1
# If development .env does not specify the existing shared CV directory:
# powershell -ExecutionPolicy Bypass -File tools\maintenance\move-evidence-to-shared.ps1 -SharedDir 'D:\YourExistingSharedCvLibrary'
```

The script reads development `.env` only, checks `NMP_STATE_DIRECTORY` plus the normal `output` location, and refuses missing/ambiguous sources, running servers, or an existing shared database/sidecars. It copies, never moves, the database and any `-wal`/`-shm` files, with timestamped backups next to the original. For safety it refuses a configured development state outside `DevRoot`; review such a nonstandard layout manually rather than pointing it at production. No production data folder is read, migrated or overwritten. If interrupted after copying starts, preserve all files and inspect the partial destination manually; do not overwrite it or rerun blindly.

Restart development (`npm start`) and check `/evidence-library`, then stop development again before `tools\deploy\ship.cmd`. After the release, enable **Evidence library** in production Settings and restart production. Ensure production has the same absolute shared CV directory setting; do not replace the shared database with an older development copy once shared editing begins.

### Calls and polishing

The evidence library and scenario search/ranking make no paid calls and do not access or send email. Selecting ranked evidence can be handed off to saved applications; polishing with selected evidence uses one normal cover-letter polish call when cover-letter polishing is enabled. This works with **Cover-letter quality V2** off; the evidence library has no dependency on that toggle.

## Quick capture (27 Nov 2026)

The page now shows only what is needed to make usable evidence; the saved data and exports are unchanged.

- **Assignment:** name, employer, role and dates. The other eight fields are under **More detail (optional)**, which opens by itself when any of them already has text.
- **Scenario:** five plain questions: a short name, the situation, what you did, the result (figures only if you have them), and the wording to use in letters. The other eleven fields are under **More detail (optional)**; evidence state and the approval tick are under **Evidence and approval (advanced)**.
- **Fill wording from my answers** joins your three answers into the wording box as a starting point. It never rewrites or adds anything.
- **Save and use in letters** saves the scenario as confirmed by you and approved for letters in one step. It fills the confirmation basis ("Confirmed by me from my own experience on <date>") only when it is blank, and keeps a source-supported state if you set one. **Save scenario** still saves a draft without approval.
- The library shows progress ("N assignment(s) · N scenario(s) · N ready for letters"), and each assignment in the list shows how many of its scenarios are ready. A scenario whose approval went stale after the assignment changed is not counted as ready.

## Draft with AI (27 Nov 2026)

**Draft with AI (estimate first)** above the scenario form fills the five answers (short name, situation, what you did, result, wording for letters) from a CV you choose and the saved assignment, for you to review and amend.

- It uses the same AI setting as letter polishing (`ENABLE_COVER_LETTER_REFINEMENT=true` and `PERPLEXITY_API_KEY`). The estimate is free; the draft is one paid request after you confirm, with no web search and no retry.
- Sent: the chosen CV's text (up to 24,000 characters), the assignment's own fields and anything you already wrote in the five boxes, which the draft builds on.
- Wording is lively; facts are not invented. The instructions forbid adding employers, clients, sectors, public-sector bodies, tools, team sizes, dates or figures that are not in the sources. Any figure in the draft that is not in your CV or notes is listed for you to check or remove, and the draft's own notes say what to add (for example a measure).
- Nothing is saved or approved by drafting. Amend the boxes, then click **Save and use in letters** (or **Save scenario** for a draft).


## Import an evidence file

**Import evidence file** (next to Reload) adds assignments and scenarios from a JSON file in the `jobapp-evidence-v1` format:

```json
{"format": "jobapp-evidence-v1", "assignments": [{"title": "...", "role": "...", "scenarios": [{"title": "...", "situation": "...", "actions": "...", "outcomes": "...", "approvedWording": "..."}]}]}
```

- Fields are the usual assignment and scenario fields. Unknown fields make the whole file fail, and nothing is imported.
- Everything is added as new records in one step. Existing records are never changed. An assignment whose title is already in the library is skipped, so importing a file twice adds nothing.
- Imported scenarios are always "needs clarification" and unapproved, even if the file says otherwise. They reach letters only after you review them and click **Save and use in letters**.
- Limits: 50 assignments, 20 scenarios each and 400 in total per file, up to 2 MB.

`docs/evidence/evidence-starter-pack.json` holds 32 starter scenarios: four for each of eight delivery roles (Delivery Manager, Programme Manager, Project Manager, Scrum Master, Agile Coach, Product Owner, Transformation and Change Lead, PMO and Portfolio). They are templates, not evidence:
- Every [bracket] marks a fact only you can supply.
- Replace each bracket with true details, or delete the sentence, before saving for letters.
- Rename the "Starter pack: …" assignments to your real ones, or move the scenarios you use into them.

## Export everything for review (30 Nov 2026)

`tools/maintenance/export-evidence-library.mjs` pulls the whole library into one private JSON file, for reviewing and improving evidence outside the app (for example, tailoring wording for several roles). It is also on the Maintenance page as **Evidence library: export everything (read-only)**.

```powershell
node tools/maintenance/export-evidence-library.mjs --out D:\JobApplications-Private\evidence-exports
```

- Read-only: it calls only the running app's GET endpoints on 127.0.0.1 (development 3000 by default, `--port 3100` for production; both read the same shared library). Nothing in the library changes, nothing is sent, and there are no retries.
- `--out` must be a folder outside the repository. Each run writes a new timestamped file and never overwrites one.
- The console shows counts only. The file lists every assignment and scenario with its approval state and review flags: `approval-stale`, `ready-with-bracket-placeholders` (fix first: these can reach a letter), `names-in-capitals`, `figure-in-source-not-in-wording`, `no-wording-for-letters` and `placeholder-guidance-in-fields`.
- Editing the file changes nothing. Apply improvements on the Evidence library page.

## Requirement themes and advert gaps (30 Nov 2026)

Each scenario now has **What does it prove?**: requirement themes, comma-separated (for example `RAID and risk, Budget and cost control`). The themes are: RAID and risk · Budget and cost control · Supplier and contract management · Service launch into live operation · Reporting to programme and stakeholders · Governance, quality gates and compliance · Applications and integration · Delivery methods (SAFe, Scrum, PRINCE2) · Stakeholder alignment · Prioritisation and backlog · Public sector · Distributed and offshore teams · Coaching and capability building · Transformation and continuous improvement · Networks and infrastructure.

- Under the box, the page suggests themes found in the wording for letters; **Add suggested themes** fills them in. Keep only what the example truly proves. Editing themes does not untick approval, and themes never reach a letter's text.
- **Find and review achievement evidence** (same page): after ranking against a job description, **Advert themes** lists each theme the advert asks for, as covered by ready evidence or with no evidence (essential ones marked). Each scenario card shows its themes; "(suggested)" means taken from its wording rather than tagged by you. A theme match is a lead to review, never proof. For an uncovered theme, add a true scenario or leave it out of the letter.
- Security clearance (SC, BPSS, DV) is listed in the independent verification checklist, not matched against evidence.
- **Draft with AI** receives your themes and is told to show them in the wording wherever your sources support them, and to name in its notes any theme it cannot support.
- Wording for letters that still contains `[bracket]` placeholders can no longer be approved, is not counted as ready, is excluded from ranking and never reaches a letter. A scenario already approved with brackets stays saved: fill the brackets, then **Save and use in letters**.

## Suggested evidence for each application (1 Dec 2026)

On a saved application, **Supporting assignment scenarios** now ranks your ready scenarios against that application's own advert and job title, best match first. Local and free; nothing is polished or saved until you choose.

- A panel shows what the advert asks for: role type (from the job title), sector, whether security clearance is asked for, and the advert themes no ready scenario covers (essential ones marked).
- Each scenario shows its relevance and why: themes the advert asks for, themes the role type leads with, the same sector, public-sector work when clearance is asked for, and a note when an AI example meets an advert that does not ask for AI.
- When no selection is saved, the suggested set is ticked: the best-matching scenario from each of up to four employers, and only scenarios that match the advert's themes or sector. **Tick suggested only** returns to it. Without an advert, every ready scenario is ticked as before.
- Your themes decide what a scenario proves; only untagged scenarios fall back to themes suggested by their wording. Tags containing a theme name with commas ("Governance, quality gates and compliance", "Delivery methods (SAFe, Scrum, PRINCE2)") are now recognised.
- Role types: Delivery Manager, Agile Delivery Lead / Manager, Programme / Project Manager, Technical Project Manager, Enterprise Delivery Lead, Enterprise Agile Coach, Agile Coach / RTE / Scrum Master, Transformation / Change Lead. Sectors: public sector, defence and aerospace, manufacturing and engineering, banking and payments, insurance, energy and utilities, media and telecoms, betting and gaming.
