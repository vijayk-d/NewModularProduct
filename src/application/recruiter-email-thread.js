// The recruiter's Gmail thread for an application made from a recruiter's emailed advert picked from Gmail, or null.
// The outreach email to that recruiter (and only to them) is then a reply in that thread with the "Re:" subject.
import {normalizeGmailThread} from './web-advert-import.js';
import {replySubject} from './review-subject.js';

export function recruiterEmailThread(review, jobImports) {
  const form = review?.formData || {};
  if (!form.jobImportId || typeof jobImports?.get !== 'function') return null;
  let record;
  try { record = jobImports.get(form.jobImportId, form.jobImportRevision); } catch { return null; }
  if (record?.channel !== 'recruiter-email' || !record.gmailThread || record.jobAdvertLink !== form.jobAdvertLink) return null;
  const recipient = String(record.recruiter?.email || '').trim().toLowerCase();
  if (!recipient) return null;
  try { return {...normalizeGmailThread(record.gmailThread), recipient}; } catch { return null; }
}

// What a queue item carries for the reply: the thread, the In-Reply-To/References values and the locked subject.
export function replyThreadForRecipient(thread, email) {
  if (!thread || String(email || '').trim().toLowerCase() !== thread.recipient) return null;
  return {threadId: thread.threadId, messageId: thread.messageId, inReplyTo: thread.rfcMessageId, references: thread.references, subject: replySubject(thread.subject)};
}

// The application itself then uses that reply subject ("Re: <their subject>"), so the page, the saved application
// and the Gmail draft all show the same subject. Reviews saved before this keep working: it is worked out on read.
export function withRecruiterReplySubject(review, jobImports) {
  if (!review || review.recruiterReplySubject) return review;
  const thread = recruiterEmailThread(review, jobImports);
  if (!thread) return review;
  try { return {...review, recruiterReplySubject: replySubject(thread.subject)}; } catch { return review; }
}
