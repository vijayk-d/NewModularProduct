// The outreach email to a recruiter whose emailed advert was picked from Gmail is a reply in their own thread:
// "Re: <their subject>", In-Reply-To/References, and only for that recruiter. Fakes only: no Gmail, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeWebImport, normalizeGmailThread} from '../../src/application/web-advert-import.js';
import {createGmailAdvertPicker} from '../../src/application/recruiter-email-advert.js';
import {recruiterEmailThread, replyThreadForRecipient} from '../../src/application/recruiter-email-thread.js';
import {replySubject} from '../../src/application/review-subject.js';
import {createOutreachQueueService} from '../../src/application/outreach-queue-service.js';
import {prepareDraftSnapshot} from '../../src/application/outreach-message-snapshot.js';
import {draftSnapshotFingerprint} from '../../src/application/gmail-draft-state-ledger.js';

const ME = 'me@example.test', SAM = 'sam@agency.test';
const THREAD = {threadId: 'thread1', messageId: 'm1', rfcMessageId: '<m1@agency.test>', references: '<m0@agency.test> <m1@agency.test>', subject: 'Delivery Lead - London'};
const TEXT = 'Role: Delivery Lead\nLocation: London\n\nThe role leads three agile teams delivering a claims platform with product owners.\n\nKind regards,\nSam Recruiter';
const advert = (extra = {}) => normalizeWebImport({channel: 'recruiter-email', recruiterName: 'Sam Recruiter', recruiterEmail: SAM, agencyName: 'Example Talent',
  jobTitle: 'Delivery Lead', jobDescriptionText: TEXT, gmailThread: THREAD, ...extra});

test('replies keep the recruiter subject with one Re:', () => {
  assert.equal(replySubject('Delivery Lead - London'), 'Re: Delivery Lead - London');
  assert.equal(replySubject('RE: Delivery Lead'), 'RE: Delivery Lead');
  assert.equal(replySubject(''), 'Re:');
});

test('the advert keeps the Gmail thread only when it is well formed', () => {
  assert.deepEqual(advert().gmailThread, THREAD);
  assert.equal('gmailThread' in advert({gmailThread: undefined}), false, 'pasted by hand: a new email, as before');
  for (const bad of [{...THREAD, threadId: '../x'}, {...THREAD, rfcMessageId: 'm1@agency.test'}, {...THREAD, references: '<m0@agency.test>'}, {...THREAD, subject: 'a\nb'}, 'thread1'])
    assert.throws(() => advert({gmailThread: bad}), /Gmail thread details are invalid/);
  assert.equal(normalizeGmailThread(null), null);
});

test('the picker returns the thread to reply in, built from the recruiter message headers', async () => {
  const read = message => createGmailAdvertPicker({mailbox: ME, listThreads: async () => ({ok: true, mailbox: ME, threads: []}),
    readThread: async () => ({ok: true, mailbox: ME, messages: [{messageId: 'm1', fromName: 'Sam Recruiter', fromAddress: SAM, subject: 'Delivery Lead - London', text: TEXT, ...message}]})}).read({fromAddress: SAM, threadId: 'thread1'});
  const r = await read({rfcMessageId: '<m1@agency.test>', references: '<m0@agency.test>'});
  assert.deepEqual(r.gmailThread, THREAD);
  assert.match(r.found.find(f => f.label === 'Outreach email').value, /A reply in this Gmail thread, subject "Re: Delivery Lead - London"/);
  const none = await read({rfcMessageId: ''});
  assert.equal(none.gmailThread, null);
  assert.match(none.found.find(f => f.label === 'Outreach email').value, /A new email/);
});

const review = {formData: {jobImportId: 'web-import-1', jobImportRevision: '1', jobAdvertLink: advert().jobAdvertLink, jobTitle: 'Delivery Lead', organisationName: 'Example Talent'},
  prepared: {coverLetter: {subject: 'Application for Delivery Lead | Vijay DAFAL'}}};
const imports = {get: (id, rev) => id === 'web-import-1' && String(rev) === '1' ? {...advert(), importId: id, revision: 1} : undefined};

test('the thread is found from the application only for the same picked advert', () => {
  const thread = recruiterEmailThread(review, imports);
  assert.deepEqual(thread, {...THREAD, recipient: SAM});
  assert.equal(recruiterEmailThread({formData: {...review.formData, jobAdvertLink: 'https://example.test/other'}}, imports), null);
  assert.equal(recruiterEmailThread({formData: {}}, imports), null);
  assert.equal(recruiterEmailThread(review, {get: () => ({...advert({gmailThread: undefined})})}), null);
  assert.equal(replyThreadForRecipient(thread, 'someone@else.test'), null);
});

