// Plain-English reasons for a Gmail draft that "Apply latest letter to unsent messages" will not update.
// The Gmail draft-update worker answers with a code; the page shows what it means and how to fix it.
const REASONS = Object.freeze({
  GMAIL_DRAFT_DIFFERS_FROM_LOCAL_SNAPSHOT: 'The Gmail draft no longer matches the copy JobApp made (subject or letter text differ, for example after an edit in Gmail). Delete the draft in the Outreach queue and draft it again, or edit it in Gmail yourself.',
  GREETING_OR_SIGNOFF_CHANGED: 'The new letter does not start with "Dear <first name>," or does not end with your name, so it was not put into the draft. Check the letter\'s greeting and sign-off.',
  SIGNATURE_CHANGED: 'The Gmail signature in the draft would change. Check the draft in Gmail.',
  ORIGINAL_CV_CHANGED: 'The CV attached to the Gmail draft would change. Delete the draft and draft it again with the CV you want.',
  MAILBOX_MISMATCH: 'The draft belongs to a different Gmail account from the one JobApp is signed in to. Check GMAIL_FROM_ADDRESS, or draft it again.',
  DRAFT_NOT_VERIFIED: 'The Gmail draft could not be found (deleted or already sent). Check Gmail Sent, then refresh the Outreach queue.',
  DRAFT_ID_REQUIRED: 'JobApp has no Gmail draft recorded for this message. Draft it again from the Outreach queue.',
  NEW_BODY_IDENTITY: 'The recipient\'s first name or your name is missing, so the letter cannot be personalised. Check the contact\'s name.',
  NEW_BODY_INVALID: 'The new letter contains something a draft cannot hold (a {{placeholder}} or unsafe HTML). Check the letter.',
  NEW_SUBJECT_INVALID: 'The new subject is empty or too long. Check the subject.',
  THREADED_REPLY_SUBJECT_LOCKED: 'This draft is a reply in an existing thread, so its subject cannot change. Untick "update subject" and preview again.',
  DRAFT_UPDATE_PREFLIGHT_FAILED: 'Gmail could not be read for this draft (sign-in or connection). Check System check, then preview again.',
  DRAFT_UPDATE_DISABLED: 'Gmail draft updates are switched off or not configured.',
});

export function draftUpdateReason(code, detail = '') {
  const known = REASONS[code];
  if (known) return known + ' No update attempted.';
  const extra = String(detail || code || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  return 'Message or Gmail draft differs/failed verification' + (extra ? ` (${extra})` : '') + '. No update attempted.';
}
