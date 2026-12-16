# Imported adverts: Parked status (design note)

Status: confirmed by Vijay on 16 December 2026 and built as proposed (optional note included).

## Purpose
A parked advert is neither removed nor sent. It is kept for later, for example to apply through the organisation's career portal. Parking is an owner mark, like **Mark selected advert complete**.

## How it works today
- The Imported adverts box is built in `src/interfaces/http/job-import-controls.js`. It has status filters (New, Prepared not sent, Needs attention, Complete, All, Removed), **Remove selected advert from list** and **Mark selected advert complete**.
- Statuses are derived in `src/application/advert-workflow-status.js` from saved reviews, sends and portal exports. Owner marks are layered on top: `markedComplete`, then the Removed set.
- The marks live in their own small files next to `job-imports-v1.db`: `-hidden.db` (Removed) and `-completed.db` (Complete). They are written by `src/infrastructure/applications/sqlite-job-import-store.js`, exposed by the service in `src/application/linkedin-job-import.js` and handled at `/api/job-imports/hide` and `/complete` in `job-import-http.js`.

## Proposal
1. **Storage.** A new file `job-imports-v1-parked.db` with the table `job_import_parked(job_id TEXT PRIMARY KEY, parked_at TEXT NOT NULL, note TEXT NOT NULL DEFAULT '')`. It goes under `additiveStores` in `tools/deploy/storage-contract.json` (version stays 1). No existing table changes. Ship already backs up any new `.db` file in the state folder.
2. **Status.** A new workflow status `parked`, labelled "Parked — kept for later", in a neutral grey. The order of precedence is:
   - Removed wins.
   - Then Complete: a confirmed send, a portal pack export, or marked complete by you.
   - Then Parked.
   - Then the derived status (New, Prepared not sent, Needs attention).

   So if you later send or export a parked advert, it shows as Complete. A parked advert never shows as Needs attention, so the 14-day idle warning does not fire for it.
3. **List.** A new filter, **Parked**. Parked adverts do not appear under the default **Needs attention** filter, nor under New or Prepared. **All** includes them. The counts line gains "Parked: n".
4. **Action.** A new button, **Park selected advert**. When the advert is already parked, the button reads **Unpark selected advert**. It asks for confirmation each time and records nothing else. It is hidden under the Removed filter.
5. **Note (optional).** When you park an advert, a prompt asks for an optional note of up to 500 characters, such as the career-portal link or a closing date. The note appears in the status detail line. It is plain text: the app shows it but never opens or fetches the link.
6. **Re-import.** Sending the same advert again from LinkedIn Reader, or re-saving it with changes, brings a Removed advert back (as it does today) but does not unpark it. Parking is your choice, so it stays until you unpark it.
7. **Toggle.** None. This is an owner action like Mark complete, and it changes nothing unless you press it.

## Files
- Change: `advert-workflow-status.js`, `linkedin-job-import.js`, `sqlite-job-import-store.js`, `job-import-http.js`, `job-import-controls.js`, `storage-contract.json`.
- Tests: a new `tests/application/advert-parked.test.js` (service, store, status precedence, list filter, HTTP) and a new `tests/ui/advert-parked.spec.js` (park with a note, filter, unpark).
- Not changed: the application (review) page bar, and the frozen files.

## Questions for Vijay
1. Should parked adverts be hidden from the default list, with a **Parked** filter to show them? (Proposed: yes.)
2. Can a parked advert be unparked? (Proposed: yes, with the same button.)
3. Should a note be recorded when parking? (Proposed: an optional free-text note, which can hold the career-portal link. The alternative is no note.)
4. Should a parked advert that you later send or export show as Complete? (Proposed: yes.)
