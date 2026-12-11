// Pure rule for the saved applications list: has this application left JobApp yet?
// Complete when any one of these is recorded for the saved application:
//  - an outcome (for example applied, interview, rejected),
//  - the application pack exported (downloaded or saved to the folder),
//  - a Gmail draft created or an email sent for one of its outreach messages.
// Otherwise it is in progress. The rule reads only data JobApp already stores.

export const COMPLETION_RULE = 'Complete when an outcome is recorded, the application pack is exported (downloaded or saved to the folder), or a Gmail draft or email exists for it. Otherwise in progress.';

const MAIL_DONE = new Set(['drafted', 'sent']);

export function applicationCompletion({outcome = null, exported = false, mailStatuses = []} = {}) {
  const reasons = [];
  if (outcome) reasons.push('outcome recorded');
  if (exported) reasons.push('application pack exported');
  const statuses = Array.isArray(mailStatuses) ? mailStatuses : [];
  if (statuses.includes('sent')) reasons.push('email sent');
  else if (statuses.some(s => MAIL_DONE.has(s))) reasons.push('Gmail draft created');
  if (reasons.length) return {status: 'complete', label: 'Complete', reason: 'Complete: ' + reasons.join(', ') + '.'};
  return {status: 'in_progress', label: 'In progress', reason: 'In progress: no outcome, pack export, Gmail draft or sent email recorded yet.'};
}
