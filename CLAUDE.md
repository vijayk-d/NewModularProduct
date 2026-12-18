# JobApp (NewModularProduct) - instructions for Claude Code

Repository: vijayk-d/NewModularProduct (private, default branch master). Pick up from the current state of master. Do not redesign what already works.

## Before any change
- Read only the files needed. For architecture context, read in this order:
  - NewModularProduct-Overall-Plan-Status.md (what exists and what is next);
  - NewModularProduct-Architecture.md;
  - docs/design-rules.md (binding);
  - docs/architecture-decisions.md.
- For any letter, reply or email wording, read docs/letter-formatting-rules.md first.
- Check recent merges on master (git log --merges --first-parent) for current behaviour.
- Confirm your understanding in 2-3 lines, list the files you will read or change, then deliver.
- For anything bigger than a fix, write a short design note (docs/<feature>-design.md) and ask Vijay to confirm it before building.

## Owner and working style
- Owner: Vijay, an Agile delivery / programme professional in the UK. JobApp is his personal job-application system.
- Keep cost minimal: short answers, task-scoped reading, no broad repo dumps. Use npm run test:changed while developing, not the full Playwright suite.
- Prefer complete replacement files over many small edits.
- Give one safe PowerShell block at a time:
  - start with $ErrorActionPreference='Stop';
  - check $LASTEXITCODE after every native command;
  - use git only (no gh CLI);
  - avoid here-strings; use plain string arrays.
- Use British English in user-facing text and letters. Error messages say how to fix the problem.
- Editing through Bash (sed, heredocs) mangles backslash escapes such as \n, \b and \s. Use the Edit or Write tool for code containing escapes, and run node --check after any scripted edit.

## Environments and release
- Development: D:\monorepo\NewModularProduct, port 3000.
- Production: D:\NewModularProduct-Production, port 3100. Never open or edit the production folder. If Vijay mentions a 3100 URL, do the work in development.
- Runtime: Node 26 (node:sqlite, ES modules), Python 3.13 workers. CI uses the same versions.
- CI: GitHub Actions (.github/workflows/ci.yml) on a Windows runner runs python tools/deploy/ci_verify.py, the full suite (about 3-4 minutes). Rerun a flaky Playwright navigation timeout once before changing code.
- Flow:
  1. Feature branch, push.
  2. Vijay replies "Merge"; Claude merges into master (see Delivering a change).
  3. CI green.
  4. Vijay stops development and ships with this exact block:

```powershell
$ErrorActionPreference='Stop'; Set-Location 'D:\monorepo\NewModularProduct'; git switch master; if ($LASTEXITCODE -ne 0) { throw 'git switch failed' }; git pull --ff-only origin master; if ($LASTEXITCODE -ne 0) { throw 'git pull failed' }; git log --oneline -1; if ($LASTEXITCODE -ne 0) { throw 'git log failed' }; cmd /c tools\deploy\ship.cmd; if ($LASTEXITCODE -ne 0) { throw 'Ship failed' }
```

## Non-negotiable rules
- Never send Gmail. Gmail access is read-only, except explicit drafts. Automation stops before Send emails.
- Never add automatic retries of external operations. Paid AI calls (Perplexity) show an estimate first when optional, respect a limit and make one call.
- Never overwrite production databases or change existing production schemas. New data goes in new files or tables, registered under additiveStores in tools/deploy/storage-contract.json (version stays 1).
- Keep CSV, DB, .env, CV files and personal data local. Never commit them, read them or paste them into chats. Read evidence only through tools/maintenance/export-evidence-library.mjs, and save it only through the app with Vijay's yes for each item.
- Git:
  - no "git add .", no reset --hard, no push --force;
  - stage explicit paths;
  - never rewrite history on master;
  - keep Vijay as author.
- The working tree contains many untracked local files (old installer kits, backups, zips, var/). Never stage or delete them unless asked.
- Letters must be evidence-led: never invent employers, metrics, sectors, clearance or public-sector claims that are not in the CV, scenario evidence or owner certifications.
- Scenario wording and agreed letter wording are owner data. Do not silently rewrite them.
- New feature toggles are off by default.
- The AI provider stays Perplexity (decision of 8 December 2026). Do not propose a migration unless Vijay asks.

## Architecture (hexagonal, functional core and imperative shell)
- src/domain: pure rules, imports nothing outside domain. Time, randomness and IDs are passed in.
- src/application: use cases, which depend on domain and ports (plain objects passed in). Never import infrastructure or interfaces.
- src/infrastructure: adapters (sqlite stores, documents, Perplexity, templates). One store file per feature.
- src/interfaces: http handlers (create<Feature>Handler) and page scripts. create-local-server.js only wires; run-local-server.js opens the real stores.
- src/config: runtime config, feature toggles, deployment runtime.
- python-worker, apps-script, tampermonkey, tools/deploy and tools/link-tracker: see the architecture document.
- Avoid monoliths (docs/design-rules.md):
  - a new feature gets its own folders under domain, application and infrastructure, plus <feature>-http.js and <feature>-client.js, like Job Scout;
  - files over 700 lines are frozen for new logic: create-local-server.js (wiring only), rendering.js and review-page.js;
  - split a file before it grows past 400 lines.
- Page scripts need nonce="__SCRIPT_NONCE__". Plain form POSTs arrive with Origin null outside development: accept null only with Sec-Fetch-Site: same-origin.
- Tests use fake adapters and make no network calls. Specs stub external pages with context.route.

## Tests
- Commands: npm start, npm test, npm run test:concise, npm run test:ui, npm run test:all. Playwright needs Node 24 or later (this PC and CI run Node 26).
- Test tiers (each runs every Node test, about 7 s): npm run test:smoke (main pages), npm run test:changed (risk-based: specs at risk from changes since origin/master), npm run test:full (every spec).
- Browser specs run with NMP_ENV=verification, like the ship.
- Use test:changed while developing. Ship delivers with risk-based browser tests (ship -Full for everything); CI runs the full regression on master.
- Tier rules are in tests/ui/test-tiers.json. Add specs for shared page code to its hubs map.

## Delivering a change
1. Make the smallest complete change on a branch (feat/..., fix/... or docs/...).
2. Add or adjust node:test tests, and Playwright specs if the UI changed.
3. Compare per-test results with master. Every test that passed before must still pass.
4. Commit explicit paths and push the branch. Update the plan-status document when a feature lands.
5. Final reply:
   - what changed (bullets);
   - any manual step;
   - one line each on assumptions and risks (data, schema, cost);
   - then "Reply merge when ready."
6. When Vijay replies "Merge":
   1. git fetch; detach at origin/master (a temporary worktree is fine);
   2. git merge --no-ff origin/<branch> -m "Merge <branch>: <summary>";
   3. check the tree matches the tested branch, or rerun the tests;
   4. git push origin HEAD:master;
   5. give the ship block above, and say that CI on master has not been checked yet.
   Never push to master without an explicit "Merge".
