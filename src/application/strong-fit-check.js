// Free, local check of the strong-fit paragraph in a polished letter. The AI does not reliably follow "do not repeat
// the bullets", so after each polish this flags: a missing paragraph, figures or sentences repeated or retold from
// the evidence bullets, and future-plan sentences. Warnings only: the letter is never changed here.
const STOP = new Set(['about', 'across', 'after', 'also', 'among', 'and', 'been', 'being', 'both', 'from', 'have', 'into', 'more', 'that', 'than', 'their', 'them', 'then', 'there', 'these', 'they', 'this', 'through', 'were', 'what', 'when', 'where', 'which', 'while', 'with', 'within', 'would', 'your']);
const FIGURE = /£\s?\d[\d,.]*\s?(?:k|m|bn|million|billion)?(?:\s?\/\s?(?:year|yr|annum))?|\$\s?\d[\d,.]*\s?(?:k|m|bn|million|billion)?|\d[\d,.]*\s?%|\b\d[\d,]*\+/gi;

const words = text => String(text || '').toLowerCase().match(/[a-z][a-z'-]{3,}/g)?.filter(w => !STOP.has(w)) || [];
const figuresIn = text => [...String(text || '').matchAll(FIGURE)].map(m => m[0].replace(/\s+/g, '').toLowerCase().replace(/\/(?:yr|annum)$/, '/year'));
const sentences = text => String(text || '').split(/(?<=[.!?;])\s+/).map(s => s.trim()).filter(Boolean);
const organisationOf = bullet => /^•\s*At ([^,]{1,80}),/.exec(bullet)?.[1]?.trim() || '';

export function findStrongFitParagraph(draft = '') {
  return String(draft).split(/\r?\n/).map(l => l.trim()).find(l => /^I am a strong fit for\b/i.test(l)) || '';
}

// Security clearance and SAFe wording, checked locally after polishing. Warnings only; nothing is changed or retried.
const CLEARANCE_ASKED = /\b(?:SC|DV|BPSS|NPPV)\s+(?:clearance|cleared|vetting)\b|\bsecurity (?:clearance|vetting)\b/i;
const CLEARANCE_STATED = /\b(?:SC|DV|BPSS|NPPV)\b[^.\n]{0,60}?\b(?:clearance|cleared|eligible|eligibility|vetting)\b|\bsecurity clearance\b/i;
const HOLDS_NOW = /\b(?:I\s+(?:currently\s+)?(?:hold|have)|currently\s+hold)\b[^.\n]{0,25}\b(?:SC|DV)\b[^.\n]{0,15}\b(?:clearance|cleared)\b|\b(?:I am|I'm)\s+(?:currently\s+)?(?:SC|DV)[ -]cleared\b/i;
// One line after the opening, only when the advert asks for clearance and the owner's record states it. The record's own
// words are used, so nothing is paraphrased, upgraded or invented.
export function clearanceLineFor({jobDescriptionText = '', certifications = []} = {}) {
  if (!CLEARANCE_ASKED.test(String(jobDescriptionText || ''))) return '';
  const record = (Array.isArray(certifications) ? certifications : []).map(c => String(c || '').replace(/\s+/g, ' ').trim()).find(c => CLEARANCE_STATED.test(c));
  if (!record || /[{}<>]/.test(record)) return '';
  return 'Security clearance: ' + record.replace(/[.;,\s]+$/, '') + '.';
}

export function clearanceWarnings({draft = '', jobDescriptionText = '', certifications = [], cvText = ''} = {}) {
  const record = [...(Array.isArray(certifications) ? certifications : []), String(cvText || '')].join('\n'), stated = record.split('\n').find(line => CLEARANCE_STATED.test(line)) || '', warnings = [];
  if (CLEARANCE_ASKED.test(jobDescriptionText) && stated && !CLEARANCE_STATED.test(draft)) warnings.push('The advert asks for security clearance and your record states your clearance status, but the letter does not mention it. Add it as recorded (for example held until a date, or eligible).');
  if (HOLDS_NOW.test(draft) && !/\b(?:current|currently|active|valid|hold|holds)\b/i.test(stated)) warnings.push('The letter says you hold clearance now, but your record does not say it is current. Use the status as recorded (for example held until a date, or eligible).');
  if (/\bSAFe[- ]inspired\b/i.test(draft) && /\bSPC\b|\bSAFe\b[^\n]{0,40}\b(?:Program Consultant|Practitioner|Agilist|Scrum Master|Release Train Engineer)\b/i.test(record)) warnings.push('The letter says "SAFe-inspired", but you hold a SAFe certification. Say SAFe.');
  return warnings;
}

export function strongFitWarnings(draft = '') {
  const lines = String(draft).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const fit = findStrongFitParagraph(draft);
  if (!fit) return ['The strong-fit paragraph ("I am a strong fit for the … role") is missing. Add it, or polish again.'];
  const bullets = lines.filter(l => l.startsWith('•'));
  const warnings = [];
  const bulletFigures = new Set(bullets.flatMap(figuresIn));
  const shown = new Map([...String(fit).matchAll(FIGURE)].map(m => [figuresIn(m[0])[0], m[0].trim()]));
  const repeated = [...new Set(figuresIn(fit).filter(f => bulletFigures.has(f)))].map(f => shown.get(f) || f);
  if (repeated.length) warnings.push(`The strong-fit paragraph repeats ${repeated.length === 1 ? 'a figure' : 'figures'} from the evidence bullets (${repeated.join(', ')}). Use a different achievement if your evidence has one, or edit it.`);
  // A sentence repeats a bullet when most of its words come from it, or when it names that bullet's organisation and
  // tells the same story in other words.
  const echoed = new Set();
  for (const s of sentences(fit)) {
    if (/^I hold\b/i.test(s)) continue;
    const sw = new Set(words(s));
    if (sw.size < 6) continue;
    for (const b of bullets) {
      const bw = new Set(words(b));
      const share = [...sw].filter(w => bw.has(w)).length / sw.size;
      const org = organisationOf(b);
      const namesOrg = org && s.toLowerCase().includes(org.toLowerCase());
      if (share >= 0.45 || (namesOrg && share >= 0.3)) echoed.add(org || b.slice(2, 40) + '…');
    }
  }
  if (echoed.size >= 2) warnings.push(`Most of the strong-fit paragraph repeats the evidence bullets (${[...echoed].join(', ')}). It should add evidence the bullets do not show: other achievements, tools, methods, scale or certifications. Edit it, or polish again.`);
  else for (const o of echoed) warnings.push(`The strong-fit paragraph repeats the ${o} evidence bullet. Replace it with an achievement the bullets do not use, or edit it.`);
  const future = /\bI (?:would|will|'d|’d|intend to|plan to)\b/i.exec(fit);
  if (future) warnings.push(`The strong-fit paragraph includes a future plan ("${future[0]}"). It should say why you fit, using evidence; edit that sentence.`);
  return warnings;
}
