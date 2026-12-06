// Job Scout: turns the text of one LinkedIn job-alert email into advert cards. Pure; reads nothing and fetches nothing.
// An alert lists several jobs, each as a few lines (title, company, location, sometimes salary or "Easy Apply")
// followed by a "View job" link to linkedin.com/jobs/view/<id>. Only what the email says is kept; nothing is guessed.

export const ALERT_SENDER = 'jobalerts-noreply@linkedin.com';
const JOB_LINK = /https?:\/\/(?:[a-z]{2,3}\.)?(?:www\.)?linkedin\.com\/(?:comm\/)?jobs\/view\/(?:[^\s/?#]*-)?(\d{6,20})[^\s<>"')\]]*/gi;
// Lines that are not a title, company or location.
const NOISE = [
  /^view job:?$/i, /^view job\b/i, /^apply\b/i, /^easy apply$/i, /^actively recruiting$/i, /^promoted$/i, /^new$/i, /^be an early applicant$/i,
  /^\d+\s+(?:connections?|alumni|applicants?|school alumni)\b/i, /\bconnections? work here\b/i, /^your job alert\b/i, /new jobs? match/i, /^see all jobs\b/i,
  /^-{3,}$/, /^_{3,}$/, /^={3,}$/, /^\W+$/, /^this email was intended for\b/i, /^unsubscribe\b/i, /^manage (?:your )?alerts?\b/i, /^jobs similar to\b/i,
  /^(?:top )?job picks for you$/i, /^\d+\s*(?:day|week|hour|minute)s? ago$/i, /^(?:fast growing|responses managed off linkedin|in your network)$/i, /^linkedin$/i
];
const SALARY = /(?:£|\$|€)\s?\d|\b\d{2,3}\s?k\b|\bper (?:annum|day|hour)\b|\/(?:yr|day|hr)\b/i;
const PATTERN = /\((remote|hybrid|on-site|onsite)\)\s*$/i;
const clean = line => String(line || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
const isNoise = line => !line || line.length > 200 || NOISE.some(re => re.test(line)) || /^https?:\/\//i.test(line);

export function workPatternOf(text) {
  const m = PATTERN.exec(String(text || '')) || /\b(remote|hybrid|on-site|onsite)\b/i.exec(String(text || ''));
  if (!m) return 'unknown';
  const v = m[1].toLowerCase();
  return v === 'on-site' || v === 'onsite' ? 'onsite' : v;
}

// text: the alert body as plain text. Returns [{jobId, link, title, company, location, workPattern, salary}], one per job ID.
export function parseJobAlert(text, {max = 60} = {}) {
  const body = String(text || '').replace(/\r\n?/g, '\n');
  const cards = [], seen = new Set();
  let last = 0;
  for (const m of body.matchAll(JOB_LINK)) {
    const jobId = m[1], block = body.slice(last, m.index);
    last = m.index + m[0].length;
    if (seen.has(jobId)) continue;
    // The lines just before the link belong to this job; earlier lines belong to the previous one.
    const lines = block.split('\n').map(clean).filter(l => !isNoise(l));
    const salaryLine = lines.find(l => SALARY.test(l)) || '';
    const facts = lines.filter(l => l !== salaryLine).slice(-3);
    if (facts.length < 2) continue;
    const [title, company, location = ''] = facts.length === 3 ? facts : [facts[0], facts[1], ''];
    seen.add(jobId);
    cards.push({jobId, link: 'https://www.linkedin.com/jobs/view/' + jobId + '/', title: title.slice(0, 200), company: company.slice(0, 200),
      location: location.replace(PATTERN, '').trim().slice(0, 200), workPattern: workPatternOf(location), salary: salaryLine.slice(0, 120)});
    if (cards.length >= max) break;
  }
  return cards;
}
