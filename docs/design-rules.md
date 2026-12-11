# Design rules: keeping JobApp modular

**Status:** agreed working rules, 11 December 2026. They apply to every change from now on, whether Claude or anyone else makes it.
**Read with:** [architecture](../NewModularProduct-Architecture.md) and [architecture decisions](architecture-decisions.md).

The aim is simple: each new feature lands in its own small files, behind its own port, with its own data. No feature should need edits spread across a large shared file.

## 1. Layers (hexagonal: functional core, imperative shell)

| Layer | May import | Must not |
|---|---|---|
| `src/domain` | other domain files | read files, the network, the clock, `process.env` or a database; import application, infrastructure, interfaces or config |
| `src/application` | domain, other application files | construct adapters, import infrastructure or interfaces, render HTML |
| `src/infrastructure` | domain, application ports and types | hold business rules; call another feature's store directly |
| `src/interfaces` | everything above | hold business rules; decide scores, eligibility or wording |
| `src/config` | nothing feature-specific | contain feature logic |

- Time, randomness and IDs are passed in (`now`, `random`, `newId`), so tests are deterministic.
- A port is a plain object of functions that is passed into a use case, for example `{store, sources, reviewer, now}`. Tests pass fakes.
- **Existing violation to fix, not to copy:** `src/application/unsent-letter-update-service.js` imports from `src/interfaces/http/cover-letter-html.js`.

## 2. One feature, one set of files

A new feature called `<feature>` is laid out like Job Scout:

```
src/domain/<feature>/              pure rules (parse, score, decide)
src/application/<feature>/         use case(s): create<Feature>({ports}) returning plain methods
src/infrastructure/<feature>/      its store and any external adapter
src/interfaces/http/<feature>-http.js     create<Feature>Handler({...}) -> (req, res, url) => boolean
src/interfaces/http/<feature>-client.js   the page's browser script (nonce="__SCRIPT_NONCE__")
tests/domain/<feature>/, tests/application/<feature>/, tests/interfaces/<feature>-http.test.js
tests/ui/<feature>.spec.js         if it has a page
docs/<feature>-design.md           a short design note, agreed before building
```

- New use cases go in a folder under `src/application/<feature>/`, not as another flat file in `src/application/`.
- Adding a feature to `create-local-server.js` means **wiring only**: build the use case from its ports, create the handler, and add one line that dispatches to it. Aim for about 30 lines.
- The real stores, Gmail sources and timers are created in `run-local-server.js`, and only when the feature's toggle is on.

## 3. Size limits

| Size | Rule |
|---|---|
| up to 400 lines | normal |
| 400 to 700 lines | split it before adding more: take out a cohesive part (a renderer, a policy, a helper) into its own module |
| over 700 lines | frozen: no new logic. Changes are fixes, or moving code out |

Frozen today:
- `src/interfaces/http/create-local-server.js` (2,364 lines): wiring only.
- `src/interfaces/http/rendering.js` (2,246 lines): fixes only. New pages and new sections render in their own module.
- `src/interfaces/http/review-page.js` (962 lines): new review-page sections go in their own `*-controls.js` or `*-view.js` module.

When a change has to touch a frozen file, move the code it touches into a new module in the same change, if that is safe and covered by tests. Each such move should leave the frozen file smaller.

## 4. Data

- Each feature owns its own SQLite file (`<feature>-v1.db`) or JSON file in the state folder. Other features read it only through that feature's use case.
- Never change an existing production schema or table. New data goes in new files or new tables, and is registered under `additiveStores` in `tools/deploy/storage-contract.json`. The contract's `version` stays 1.
- Stores are created on first start and must open when the file is missing. A store that fails to open turns its feature off (the handler returns 503), not the whole app.
- No automatic migration, restore or overwrite of data.

## 5. External effects

- Each external effect (Gmail, Perplexity, Word, Cloudflare, Apps Script) sits behind a port and a feature toggle in `src/config/feature-toggles.js`. New toggles are off by default and list what they depend on (`requires`).
- No automatic retry of any external operation. A failure is recorded and shown, then it waits for the next manual action or the next scheduled day.
- Paid calls show an estimate first when they are optional, respect a per-run limit, and make one call.
- Gmail access is read-only unless the action is an explicit draft or send. Nothing sends email without a confirmed action. Automation stops before **Send emails**.
- Write routes check the origin. Plain form POSTs accept `Origin: null` only with `Sec-Fetch-Site: same-origin`. JSON routes also require a loopback connection.

## 6. Pages

- Pages are server-rendered HTML with one small client script. A filter or view state that should survive a reload goes in the URL (for example `?status=new`).
- Pages must fit a 390-pixel-wide phone screen without scrolling sideways. Each page's Playwright spec checks this.
- User-facing text is plain British English. Error messages say how to fix the problem.
- Shared navigation is in `app-shell.js`. A new page adds one menu link there.

## 7. Tests

- Every change adds or adjusts `node:test` tests. Every UI change adds or adjusts a Playwright spec.
- Tests use fake adapters, an in-memory SQLite database and no network. Specs stub external pages with `context.route`.
- While developing, run `npm run test:changed`. Before pushing, every test that passed on master must still pass.
- A new spec for shared page code goes in the `hubs` map in `tests/ui/test-tiers.json`, so the `changed` tier picks it up.
- Run new form-POST specs with `NMP_ENV=verification`.

## 8. Before building

For anything larger than a fix:

1. Write a short design note (`docs/<feature>-design.md`) covering the purpose, layers and files, data (which new store), external effects and their guards, toggles, tests and risks.
2. Ask Vijay to confirm it.
3. Then build on a `feat/` branch.

## 9. Clean-up backlog (do when touching the area)

1. Move the inline routes still in `create-local-server.js` into feature handlers.
2. Split `rendering.js` by page: applications, review and outreach.
3. Remove the application-to-interfaces import in `unsent-letter-update-service.js` by moving `cover-letter-html.js` rendering behind a port or into a shared module outside interfaces.
4. Group the flat `src/application` files into feature folders (outreach, gmail, cover-letter, evidence, contacts, insights), one folder per change.
5. Delete `src/interfaces/http/responses.js.current-backup` and superseded user scripts, with Vijay's agreement.
