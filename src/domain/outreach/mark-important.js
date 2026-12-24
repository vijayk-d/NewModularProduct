// Mark as important (docs/mark-as-important-design.md): whether an application's emails carry the high-importance flag
// that Outlook shows as a red "!". Pure: no I/O.
import {contextMode} from '../cover-letter/advertiser-context.js';

// Ticked by default for recruitment agencies and unknown advertisers; not for a direct employer.
export function defaultImportant(relationship) {
  return relationship !== 'direct-employer';
}

function relationshipOf(formData) {
  try { return contextMode(formData || {}); } catch { return 'unknown'; }
}

// Your saved choice (formData.markAsImportant true or false), otherwise the default for the advertiser.
export function importanceState(formData = {}) {
  const relationship = relationshipOf(formData), chosen = typeof formData?.markAsImportant === 'boolean';
  return {relationship, chosen, important: chosen ? formData.markAsImportant : defaultImportant(relationship), byDefault: defaultImportant(relationship)};
}

export const isImportant = formData => importanceState(formData).important;
