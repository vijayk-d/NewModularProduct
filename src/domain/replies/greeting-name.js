// The first name to greet someone by, from their email display name and address. Pure and conservative: when the
// first name is not clear (a team mailbox, a surname-first form that cannot be resolved, initials only) it returns ''
// and the email opens with a courteous "Hello," instead of greeting someone by their surname.
const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'mx', 'dr', 'prof', 'professor', 'sir', 'dame', 'lady', 'lord', 'rev']);
// Words that mark a mailbox or team rather than a person ("Recruiter" alone is left out: "Sam Recruiter" is a person).
const GENERIC = /\b(?:team|recruitment|recruiting|talent|careers?|jobs?|hr|human|people|resourcing|hiring|no-?reply|do-?not-?reply|info|admin|support|enquir\w*|inquir\w*|notifications?|mailer|office|service|services|group|ltd|limited|plc|llp|inc|uk|bot|linkedin|indeed|workday|greenhouse|lever|apply)\b/i;
const WORD = /^[\p{L}][\p{L}'’-]*$/u;

const words = s => String(s || '').split(/\s+/).map(w => w.replace(/^[.,;:"'“”‘’]+|[.,;:"'“”‘’]+$/g, '')).filter(Boolean);
const isName = w => WORD.test(w) && w.replace(/['’-]/g, '').length >= 2;
const isUpper = w => w === w.toUpperCase() && w !== w.toLowerCase();
const tidy = w => (isUpper(w) || w === w.toLowerCase() ? w.toLowerCase().replace(/(^|[-'’])\p{L}/gu, m => m.toUpperCase()) : w);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

// "john.smith", "john_smith", "john-smith" in the address: [john, smith]; anything else (jsmith, recruitment): [].
function addressParts(address) {
  const local = String(address || '').split('@')[0].toLowerCase().replace(/\d+/g, '');
  const parts = local.split(/[._-]+/).filter(Boolean);
  return parts.length >= 2 && parts.every(p => /^[a-z]{2,}$/.test(p)) ? parts : [];
}

export function greetingName({fromName = '', fromAddress = ''} = {}) {
  let display = String(fromName || '').replace(/<[^>]*>/g, ' ').replace(/[([{][^)\]}]*[)\]}]/g, ' ').trim();
  if (/@/.test(display)) display = '';
  // "Jane Smith - Talent Partner", "Jane Smith | Acme": keep the part before the role or company.
  display = display.split(/\s[-–—|]\s|\s*\|\s*/)[0].trim();
  if (GENERIC.test(display)) return '';
  // A team address ("recruitment.team@") says nothing about the person's name.
  const parts = addressParts(fromAddress), fromAddressParts = GENERIC.test(parts.join(' ')) ? [] : parts;
  // "Smith, Jane": surname first.
  const comma = display.match(/^([^,]+),\s*(.+)$/);
  let tokens = comma ? [...words(comma[2]), ...words(comma[1])] : words(display);
  tokens = tokens.filter(w => !TITLES.has(w.toLowerCase().replace(/\.$/, '')));
  // Initials ("J. Smith", "J Smith") are not a first name.
  const people = tokens.filter(isName);
  if (!people.length) {
    // No usable display name: "jane.smith@" gives Jane.
    return fromAddressParts.length ? tidy(fromAddressParts[0]) : '';
  }
  if (people.length !== tokens.length && !isName(tokens[0])) return '';
  // "SMITH Jane" (surname in capitals first, a common HR-system form): the first word not in capitals.
  if (!comma && people.length >= 2 && isUpper(people[0]) && !isUpper(people[1])) return tidy(people[1]);
  // The address decides when it names the same person the other way round: "Smith Jane" <jane.smith@...> gives Jane.
  if (!comma && people.length >= 2 && fromAddressParts.length >= 2) {
    const [a, b] = fromAddressParts;
    if (same(people[0], b) && people.some(w => same(w, a))) return tidy(people.find(w => same(w, a)));
  }
  // One word only: a first name unless the address shows it is the surname ("Smith" <jane.smith@...>).
  if (people.length === 1 && fromAddressParts.length >= 2 && same(people[0], fromAddressParts.at(-1)) && !same(people[0], fromAddressParts[0])) return tidy(fromAddressParts[0]);
  return tidy(people[0]);
}
