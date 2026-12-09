// "Paste any advert": an advert from any job site (not LinkedIn) becomes a stored job import.
// Its ID is a hash of the normalised advert URL, so advert status works the same way as for LinkedIn adverts.
// Pure apart from hashing. No network calls: the owner pastes the advert text.
import {createHash, randomUUID} from 'node:crypto';
import {vacancyIdentity} from './vacancy-identity.js';

export const WEB_ADVERT_PREFIX = 'web-';
const WEB_ID = /^web-[a-f0-9]{16}$/;
const LINKEDIN_ID = /^\d{1,20}$/;
const reject = message => { throw Object.assign(new Error(message), {code: 'JOB_IMPORT_REJECTED', statusCode: 400}); };

export const isWebAdvertId = id => typeof id === 'string' && WEB_ID.test(id);
export const isAdvertId = id => typeof id === 'string' && (LINKEDIN_ID.test(id) || WEB_ID.test(id));
const isLinkedInHost = host => host === 'linkedin.com' || host.endsWith('.linkedin.com');

// Same normalisation as vacancy matching: lower-case host, no #fragment, no utm_/click IDs, sorted query.
export function canonicalAdvertUrl(value) {
  const url = vacancyIdentity({jobAdvertLink: String(value || '').trim()}).advertUrl;
  return url || '';
}

// Hash ID for a non-LinkedIn advert URL; '' for LinkedIn or an unusable URL.
export function webAdvertId(value) {
  const url = canonicalAdvertUrl(value);
  if (!url) return '';
  try { if (isLinkedInHost(new URL(url).hostname.replace(/^www\./, ''))) return ''; } catch { return ''; }
  return WEB_ADVERT_PREFIX + createHash('sha256').update(url).digest('hex').slice(0, 16);
}

function text(value, max, label, required = false) {
  if (value !== undefined && value !== null && typeof value !== 'string') reject(label + ' must be text.');
  const v = String(value ?? '').trim();
  if (/\0/.test(v) || v.length > max) reject(label + ' is too long.');
  if (required && !v) reject(label + ' is required.');
  return v;
}

// A direct approach by email from a recruitment agency: no advert page, only the recruiter and the job description.
// It gets a stable internal link on a reserved host (never a real site) so status tracking, repeat checks and the advert
// ID work as for any other advert. The letter never prints this link (see compose-outreach-letter.js).
export const RECRUITER_EMAIL_HOST = 'recruiter-email.invalid';
export function isRecruiterEmailAdvert(link) { try { return new URL(String(link || '')).hostname === RECRUITER_EMAIL_HOST; } catch { return false; } }
const EMAIL = /^[^\s@<>()",;:]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,63}$/;
// The recruiter's Gmail thread, when the advert was picked from Gmail: the outreach email to that recruiter is then a reply
// in this thread ("Re: <their subject>", In-Reply-To/References). references is the References header the reply will carry,
// ending with the recruiter message's own Message-ID. Returns null when absent; rejects anything malformed.
const THREAD_ID = /^[A-Za-z0-9]{1,40}$/, RFC_ID = /^<[^\s<>]{1,250}>$/;
export function normalizeGmailThread(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) reject('Gmail thread details are invalid.');
  const threadId = String(value.threadId || ''), messageId = String(value.messageId || ''), rfcMessageId = String(value.rfcMessageId || '').trim();
  const references = String(value.references || '').split(/\s+/).filter(Boolean), subject = String(value.subject ?? '');
  if (!THREAD_ID.test(threadId) || !THREAD_ID.test(messageId) || !RFC_ID.test(rfcMessageId) || !references.length || references.length > 40
    || references.some(r => !RFC_ID.test(r)) || references.at(-1) !== rfcMessageId || subject.length > 300 || /[\r\n]/.test(subject))
    reject('Gmail thread details are invalid.');
  return {threadId, messageId, rfcMessageId, references: references.join(' '), subject};
}

