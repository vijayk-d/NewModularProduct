import test from 'node:test';
import assert from 'node:assert/strict';
import {AUTOMATION_STEPS, stepsFor, startRun, isLive, completeStep, stopRun, pauseRun, continueRun, skipStep, costAllowed, chooseCvs, contactsSettled, RUN_MAX_AGE_MS} from '../../src/domain/workflow/automation-run.js';

test('a run walks the agreed steps in order and is complete once every email is a Gmail draft, never sending', () => {
  assert.deepEqual(stepsFor(startRun({maxUsd: 0})).map(s => s.id), ['prepare', 'generate', 'repeat', 'contacts', 'scenarios', 'polish', 'apply', 'keywords', 'save', 'queue', 'draft', 'review']);
  assert.ok(!AUTOMATION_STEPS.some(s => /tailor/i.test(s.label)), 'no tailored CV step');
  assert.match(AUTOMATION_STEPS.at(-1).label, /^Complete: every email is a Gmail draft \(nothing is sent\)$/);
  let run = startRun({jobImportId: 'j1', maxUsd: '0.10', now: 0});
  for (const s of AUTOMATION_STEPS.slice(0, -1)) run = completeStep(run, s.id, {now: 1});
  assert.equal(run.step, 'review'); assert.equal(run.status, 'finished');
  assert.equal(completeStep(startRun({maxUsd: 0, now: 0}), 'polish').step, 'prepare', 'only the current step can complete');
});

test('the spending limit is checked before a paid step and counts what was already estimated', () => {
  assert.throws(() => startRun({maxUsd: 'x'}), /spending limit/);
  assert.throws(() => startRun({maxUsd: 9}), /spending limit/);
  let run = startRun({maxUsd: 0.05, now: 0});
  assert.equal(costAllowed(run, 0.04).ok, true);
  assert.match(costAllowed(run, 0.06).reason, /above what is left/);
  assert.match(costAllowed(run, undefined).reason, /could not be read/);
  run = {...run, step: 'polish'}; run = completeStep(run, 'polish', {spentUsd: 0.04});
  assert.equal(run.spentUsd, 0.04);
  assert.equal(costAllowed(run, 0.02).ok, false);
});

test('stop keeps the step; continue resumes it; a skip moves on with a note for review', () => {
  let run = startRun({maxUsd: 0.1, now: 0});
  run = stopRun(run, 'Needs you.', {now: 5});
  assert.deepEqual([run.status, run.step, run.message], ['stopped', 'prepare', 'Needs you.']);
  run = continueRun(run, {now: 6});
  assert.deepEqual([run.status, run.message], ['running', '']);
  run = skipStep(run, 'prepare', 'Nothing to tick.');
  assert.deepEqual([run.step, run.warnings], ['generate', ['Nothing to tick.']]);
  assert.equal(isLive(run, 10), true);
  assert.equal(isLive(run, RUN_MAX_AGE_MS + 1), false, 'an old run is never resumed');
  assert.equal(isLive({...run, status: 'finished'}, 10), false);
});

test('the evidence CV is the one whose best statements match the advert most; close ones are ticked too', () => {
  const c = chooseCvs([{roleCode: 'PM', relevance: [3, 2, 1]}, {roleCode: 'ADL', relevance: [4, 4, 2]}, {roleCode: 'SM', relevance: [4, 3, 1]}, {roleCode: 'BA', relevance: [1]}]);
  assert.equal(c.evidenceCv, 'ADL');
  assert.deepEqual(c.roleCodes, ['ADL', 'SM']);
  assert.deepEqual(chooseCvs([{roleCode: 'PM', relevance: [0, 0]}]).roleCodes, [], 'no match chooses nothing');
  assert.equal(chooseCvs([{roleCode: 'PM', relevance: Array(20).fill(1)}]).ranked[0].score, 12, 'only the best twelve count');
});