test('only the recruiter row is queued as a reply in their thread; other contacts get the application email', async () => {
  const contacts = [{id: 'c1', fullName: 'Sam Recruiter', selectedEmail: SAM, emailCandidates: [SAM]}, {id: 'c2', fullName: 'Ada Lead', selectedEmail: 'ada@client.test', emailCandidates: ['ada@client.test']}];
  let queued;
  const service = createOutreachQueueService({repository: {addMany: items => (queued = items, {added: items.length})}, contactStore: {listByReview: async () => contacts},
    getReview: () => review, emailThreadFor: r => recruiterEmailThread(r, imports)});
  await service.add({reviewId: 'r1', recipients: [{contactId: 'c1', email: SAM}, {contactId: 'c2', email: 'ada@client.test'}], bodyPlainText: 'Dear Sam,\n\nThank you.\n\nWarm regards,\nVijay DAFAL', subject: 'Typed subject'});
  const [sam, ada] = queued;
  assert.equal(sam.subject, 'Re: Delivery Lead - London', 'the recruiter keeps their subject, whatever was typed');
  assert.deepEqual(sam.replyThread, {threadId: 'thread1', messageId: 'm1', inReplyTo: '<m1@agency.test>', references: '<m0@agency.test> <m1@agency.test>', subject: 'Re: Delivery Lead - London'});
  assert.equal(ada.subject, 'Typed subject');
  assert.equal('replyThread' in ada, false);

  const draft = prepareDraftSnapshot({...sam, id: 'q1', status: 'new'});
  assert.deepEqual(draft.reply, {threadId: 'thread1', inReplyTo: '<m1@agency.test>', references: '<m0@agency.test> <m1@agency.test>'});
  assert.equal(draft.subject, 'Re: Delivery Lead - London');
  assert.equal('reply' in prepareDraftSnapshot({...ada, id: 'q2', status: 'new'}), false);
  assert.notEqual(draftSnapshotFingerprint(sam), draftSnapshotFingerprint({...sam, replyThread: undefined}));
  assert.equal(draftSnapshotFingerprint(ada), draftSnapshotFingerprint({...ada}), 'new emails keep the same fingerprint as before');
});

// The application itself uses the reply subject, so the page, the saved application and the Gmail draft match.
test('the application subject is the recruiter reply subject and cannot be changed', async () => {
  const {withRecruiterReplySubject} = await import('../../src/application/recruiter-email-thread.js');
  const {currentReviewSubject, queueSnapshotSubject, reviewWithSavedSubject} = await import('../../src/application/review-subject.js');
  const threaded = withRecruiterReplySubject({...review, currentDraftSubject: 'Application for Delivery Lead | LinkedIn | Vijay DAFAL'}, imports);
  assert.equal(threaded.recruiterReplySubject, 'Re: Delivery Lead - London');
  assert.equal(currentReviewSubject(threaded), 'Re: Delivery Lead - London');
  assert.equal(queueSnapshotSubject(threaded, 'Typed subject'), 'Re: Delivery Lead - London');
  assert.throws(() => reviewWithSavedSubject(threaded, 'Other'), e => e.code === 'SUBJECT_LOCKED');
  const plain = withRecruiterReplySubject({formData: {jobTitle: 'Delivery Lead'}}, imports);
  assert.equal(plain.recruiterReplySubject, undefined, 'any other application keeps its own editable subject');
  assert.equal(reviewWithSavedSubject(plain, 'Mine').currentDraftSubject, 'Mine');
});

test('the review page shows the reply subject read-only, without a Save subject button', async () => {
  const {renderApplicationReview} = await import('../../src/interfaces/http/rendering.js');
  const locked = renderApplicationReview({formData: {jobTitle: 'Delivery Lead'}, prepared: {coverLetter: {subject: 'S', plainText: 'Body'}}, reviewId: 'r',
    currentDraftSubject: 'Re: Delivery Lead - London', subjectLockedReason: 'This is a reply in the recruiter’s Gmail thread, so it keeps their subject. Gmail shows the same subject.'});
  assert.match(locked, /id="current-cover-letter-subject"[^>]*readonly[^>]*>Re: Delivery Lead - London</);
  assert.doesNotMatch(locked, /id="save-current-subject"/);
  assert.match(locked, /keeps their subject/);
  const open = renderApplicationReview({formData: {jobTitle: 'Delivery Lead'}, prepared: {coverLetter: {subject: 'S', plainText: 'Body'}}, reviewId: 'r'});
  assert.match(open, /id="save-current-subject"/);
  assert.doesNotMatch(open, /data-subject-locked/);
});
