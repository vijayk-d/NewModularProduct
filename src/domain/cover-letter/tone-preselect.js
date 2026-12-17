// Tone advisor: the Letter tone starts on the suggested tone until the application has a tone of its own.
// Pure rules, no I/O. A tone saved on the application (by your polish or Automate's) always wins.
export const TONE_SET_BY_SUGGESTION = 'suggestion';

// storedTone: the application's saved Letter tone ('' or missing when it has never been polished).
export function preselectLetterTone(storedTone, advice) {
  const saved = String(storedTone || '').trim();
  if (saved) return {tone: saved, suggested: false};
  return advice?.primary ? {tone: advice.primary, suggested: true} : {tone: 'professional', suggested: false};
}

// How a polish's tone was set, for the tone decision log. Automate's pick and a suggestion you left as it was are not
// your choices, so Tone tuning does not learn from them. Changing the tone makes it your choice.
export function toneDecisionAction(setBy, chosenTone, advice) {
  if (setBy === 'automation') return 'polish-auto';
  if (setBy === TONE_SET_BY_SUGGESTION && advice?.primary && chosenTone === advice.primary) return 'polish-suggested';
  return 'polish';
}
export const NOT_YOUR_CHOICE = Object.freeze(['polish-auto', 'polish-suggested']);
