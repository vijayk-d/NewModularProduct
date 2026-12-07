import { assertLetterBodySafe } from './cover-letter-controls.js';
import { RECRUITER_EMAIL_HOST } from './web-advert-import.js';
import { outreachClosing, outreachIntro, isClosingParagraph, isIntroParagraph } from '../domain/cover-letter/outreach-closing.js';

// The closing used before 1 Dec 2026. Kept so older letters are still recognised; no new letter uses it.
export const OUTREACH_REDIRECTION = "I appreciate the convenience of ATS-based applications, but I believe strong talent is often best understood through a direct conversation. If you are not the direct contact for this position and feel my profile may align with the client's needs, I would be grateful for any redirection to the appropriate hiring manager or colleague.";

// One closing per audience: direct employer, recruitment agency, or public-sector employer.
export function outreachRedirection(relationship='direct-employer',{organisationName='',jobDescriptionText='',seed=''}={}){
 return outreachClosing({relationship,organisationName,jobDescriptionText,seed});
}

export function composeOutreachLetter({ draft, jobTitle, organisationName, advertUrl, candidateName, allowUnknownOrganisation = false, advertiserRelationship = 'direct-employer', excludedEmployers = ['micro1'], clearanceLine = '', jobDescriptionText = '', jobLocation = '', jobReference = '' }) {
  const singleLine = (value, label) => {
    const text = String(value || '').trim();
    if (!text || /[\r\n{}]/.test(text)) throw new Error(`${label} must be supplied as plain single-line text.`);
    return text;
  };
  const title = singleLine(jobTitle, 'Application role');
  const organisation = allowUnknownOrganisation===true&&!String(organisationName||'').trim()?'':singleLine(organisationName,'Organisation name');
  const name = singleLine(candidateName, 'Candidate name');
  const suppliedUrl = singleLine(advertUrl, 'Job advert URL');
  let parsed;
  try { parsed = new URL(suppliedUrl); } catch { throw new Error('A valid job advert URL is required.'); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('Job advert URL must use HTTP or HTTPS.');
  const bodyText = restoreOrganisationCase(extractOutreachExperienceBody(draft, excludedEmployers), organisation);
  const clearance = String(clearanceLine || '').trim();
  if (clearance && (/[\r\n{}]/.test(clearance) || !/^Security clearance: /.test(clearance))) throw new Error('The security clearance line must be one plain line.');

  return [
    'Dear {{firstname}},',
    // A recruiter's emailed advert has no public page: thank them and print no link.
    parsed.hostname===RECRUITER_EMAIL_HOST?`Thank you for getting in touch about the ${title} opportunity. I would like to be considered for it.`:
    `I am applying for the ${title} opportunity${organisation?(advertiserRelationship==='direct-employer'?' at '+organisation:advertiserRelationship==='recruitment-intermediary'?' advertised by '+organisation:''):''}${roleReference(parsed, jobReference, jobLocation)}.\nRole details: ${parsed.href}`,
    // The proactive line (7 Dec 2026): this email adds to the formal application. Not for a recruiter who wrote first.
    ...(parsed.hostname===RECRUITER_EMAIL_HOST ? [] : [outreachIntro({relationship: advertiserRelationship, organisationName: organisation, jobDescriptionText})]),
    bodyText,
    // After the strong-fit paragraph (the last body paragraph), before the closing: Vijay's chosen place, 1 Dec 2026.
    ...(clearance ? [clearance] : []),
    outreachRedirection(advertiserRelationship, { organisationName: organisation, jobDescriptionText, seed: title }),
    `Warm regards,\n${name}`
  ].join('\n\n');
}

// Plain words that name the vacancy even if a mail server strips the advert link: " (LinkedIn job 4242, London)".
// The LinkedIn job number comes from the advert address; other sites use the vacancy reference, when there is one.
export function roleReference(advert, jobReference = '', jobLocation = '') {
  const clean = value => String(value || '').replace(/\([^)]*\)/g, ' ').replace(/[(){}\[\]]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[,;\s]+|[,;\s]+$/g, '');
  let url = advert;
  if (!(url instanceof URL)) { try { url = new URL(String(advert || '')); } catch { url = null; } }
  const linkedIn = url && /(^|\.)linkedin\.com$/i.test(url.hostname) ? (/\/jobs\/view\/(\d{4,})/.exec(url.pathname)?.[1] || url.searchParams.get('currentJobId')?.match(/^\d{4,}$/)?.[0] || '') : '';
  const reference = clean(jobReference).slice(0, 60), location = clean(jobLocation).slice(0, 80);
  const parts = [linkedIn ? `LinkedIn job ${linkedIn}` : reference ? `reference ${reference}` : '', location].filter(Boolean);
  return parts.length ? ` (${parts.join(', ')})` : '';
}

// The application's organisation name is spelt correctly in the opening ("Rolls-Royce"). Any copy the AI wrote in
// capitals ("ROLLS-ROYCE’s") is put back to that spelling. Only an all-capitals copy changes; nothing else does.
export function restoreOrganisationCase(text, organisation) {
  const name = String(organisation || '').trim();
  if (!name || name === name.toUpperCase() || !/[A-Za-z]/.test(name)) return String(text);
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[-‐‑–]/g, '[-‐‑–]').replace(/\s+/g, '\\s+');
  return String(text).replace(new RegExp('(?<![\\p{L}\\p{N}])' + escaped + '(?![\\p{L}\\p{N}])', 'giu'), match => match === match.toUpperCase() && match !== name ? name : match);
}

export function extractOutreachExperienceBody(draft, excludedEmployers = ['micro1']) {
  let body = String(draft || '').trim();
  body = body.replace(/^Dear[^\n]*\n*/i, '').trim();
  body = body.replace(/(?:^|\n)\s*(?:Warm regards|Kind regards|Best regards|Regards|Sincerely),?\s*\n[\s\S]*$/i, '').trim();
  let paragraphs = body.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  if (paragraphs.length && /^(?:I am applying\b|I would like to apply\b|I am writing to (?:apply|express my interest)\b)/i.test(paragraphs[0])) {
    paragraphs.shift();
  }
  paragraphs = paragraphs.filter(p => !isClosingParagraph(p) && !isIntroParagraph(p)
    && !/^(?:LinkedIn(?: job advert)?|Job advert|Role details|Security clearance)\s*:/i.test(p));
  if (!paragraphs.length) throw new Error('The proposal needs substantive experience paragraphs.');
  const bodyText = paragraphs.join('\n\n');
  assertLetterBodySafe(bodyText, excludedEmployers);
  if (/\{\{[^{}]*\}\}/.test(bodyText)) throw new Error('The proposal contains unresolved placeholders or raw HTML.');
  return bodyText;
}
