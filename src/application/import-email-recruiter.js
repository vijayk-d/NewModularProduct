// A recruiter's direct approach by email: the recruiter becomes a contact with the address you typed (shown as
// entered by you, not verified) and is linked to the application, so the letter can be queued to them.
// Reuses an existing contact with the same address; nothing is inferred and nothing is sent.
import {randomUUID} from 'node:crypto';
import {jobError} from './linkedin-job-import.js';

export async function importEmailRecruiter({record, contactStore, reviewId, now = () => Date.now()}) {
  if (!contactStore || !reviewId) throw jobError('Contact import unavailable.', 503);
  const email = String(record?.recruiter?.email || '').trim().toLowerCase(), fullName = String(record?.recruiter?.name || '').trim();
  if (record?.channel !== 'recruiter-email' || !email || !fullName) return {count: 0, contactIds: []};
  const same = c => String(c.selectedEmail || '').toLowerCase() === email;
  let found = (await contactStore.listAll()).find(same);
  if (!found) {
    const parts = fullName.split(/\s+/), domain = email.split('@')[1], organisationId = 'recruiter-email:' + domain, at = now();
    const agency = String(record.advertiser?.name || '').trim();
    await contactStore.upsertMany({organisationId, incomingContacts: [{
      id: 'recruiter-email-' + randomUUID(), organisationId, fullName, firstName: parts[0], lastName: parts.slice(1).join(' '),
      role: agency ? 'Recruiter, ' + agency : 'Recruiter', linkedinUrl: '', selectedEmail: email, emailCandidates: [email],
      emailSource: 'manual', emailDomain: domain, verified: false, source: 'recruiter-email', sourceUrl: record.jobAdvertLink, sourceJobId: record.jobId,
      firstImportedAt: at, lastImportedAt: at, linkedApplicationReviewIds: []
    }]});
    found = (await contactStore.listAll()).find(same);
    if (!found) throw jobError('The recruiter contact could not be saved.', 503);
  }
  await contactStore.linkToReview({reviewId, contactIds: [found.id]});
  return {count: 1, contactIds: [found.id]};
}
