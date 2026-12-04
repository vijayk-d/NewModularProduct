// Subtle audio cues while automation runs: a soft chime when a step completes, a two-note chime when the run
// finishes, and a lower note when it stops and needs you. "Chime and voice" also says what happened.
// Local only (Web Audio and the browser's speech), remembered in this browser. If the browser blocks audio
// (for example straight after a page load with no click), the cue is simply skipped.

export const SOUND_KEY = 'jobapp.automation.sound';
export const SOUND_CHOICES = Object.freeze([['chime', 'Chime'], ['voice', 'Chime and voice'], ['off', 'Off']]);

// Short spoken summaries of the major steps; steps not listed get only the chime.
const SPOKEN = Object.freeze({
  prepare: 'Role codes and evidence CV chosen.',
  generate: 'Application generated.',
  contacts: 'Contacts imported.',
  polish: 'Cover letter polished.',
  keywords: 'Keywords checked.',
  save: 'Letter saved.',
  queue: 'Contacts queued.',
  draft: 'Gmail drafts created.'
});

// What changed between two saved runs: a completed step, the end of the run, or a stop that needs you.
export function completionCue(before, after) {
  if (!after) return null;
  if (after.status === 'finished' && before?.status !== 'finished') return {kind: 'finished', text: 'Automation finished. Nothing has been sent. Please review the drafts.'};
  if (after.status === 'stopped' && before?.status === 'running') {
    if (/^Stopped by you/.test(after.message || '')) return null;
    return {kind: 'stopped', text: 'Automation stopped. It needs you.'};
  }
  const newly = (after.done || []).filter(id => !(before?.done || []).includes(id));
  if (!newly.length) return null;
  const id = newly.at(-1);
  return {kind: 'step', step: id, text: SPOKEN[id] || ''};
}

export function readSoundChoice(storage) {
  try { const v = storage?.getItem(SOUND_KEY); return SOUND_CHOICES.some(([c]) => c === v) ? v : 'chime'; } catch { return 'chime'; }
}
export function saveSoundChoice(storage, value) {
  try { storage?.setItem(SOUND_KEY, value); } catch {}
}

// Notes as [frequency Hz, start s, length s]: quiet sine tones with a soft fade, under half a second.
const NOTES = {step: [[880, 0, 0.18]], finished: [[660, 0, 0.18], [990, 0.16, 0.3]], stopped: [[440, 0, 0.3]]};

export function createSoundCues(win, storage, {choice = () => readSoundChoice(storage)} = {}) {
  let context = null;
  function chime(kind) {
    const Ctx = win?.AudioContext || win?.webkitAudioContext; if (!Ctx) return false;
    try {
      context ||= new Ctx();
      if (context.state === 'suspended') context.resume?.().catch?.(() => {});
      const start = context.currentTime;
      for (const [frequency, at, length] of NOTES[kind] || NOTES.step) {
        const osc = context.createOscillator(), gain = context.createGain();
        osc.type = 'sine'; osc.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, start + at);
        gain.gain.exponentialRampToValueAtTime(0.08, start + at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + at + length);
        osc.connect(gain); gain.connect(context.destination);
        osc.start(start + at); osc.stop(start + at + length + 0.02);
      }
      return true;
    } catch { return false; }
  }
  function speak(text) {
    const synth = win?.speechSynthesis, Utterance = win?.SpeechSynthesisUtterance;
    if (!text || !synth || !Utterance) return false;
    try {
      const u = new Utterance(text); u.lang = 'en-GB'; u.rate = 1; u.volume = 0.8;
      const voice = synth.getVoices?.().find(v => /^en-GB/i.test(v.lang)); if (voice) u.voice = voice;
      synth.speak(u); return true;
    } catch { return false; }
  }
  return {
    // Plays the cue for this change, if any, as the chosen setting allows. Returns what was played.
    play(cue) {
      const mode = choice();
      if (!cue || mode === 'off') return {chime: false, voice: false};
      return {chime: chime(cue.kind), voice: mode === 'voice' ? speak(cue.text) : false};
    }
  };
}