export function normalizeRecruiterEmailImport(input, {now = () => new Date(), id = randomUUID} = {}) {
  const allowed = ['channel', 'recruiterName', 'recruiterEmail', 'agencyName', 'endClient', 'jobTitle', 'jobDescriptionText', 'location', 'payText', 'jobReference', 'gmailThread'];
  if (Object.keys(input).some(k => !allowed.includes(k))) reject('Unsupported advert fields.');
  const recruiterName = text(input.recruiterName, 160, 'Recruiter name', true);
  if (/[\r\n<>@{}\/:]/.test(recruiterName)) reject('Recruiter name must be a person name.');
  const recruiterEmail = text(input.recruiterEmail, 254, 'Recruiter email', true).toLowerCase();
  if (!EMAIL.test(recruiterEmail)) reject('Enter the recruiter email address exactly as it appears in the email.');
  const agencyName = text(input.agencyName, 300, 'Agency');
  const endClient = text(input.endClient, 300, 'End client');
  const jobTitle = text(input.jobTitle, 300, 'Job title', true);
  const jobDescriptionText = text(input.jobDescriptionText, 48000, 'Job description', true);
  if (Buffer.byteLength(jobDescriptionText) > 48000) reject('Job description exceeds 48 KiB; it will not be truncated.');
  if (jobDescriptionText.length < 80) reject('Paste the whole job description from the email (at least 80 characters).');
  // Same recruiter and job title: the same advert (sending it again updates it rather than adding another).
  const key = createHash('sha256').update(recruiterEmail + '\n' + jobTitle.toLowerCase().replace(/\s+/g, ' ')).digest('hex').slice(0, 16);
  const jobAdvertLink = canonicalAdvertUrl('https://' + RECRUITER_EMAIL_HOST + '/advert/' + key), jobId = webAdvertId(jobAdvertLink);
  if (!jobAdvertLink || !jobId) reject('The emailed advert could not be stored.');
  // Rate or salary and the agency's reference, as the email gives them (for the outreach email later). Kept only when given,
  // so an advert saved before these fields existed keeps the same content hash.
  const payText = text(input.payText, 300, 'Rate or salary'), jobReference = text(input.jobReference, 80, 'Reference');
  if (/[\r\n<>{}]/.test(jobReference)) reject('Reference must be a single line.');
  const gmailThread = normalizeGmailThread(input.gmailThread);
  const extras = {...(payText ? {pay: {text: payText}} : {}), ...(jobReference ? {jobReference} : {}), ...(gmailThread ? {gmailThread} : {})};
  return {
    ...extras,
    schemaVersion: 1, source: 'web', channel: 'recruiter-email', requestId: id(), jobId, jobAdvertLink, sourceSite: 'Recruiter email',
    jobTitle, jobDescriptionText,
    advertiser: {name: agencyName, linkedinUrl: '', companyLinkedinUrl: ''},
    recruiter: {name: recruiterName, email: recruiterEmail},
    // Only what you typed: an empty end client means not disclosed, and nothing is guessed.
    endClient: {name: endClient, disclosed: Boolean(endClient)},
    stakeholderPageUrl: '',
    location: {text: text(input.location, 300, 'Location'), workplaceType: 'unknown', workingPatternText: ''},
    jobPosters: [],
    extraction: {readerVersion: 'email-v1', extractedAt: now().toISOString(), descriptionStatus: 'unknown'}
  };
}

export function normalizeWebImport(input, {now = () => new Date(), id = randomUUID} = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) reject('Advert details required.');
  if (input.channel === 'recruiter-email') return normalizeRecruiterEmailImport(input, {now, id});
  const allowed = ['jobAdvertLink', 'jobTitle', 'jobDescriptionText', 'advertiserName', 'location'];
  if (Object.keys(input).some(k => !allowed.includes(k))) reject('Unsupported advert fields.');
  const raw = text(input.jobAdvertLink, 2048, 'Advert link', true);
  let parsed;
  try { parsed = new URL(raw); } catch { reject('Enter the full advert link, starting https://'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) reject('Use an https advert link without a user name, password or port.');
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (isLinkedInHost(host)) reject('This is a LinkedIn advert: send it with the LinkedIn reader instead.');
  const jobAdvertLink = canonicalAdvertUrl(raw), jobId = webAdvertId(raw);
  if (!jobAdvertLink || !jobId) reject('Enter the full advert link, starting https://');
  const jobTitle = text(input.jobTitle, 300, 'Job title', true);
  const jobDescriptionText = text(input.jobDescriptionText, 48000, 'Job description', true);
  if (Buffer.byteLength(jobDescriptionText) > 48000) reject('Job description exceeds 48 KiB; it will not be truncated.');
  if (jobDescriptionText.length < 80) reject('Paste the whole job description (at least 80 characters).');
  return {
    schemaVersion: 1, source: 'web', requestId: id(), jobId, jobAdvertLink, sourceSite: host,
    jobTitle, jobDescriptionText,
    advertiser: {name: text(input.advertiserName, 300, 'Advertiser'), linkedinUrl: '', companyLinkedinUrl: ''},
    stakeholderPageUrl: '',
    location: {text: text(input.location, 300, 'Location'), workplaceType: 'unknown', workingPatternText: ''},
    jobPosters: [],
    extraction: {readerVersion: 'paste-v1', extractedAt: now().toISOString(), descriptionStatus: 'unknown'}
  };
}

// Content hash: the facts only, so pasting the same advert again keeps the same revision.
export function webImportHash(p) {
  const {requestId, extraction, ...facts} = p;
  return createHash('sha256').update(JSON.stringify(facts)).digest('hex');
}

export function createMemoryWebAdvertRepository() {
  let next = 0;
  const current = new Map(), versions = new Map();
  return {
    all: () => structuredClone([...current.values()]),
    lookup: id => structuredClone(current.get(id)),
    get: (importId, revision) => structuredClone(versions.get(importId + ':' + revision)),
    save(p, hash) {
      const old = current.get(p.jobId);
      if (old?.contentHash === hash) return structuredClone({...old, duplicate: true});
      const value = {...p, importId: old?.importId || 'web-import-' + (++next), revision: (old?.revision || 0) + 1, contentHash: hash, receivedAt: new Date().toISOString()};
      current.set(p.jobId, value); versions.set(value.importId + ':' + value.revision, value);
      return structuredClone({...value, duplicate: false});
    }
  };
}
