export const MAX_SUBJECT_LENGTH = 300;
export function normalizeSubject(value) {
  if(typeof value!=='string' || /[\u0000-\u001f\u007f]/.test(value) || !value.trim() || value.trim().length>MAX_SUBJECT_LENGTH) {
    const error=new Error('The application needs a valid single-line subject of at most 300 characters.');
    error.code='SUBJECT_INVALID';error.statusCode=400;throw error;
  }
  return value.trim();
}
export function currentReviewSubject(review={}) {
  // A reply in the recruiter's Gmail thread: the application subject is their subject with "Re: ", never changed.
  if(review.recruiterReplySubject) return normalizeSubject(review.recruiterReplySubject);
  if(Object.hasOwn(review,'currentDraftSubject') && review.currentDraftSubject!==undefined) return normalizeSubject(review.currentDraftSubject);
  const raw=String(review.prepared?.coverLetter?.subject || '');
  const candidate=()=>normalizeSubject(String(review.candidateDisplayName || review.prepared?.candidateProfile?.displayName || process.env.CANDIDATE_DISPLAY_NAME || 'Vijay DAFAL'));
  if(/\|\s*Candidate\s*$/i.test(raw)) return normalizeSubject(raw.replace(/\|\s*Candidate\s*$/i,()=>`| ${candidate()}`));
  if(raw.trim() && !/^\s*Candidate\s*$/i.test(raw))return normalizeSubject(raw);
  const title=String(review.formData?.jobTitle || review.prepared?.jobDescription?.role || '').trim();
  const reference=String(review.formData?.jobReference || '').trim();
  return normalizeSubject(`Application${title?' for '+title:''}${reference?' (Ref: '+reference+')':''} | ${candidate()}`);
}
export function queueSnapshotSubject(review,submittedSubject) {
  return submittedSubject===undefined||review?.recruiterReplySubject?currentReviewSubject(review):normalizeSubject(submittedSubject);
}
export function reviewWithSavedSubject(review,subject) {
  if(review?.recruiterReplySubject){const error=new Error('This application replies in the recruiter’s Gmail thread, so it keeps their subject.');error.code='SUBJECT_LOCKED';error.statusCode=409;throw error;}
  return {...review,currentDraftSubject:normalizeSubject(subject)};
}

// A reply in the recruiter's own Gmail thread keeps their subject with one "Re: " in front (Gmail threads on it).
export function replySubject(original) {
  const base = String(original || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return normalizeSubject((/^re:/i.test(base) ? base : ('Re: ' + base).trim()).slice(0, MAX_SUBJECT_LENGTH));
}
