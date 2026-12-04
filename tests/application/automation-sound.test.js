import test from 'node:test';
import assert from 'node:assert/strict';
import {completionCue, createSoundCues, readSoundChoice, saveSoundChoice, SOUND_KEY} from '../../src/interfaces/http/automation-sound.js';
import {createAutomation, RUN_KEY} from '../../src/interfaces/http/application-automation.js';
import {startRun, completeStep, stopRun} from '../../src/domain/workflow/automation-run.js';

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
