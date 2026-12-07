// The closing paragraph of an outreach letter, chosen by audience. Wording agreed with Vijay on 1 Dec 2026.
// Pure rules: no I/O. The closing never makes a claim about the candidate.

const DIRECT_EMPLOYER_ASK = 'I would value twenty minutes to talk through your delivery priorities and where I could add most. If someone else is leading this hire, I would be grateful if you could point me their way.';
// Thanks for their time and an invitation to connect, agreed with Vijay on 7 Dec 2026. A direct employer gets one of two
// wordings, chosen by the role and organisation so a re-polished letter keeps the same one.
export const DIRECT_EMPLOYER_THANKS = Object.freeze([
  'I know your time is valuable, so thank you for reading this and for looking through my CV and LinkedIn profile. I would be glad to connect there.',
  'Thank you for your time in reviewing my CV and LinkedIn profile. I would be pleased to connect.'
]);
export const DIRECT_EMPLOYER_CLOSINGS = Object.freeze(DIRECT_EMPLOYER_THANKS.map(t => DIRECT_EMPLOYER_ASK + ' ' + t));
export const DIRECT_EMPLOYER_CLOSING = DIRECT_EMPLOYER_CLOSINGS[0];
export const RECRUITER_CLOSING = 'Even if this role is not the right match, I would welcome a conversation about similar delivery roles you are working on. If a colleague owns this one, please feel free to pass my details on. I appreciate you taking the time to look through my CV and LinkedIn profile, and I would be delighted to connect with you on LinkedIn.';
// The opening says the email is a proactive step alongside the formal application (agreed 7 Dec 2026). The public-sector
// wording respects fair and open competition. The career-portal copy drops either line.
export const PROACTIVE_INTRO = 'Alongside the online application, I am taking the proactive step of reaching out directly, as I find a personal introduction the best way to start a conversation.';
export const PUBLIC_SECTOR_INTRO = 'Alongside my application through the formal process, I am writing separately as a courtesy introduction; I fully respect that the selection will follow the published criteria.';
export const INTRO_LINES = Object.freeze([PROACTIVE_INTRO, PUBLIC_SECTOR_INTRO]);
export const isIntroParagraph = text => { const t = String(text || '').replace(/\s+/g, ' ').trim(); return INTRO_LINES.includes(t); };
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

// A small stable number from the role and organisation: the same application always gets the same wording.
const pick = (seed, n) => { let h = 0; for (const c of String(seed || '').toLowerCase()) h = (h * 31 + c.codePointAt(0)) >>> 0; return h % n; };

export function outreachClosing({relationship = 'direct-employer', organisationName = '', jobDescriptionText = '', seed = ''} = {}) {
  if (relationship === 'recruitment-intermediary') return RECRUITER_CLOSING;
  if (isPublicSectorEmployer({organisationName, jobDescriptionText})) return PUBLIC_SECTOR_CLOSING;
  return DIRECT_EMPLOYER_CLOSINGS[pick(seed + '|' + organisationName, DIRECT_EMPLOYER_CLOSINGS.length)];
}

// The opening's proactive line for this audience.
export function outreachIntro({relationship = 'direct-employer', organisationName = '', jobDescriptionText = ''} = {}) {
  return relationship !== 'recruitment-intermediary' && isPublicSectorEmployer({organisationName, jobDescriptionText}) ? PUBLIC_SECTOR_INTRO : PROACTIVE_INTRO;
}
