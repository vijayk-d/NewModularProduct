import test from 'node:test';
import assert from 'node:assert/strict';
import {completionCue, sentCue, createSoundCues, readSoundChoice, saveSoundChoice, SOUND_KEY} from '../../src/interfaces/http/automation-sound.js';
import {createAutomation, RUN_KEY} from '../../src/interfaces/http/application-automation.js';
import {startRun, completeStep, stopRun, sendingSettled} from '../../src/domain/workflow/automation-run.js';

const memory = () => { const m = new Map(); return {getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k)}; };
const running = (step = 'contacts', done = []) => ({...startRun({maxUsd: 0.1, now: 1}), step, done});

test('a cue marks a completed step, the end of the run, or a stop that needs you', () => {
  const before = running('polish', ['prepare']);
  assert.deepEqual(completionCue(before, completeStep(before, 'polish')), {kind: 'step', step: 'polish', text: 'Cover letter polished.'});
  assert.equal(completionCue(running('apply'), completeStep(running('apply'), 'apply')).text, '', 'a minor step only chimes');
  const last = running('draft');
  assert.equal(completionCue(last, completeStep(last, 'draft')).kind, 'finished');
  assert.match(completionCue(last, completeStep(last, 'draft')).text, /Nothing has been sent/);
  assert.equal(completionCue(before, stopRun(before, 'The browser blocked some LinkedIn tabs.')).kind, 'stopped');
  assert.equal(completionCue(before, stopRun(before, 'Stopped by you. Everything done so far is kept.')), null, 'your own Stop is silent');
  assert.equal(completionCue(before, {...before, message: 'Waiting'}), null, 'progress messages are silent');
  assert.equal(completionCue(before, null), null);
});

function fakeWindow() {
  const tones = [], spoken = [];
  class Ctx {
    constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; }
    createOscillator() { return {frequency: {}, connect() {}, start: at => tones.push(at), stop() {}}; }
    createGain() { return {gain: {setValueAtTime() {}, exponentialRampToValueAtTime() {}}, connect() {}}; }
  }
  return {tones, spoken, win: {AudioContext: Ctx, SpeechSynthesisUtterance: class { constructor(t) { this.text = t; } }, speechSynthesis: {getVoices: () => [{lang: 'en-GB'}], speak: u => spoken.push(u)}}};
}

test('the sound choice decides chime, chime and voice, or nothing', () => {
  const storage = memory();
  assert.equal(readSoundChoice(storage), 'chime', 'chime by default');
  const {win, tones, spoken} = fakeWindow(), cues = createSoundCues(win, storage);
  assert.deepEqual(cues.play({kind: 'step', text: 'Application generated.'}), {chime: true, voice: false});
  saveSoundChoice(storage, 'voice');
  assert.deepEqual(cues.play({kind: 'finished', text: 'Automation finished.'}), {chime: true, voice: true});
  assert.equal(spoken[0].text, 'Automation finished.');
  assert.equal(spoken[0].lang, 'en-GB');
  saveSoundChoice(storage, 'off');
  assert.deepEqual(cues.play({kind: 'step', text: 'x'}), {chime: false, voice: false});
  assert.equal(tones.length, 3, 'one note for the step, two for the finish');
  storage.setItem(SOUND_KEY, 'loud'); assert.equal(readSoundChoice(storage), 'chime', 'unknown values fall back to chime');
});

test('without audio support nothing fails', () => {
  assert.deepEqual(createSoundCues({}, memory()).play({kind: 'step', text: 'x'}), {chime: false, voice: false});
  assert.deepEqual(createSoundCues(undefined, memory()).play({kind: 'stopped', text: 'x'}), {chime: false, voice: false});
});

test('automation plays a cue each time it saves a completed step', () => {
  class El { constructor() { this.style = {}; this.dataset = {}; } setAttribute() {} addEventListener() {} append() {} replaceChildren() {} remove() {} }
  const storage = memory(), played = [];
  const doc = {body: new El(), createElement: () => new El(), createTextNode: t => t, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
    defaultView: {localStorage: storage, location: {pathname: '/'}, navigator: {}}};
  const automation = createAutomation(doc, {now: () => 2, sound: {play: cue => played.push(cue)}});
  automation.write(running('generate', ['prepare']));
  automation.write(completeStep(automation.read(), 'generate'));
  assert.deepEqual(played.filter(Boolean).map(c => c.step), ['prepare', 'generate']);
  assert.ok(JSON.parse(storage.getItem(RUN_KEY)).done.includes('generate'));
});

