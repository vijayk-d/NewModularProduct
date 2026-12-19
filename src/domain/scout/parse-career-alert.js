// Job Scout: turns the text of one Career Alert email (alerts@careeralert.co.uk) into advert cards. Pure; reads nothing
// and fetches nothing. Each job is three lines:
//   Portfolio Manager
//   Sanderson Recruitment - London | Hybrid Working
//   https://click.careeralert.co.uk/campaign/clicked/...
// The second line is "<organisation> - <location>", sometimes followed by " | " and extras (work pattern, salary or
// benefits). Only what the email says is kept; nothing is guessed. There is no job id, so the key is the organisation,
// title and location.
import {workPatternOf} from './parse-job-alert.js';

const JOB_LINK = /^https?:\/\/click\.careeralert\.co\.uk\/campaign\/clicked\/\S+$/i;
const SALARY = /(?:£|\$|€)\s?\d|\b\d{2,3}\s?k\b|\bper (?:annum|day|hour)\b|\/(?:yr|year|day|hr|hour)\b/i;
const NOISE = [/^top match$/i, /^careeralert$/i, /^[=_-]{3,}$/, /^good (?:morning|afternoon|evening)\b/i, /^today's .* matches\b/i];
const clean = line => String(line || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
const slug = value => clean(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

// "Sanderson Recruitment - London | Hybrid Working" -> organisation, location, extras. The location follows the last " - ".
export function splitCompanyLine(line) {
  const [head, ...extras] = clean(line).split(/\s+\|\s+/);
  const at = head.lastIndexOf(' - ');
  return {company: at > 0 ? head.slice(0, at).trim() : head, location: at > 0 ? head.slice(at + 3).trim() : '', extras: extras.map(clean).filter(Boolean)};
}

// The card key, stable from one alert email to the next (the links change every time).
export const careerAlertKey = ({title, company, location}) => [company, title, location].map(slug).join('|').slice(0, 300);

// text: the email body as plain text. Returns [{key, link, title, company, location, workPattern, salary}], one per job.
export function parseCareerAlert(text, {max = 60} = {}) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n').map(clean);
  const cards = [], seen = new Set();
  let since = [];
  for (const line of lines) {
    if (!JOB_LINK.test(line)) { if (line && !NOISE.some(re => re.test(line))) since.push(line); continue; }
    const [title, companyLine] = since.slice(-2);
    since = [];
    if (!title || !companyLine || /^https?:\/\//i.test(title)) continue;
    const {company, location, extras} = splitCompanyLine(companyLine);
    if (!company) continue;
    const salary = extras.find(x => SALARY.test(x)) || '';
    const card = {link: line, title: title.slice(0, 200), company: company.slice(0, 200), location: location.slice(0, 200),
      workPattern: workPatternOf([location, ...extras].join(' ')), salary: salary.slice(0, 120)};
    const key = careerAlertKey(card);
    if (seen.has(key)) continue;
    seen.add(key);
    cards.push({key, ...card});
    if (cards.length >= max) break;
  }
  return cards;
}
