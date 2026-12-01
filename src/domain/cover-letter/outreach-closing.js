// The closing paragraph of an outreach letter, chosen by audience. Wording agreed with Vijay on 1 Dec 2026.
// Pure rules: no I/O. The closing never makes a claim about the candidate.

export const DIRECT_EMPLOYER_CLOSING = 'I would value twenty minutes to talk through your delivery priorities and where I could add most. If someone else is leading this hire, I would be grateful if you could point me their way.';
export const RECRUITER_CLOSING = 'Even if this role is not the right match, I would welcome a conversation about similar delivery roles you are working on. If a colleague owns this one, please feel free to pass my details on.';
export const PUBLIC_SECTOR_CLOSING = 'I look forward to the next stage of the process and would welcome the opportunity to expand on these examples at interview.';
// Earlier wording, still recognised so re-polishing an older letter never repeats a closing.
export const LEGACY_CLOSING_START = 'I appreciate the convenience of ATS-based applications';

// Closings that ask the reader to go round the application process. The career-portal copy drops these.
export const REDIRECTION_CLOSING_STARTS = Object.freeze([LEGACY_CLOSING_START, 'I would value twenty minutes to talk through', 'Even if this role is not the right match, I would welcome a conversation']);
export const CLOSING_STARTS = Object.freeze([...REDIRECTION_CLOSING_STARTS, 'I look forward to the next stage of the process']);

const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const CLOSING_START_PATTERN = new RegExp('^(?:' + CLOSING_STARTS.map(escape).join('|') + ')', 'i');
export const isClosingParagraph = text => CLOSING_START_PATTERN.test(String(text || '').replace(/\s+/g, ' ').trim());

// A public-sector employer runs fair and open competition, so the letter must not ask to go round it.
// Kept narrow on purpose: a private firm that only mentions clearance or the NHS as a client is not public sector.
const PUBLIC_BODY_NAME = /(?:^|[^\p{L}])(?:NHS|HMRC|HM|His Majesty|DWP|DVLA|DVSA|Defra|GDS|NS&I|National Savings|Home Office|Cabinet Office|Foreign,? Commonwealth|Ministry of|Department for|Department of|Office for|Met Office|Companies House|HM Land Registry|Environment Agency|Ofsted|Ofcom|Ofgem|Ofwat|Council|Borough|County Council|Combined Authority|Police|Fire and Rescue|Civil Service|Government|Scottish Government|Welsh Government|Northern Ireland Executive)(?=$|[^\p{L}])/iu;
const PUBLIC_RECRUITMENT_SIGNAL = /(?:^|[^\p{L}])(?:Civil Service(?: Jobs| Pension| Success Profiles| behaviours| nationality rules)|civilservicejobs|Success Profiles|NHS Jobs|Agenda for Change|Alpha pension|Fair and open competition)(?=$|[^\p{L}])/iu;

export function isPublicSectorEmployer({organisationName = '', jobDescriptionText = ''} = {}) {
  return PUBLIC_BODY_NAME.test(String(organisationName || '')) || PUBLIC_RECRUITMENT_SIGNAL.test(String(jobDescriptionText || ''));
}

export function outreachClosing({relationship = 'direct-employer', organisationName = '', jobDescriptionText = ''} = {}) {
  if (relationship === 'recruitment-intermediary') return RECRUITER_CLOSING;
  if (isPublicSectorEmployer({organisationName, jobDescriptionText})) return PUBLIC_SECTOR_CLOSING;
  return DIRECT_EMPLOYER_CLOSING;
}