test('the end of sending is announced with its counts, spoken even when only chimes are chosen', () => {
  assert.equal(sentCue({sent: 3}).text, 'Sending finished. 3 emails sent. Automation complete.');
  assert.equal(sentCue({sent: 1, uncertain: 1, notSent: 2}).text, 'Sending finished. 1 email sent, 1 uncertain, 2 not sent. Automation complete.');
  assert.equal(sentCue({}).text, 'Sending finished. No emails were confirmed sent. Automation complete.');
  const storage = memory(), {win, tones, spoken} = fakeWindow(), cues = createSoundCues(win, storage);
  assert.deepEqual(cues.play(sentCue({sent: 2})), {chime: true, voice: true});
  assert.equal(tones.length, 3, 'a three-note chime');
  assert.match(spoken[0].text, /2 emails sent/);
  saveSoundChoice(storage, 'off');
  assert.deepEqual(cues.play(sentCue({sent: 2})), {chime: false, voice: false});
});

test('sending the drafts of a finished run announces the result and ends the automation', () => {
  class El { constructor() { this.style = {}; this.dataset = {}; } setAttribute() {} addEventListener() {} append() {} replaceChildren() {} remove() {} }
  const storage = memory(), played = [], listeners = {};
  const doc = {body: new El(), createElement: () => new El(), createTextNode: t => t, getElementById: () => null, querySelector: s => (s === 'input[name="reviewId"]' ? {value: 'r1'} : null), querySelectorAll: () => [],
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); }, defaultView: {localStorage: storage, location: {pathname: '/'}, navigator: {}}};
  const send = detail => (listeners['nmp-emails-sent'] || []).forEach(fn => fn({detail}));
  const automation = createAutomation(doc, {now: () => 2, sound: {play: cue => played.push(cue)}});
  automation.attachSentAnnouncement(); automation.attachSentAnnouncement();
  assert.equal(listeners['nmp-emails-sent'].length, 1, 'listens once');
  automation.write({...running('queue'), reviewId: 'r1'});
  send({sent: 1});
  assert.ok(automation.read(), 'a run still working is not ended by a manual send');
  automation.write({...running('review'), status: 'finished', reviewId: 'r1'});
  played.length = 0;
  send({sent: 2, uncertain: 0, notSent: 0});
  assert.equal(played.filter(Boolean).length, 1);
  assert.equal(played.filter(Boolean)[0].kind, 'sent');
  assert.equal(automation.read(), null, 'the automation has ended');
  assert.equal(storage.getItem(RUN_KEY), null);
});

test('scheduling every selected email is announced as the end of the automation', () => {
  assert.equal(sentCue({scheduled: 3, source: 'schedule'}).text, 'Scheduling finished. 3 emails scheduled. Automation complete.');
  assert.equal(sentCue({scheduled: 1, uncertain: 1}).text, 'Scheduling finished. 1 email scheduled, 1 uncertain. Automation complete.');
});

test('the run is settled once a row is sent and none is still waiting to be drafted or sent', () => {
  assert.deepEqual(sendingSettled([{status: 'sent'}, {status: 'sent'}]), {settled: true, sent: 2, waiting: 0});
  assert.equal(sendingSettled([{status: 'sent'}, {status: 'drafted'}]).settled, false);
  assert.equal(sendingSettled([{status: 'drafted'}]).settled, false);
  assert.equal(sendingSettled([{status: 'sent'}, {status: 'draft_failed'}]).settled, true, 'a failed row is not waiting for you');
  assert.equal(sendingSettled(null).settled, false);
});