test('contacts are settled once the count holds steady, or after the wait', () => {
  assert.deepEqual(contactsSettled([0, 0, 0], 0, 10), {settled: false, timedOut: false}, 'nothing yet: keep waiting');
  assert.deepEqual(contactsSettled([0, 4, 7, 7, 7], 0, 30000), {settled: true, timedOut: false});
  assert.deepEqual(contactsSettled([0, 0], 0, 120000), {settled: true, timedOut: true});
  assert.deepEqual(contactsSettled([3, 3, 3, 3], 0, 30000), {settled: false, timedOut: false}, 'contacts already linked do not end the wait');
  assert.deepEqual(contactsSettled([3, 5, 9, 9, 9], 0, 40000), {settled: true, timedOut: false});
});

test('the diagnostics log keeps the latest events, masks emails and reads as a plain report', async () => {
  const {logEvent, diagnosticsReport, LOG_LIMIT, redact} = await import('../../src/domain/workflow/automation-run.js');
  let run = startRun({maxUsd: 0.1, now: Date.UTC(2026, 11, 3, 10)});
  for (let i = 0; i < LOG_LIMIT + 5; i++) run = logEvent(run, {kind: 'info', text: 'event ' + i}, Date.UTC(2026, 11, 3, 10, 0, i));
  assert.equal(run.log.length, LOG_LIMIT);
  assert.equal(run.log[0].text, 'event 5');
  assert.equal(redact('Draft for sam.recruiter@agency.test failed'), 'Draft for [email] failed');
  run = logEvent(stopRun(run, 'Gmail drafts were not created: invalid_grant for me@example.test.'), {kind: 'stop', text: 'invalid_grant for me@example.test'});
  const report = diagnosticsReport(run, {page: '/applications/r1'});
  assert.match(report, /^JobApp automation diagnostics\nStatus: stopped · step: prepare/);
  assert.match(report, /\[prepare\] stop: invalid_grant for \[email\]/);
  assert.ok(!report.includes('@example.test'), 'no email address in the report');
  assert.equal(diagnosticsReport(null), 'No automation run in this browser.');
});

test('a pause during a step holds: the step finishes, then the run waits before the next step', () => {
  let run = {...startRun({maxUsd: 0.1, now: 0}), step: 'polish', done: ['prepare', 'generate', 'repeat', 'contacts', 'scenarios']};
  run = pauseRun(run, {now: 5});
  assert.deepEqual([run.status, run.pausedByYou, run.step], ['stopped', true, 'polish']);
  assert.ok(run.message.startsWith('Paused by you. Polish cover letter (paid) finishes first'), run.message);
  run = completeStep(run, 'polish', {now: 6, spentUsd: 0.02});
  assert.deepEqual([run.status, run.step, run.pausedByYou, run.spentUsd], ['stopped', 'apply', true, 0.02]);
  assert.equal(run.message, 'Paused by you after Polish cover letter (paid). Make your changes, then Continue automation.');
  run = continueRun(run, {now: 7});
  assert.deepEqual([run.status, run.step, run.pausedByYou], ['running', 'apply', false]);
  assert.equal(completeStep(run, 'apply', {now: 8}).status, 'running', 'without a pause the run carries on');
});

test("a step's own question replaces a pause, and the last step still finishes the run", () => {
  let run = pauseRun({...startRun({maxUsd: 0.1, now: 0}), step: 'draft'}, {now: 1});
  assert.equal(stopRun(run, 'Your decision is needed.').pausedByYou, false);
  run = completeStep(run, 'draft', {now: 2});
  assert.deepEqual([run.status, run.step, run.pausedByYou], ['finished', 'review', false]);
  assert.equal(pauseRun(stopRun(startRun({maxUsd: 0, now: 0}), 'Needs you.')).pausedByYou, false, 'only a running run pauses');
});

