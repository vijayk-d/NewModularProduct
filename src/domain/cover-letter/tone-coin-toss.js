// Tone advisor, phase 4: an optional coin toss between two tones you have already judged equally fine, for a role that is
// not a priority. A fixed 50/50 draw, once per application (no second toss), so tone results can be compared fairly.
// Advice only: the draw is shown to you, and you set the Letter tone yourself.
import {TONE_IDS} from './tone-advisor.js';

const fail = message => { throw Object.assign(new Error(message), {statusCode: 400, code: 'TONE_TOSS_INVALID'}); };

export function validateCoinToss({tones, notPriority} = {}) {
  if (notPriority !== true) fail('Confirm that this role is not a priority and that both tones are fine.');
  const list = Array.isArray(tones) ? tones.map(String) : [];
  if (list.length !== 2 || !list.every(t => TONE_IDS.includes(t))) fail('Choose two letter tones.');
  if (list[0] === list[1]) fail('Choose two different tones.');
  return [...list].sort();
}

// random: a number in [0, 1). The tones are sorted first, so the order you picked them in does not matter.
export function drawTone(tones, random) {
  const r = Number(random);
  if (!(r >= 0 && r < 1)) throw new Error('A random number in [0, 1) is required.');
  return tones[r < 0.5 ? 0 : 1];
}