test('one email sent from its row, or emails sent elsewhere, end a finished run only when nothing is left to send', async () => {
  class El { constructor() { this.style = {}; this.dataset = {}; } setAttribute() {} addEventListener() {} append() {} replaceChildren() {} remove() {} }
  const storage = memory(), played = [], listeners = {}, winListeners = {}, urls = [];
  let queue = [{status: 'sent'}, {status: 'drafted'}];
  const doc = {body: new El(), createElement: () => new El(), createTextNode: t => t, getElementById: () => null, querySelector: s => (s === 'input[name="reviewId"]' ? {value: 'r1'} : null), querySelectorAll: () => [], visibilityState: 'visible',
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); }, defaultView: {localStorage: storage, location: {pathname: '/'}, navigator: {}, addEventListener: (type, fn) => { (winListeners[type] ||= []).push(fn); }}};
  const fetchImpl = async url => { urls.push(url); return {ok: true, json: async () => ({ok: true, items: queue})}; };
  const settle = () => new Promise(r => setTimeout(r, 0));
  const automation = createAutomation(doc, {now: () => 2, fetchImpl, sound: {play: cue => played.push(cue)}});
  automation.attachSentAnnouncement();
  automation.write({...running('review'), status: 'finished', reviewId: 'r1'});
  played.length = 0;
  (listeners['nmp-emails-sent'] || []).forEach(fn => fn({detail: {sent: 1, source: 'row'}}));
  await settle(); await settle();
  assert.equal(urls[0], '/api/outreach-queue?reviewId=r1');
  assert.ok(automation.read(), 'a draft is still waiting, so the run stays');
  queue = [{status: 'sent'}, {status: 'sent'}];
  (winListeners.focus || []).forEach(fn => fn());
  await settle(); await settle();
  assert.equal(automation.read(), null, 'everything sent (here, in another tab or on the standalone queue): the run ends');
  assert.equal(played.filter(Boolean).at(-1).text, 'Sending finished. 2 emails sent. Automation complete.');
  urls.length = 0;
  (listeners.visibilitychange || []).forEach(fn => fn());
  await settle();
  assert.equal(urls.length, 0, 'no run, no queue read');
});

test('a run waiting at the draft step ends when you send the emails yourself; a run on an earlier step does not', async () => {
  class El { constructor() { this.style = {}; this.dataset = {}; } setAttribute() {} addEventListener() {} append() {} replaceChildren() {} remove() {} }
  const storage = memory(), played = [], listeners = {};
  let queue = [{status: 'sent'}, {status: 'sent'}];
  const doc = {body: new El(), createElement: () => new El(), createTextNode: t => t, getElementById: () => null, querySelector: s => (s === 'input[name="reviewId"]' ? {value: 'r1'} : null), querySelectorAll: () => [], visibilityState: 'visible',
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); }, defaultView: {localStorage: storage, location: {pathname: '/'}, navigator: {}, addEventListener() {}}};
  const fetchImpl = async () => ({ok: true, json: async () => ({ok: true, items: queue})});
  const settle = () => new Promise(r => setTimeout(r, 0));
  const automation = createAutomation(doc, {now: () => 2, fetchImpl, sound: {play: cue => played.push(cue)}});
  const check = automation.attachSentAnnouncement();
  const send = detail => (listeners['nmp-emails-sent'] || []).forEach(fn => fn({detail}));
  automation.write({...stopRun({...running('draft'), reviewId: 'r1'}, 'Gmail drafts are still being created.'), reviewId: 'r1'});
  played.length = 0;
  send({sent: 22, uncertain: 0, notSent: 0, source: 'batch'});
  assert.equal(automation.read(), null, 'the Send batch ended the stopped run');
  assert.equal(played.filter(Boolean)[0].kind, 'sent');
  // Sent while the page was closed: the check on page load (or focus) ends it once nothing is left to send.
  automation.write({...stopRun({...running('draft'), reviewId: 'r1'}, 'The outreach queue is busy.'), reviewId: 'r1'});
  check(); await settle(); await settle();
  assert.equal(automation.read(), null);
  automation.write({...running('polish'), reviewId: 'r1'});
  send({sent: 1, source: 'batch'});
  assert.equal(automation.read()?.step, 'polish', 'a run before its drafts keeps going');
});