test('the draft step counts rows still to draft, drafted and sent, as the queue Draft button does', async () => {
  const {queueDraftState} = await import('../../src/domain/workflow/automation-run.js');
  assert.deepEqual(queueDraftState([{status: 'new'}, {status: 'draft_failed', safeToRetry: true}, {status: 'draft_failed'}, {status: 'drafted'}, {status: 'sent'}, null]), {toDraft: 2, drafted: 1, sent: 1});
  assert.deepEqual(queueDraftState(undefined), {toDraft: 0, drafted: 0, sent: 0});
});

test('only the run’s own pages show the full panel and do its steps', async () => {
  const {isRunPage} = await import('../../src/domain/workflow/automation-run.js');
  const fresh = startRun({jobImportId: 'j1', maxUsd: 0.1, now: 1});
  assert.equal(isRunPage(fresh, {jobImportId: 'j1'}), true, 'the form it started on');
  assert.equal(isRunPage(fresh, {jobImportId: 'j2'}), false, 'a form with another advert');
  assert.equal(isRunPage(fresh, {}), true, 'its own form after a reload (the advert field is empty again)');
  assert.equal(isRunPage(fresh, {reviewId: 'r9'}), false, 'an application page before Generate was pressed');
  const submitted = {...fresh, generateSubmittedAt: 2};
  assert.equal(isRunPage(submitted, {reviewId: 'r1'}), true, 'the application page Generate loads');
  assert.equal(isRunPage(submitted, {}), true, 'back on the form after a refused Generate');
  const linked = {...submitted, reviewId: 'r1'};
  assert.equal(isRunPage(linked, {reviewId: 'r1'}), true);
  assert.equal(isRunPage(linked, {reviewId: 'r2'}), false, 'another application');
  assert.equal(isRunPage(linked, {jobImportId: 'j1'}), false, 'the form once the application exists');
  assert.equal(isRunPage(null, {reviewId: 'r1'}), false);
});

test('with the background send queue on, the run ends at Approve for sending; your Queue for sending click completes it', () => {
  // A run started before background drafting (sendQueue without draftQueue) keeps the Approve step.
  const on = {...startRun({maxUsd: 0, sendQueue: true, now: 0}), draftQueue: undefined};
  assert.deepEqual(stepsFor(on).map(s => s.id).slice(-3), ['draft', 'approve', 'review']);
  assert.equal(stepsFor({...on, sendQueue: undefined}).some(s => s.id === 'approve'), false, 'older runs are unchanged');
  let run = on;
  for (const s of stepsFor(on).slice(0, -2)) run = completeStep(run, s.id, {now: 1});
  assert.deepEqual([run.step, run.status], ['approve', 'running'], 'after the drafts comes the Approve step');
  run = stopRun(run, 'Your decision is needed', {now: 2});
  assert.equal(run.status, 'stopped');
  run = completeStep(run, 'approve', {now: 3, queued: 4});
  assert.deepEqual([run.step, run.status, run.queued], ['review', 'finished', 4]);
  const off = completeStep({...startRun({maxUsd: 0, now: 0}), step: 'draft'}, 'draft', {now: 1});
  assert.deepEqual([off.step, off.status, off.queued], ['review', 'finished', undefined], 'queue off: unchanged');
});

test('a run started with the send queue on queues its drafts and finishes after the drafts step, with no Approve step', () => {
  const run = startRun({maxUsd: 0, sendQueue: true, now: 0});
  assert.deepEqual([run.sendQueue, run.draftQueue], [true, true]);
  assert.deepEqual(stepsFor(run).map(s => s.id).slice(-2), ['draft', 'review']);
  const end = completeStep({...run, step: 'draft'}, 'draft', {now: 1, draftsQueued: 3});
  assert.deepEqual([end.step, end.status, end.draftsQueued], ['review', 'finished', 3]);
  assert.equal(startRun({maxUsd: 0, now: 0}).draftQueue, false, 'queue off: drafts are made on the page as before');
});
