// Web search can leave citation markers and Markdown links in a polished letter: "[1]", "([site](https://…))".
// They are not letter wording, so they are taken out before the letter is checked. Pure rules.
// An address written into a sentence is left alone: the letter check then rejects it and says what it found.
const NUMBERED = /\[(?:(?:cite|web|file):)?\d+(?:[ ,\u2013-]+\d+)*\]|\[\^[^\]]+\]|【[^】]*(?:\d|cite|source)[^】]*】/i;
const KINDS = [
  ['web address', /https?:\/\/|www\./i],
  ['Markdown link', /\[[^\]\n]+\]\([^\n)]*\)/],
  ['citation marker', NUMBERED],
  ['website name', /\b[\w.-]+\.(?:co\.uk|org\.uk|com|org|net)(?:[/\s]|$)/i]
];
export const LINK_KINDS = Object.freeze(KINDS.map(([kind]) => kind));
// What the letter check found, by kind only: never the wording itself.
export const linkKinds = text => KINDS.filter(([, pattern]) => pattern.test(String(text ?? ''))).map(([kind]) => kind);

const LINK = String.raw`\[[^\]\n]+\]\(https?:\/\/[^\s)]+(?:\s+"[^"\n]*")?\)`;
const addressLike = label => /^(?:\d+|https?:\/\/\S+|(?:[\w-]+\.)+[a-z]{2,}(?:\/\S*)?)$/i.test(label.trim());

export function removeSearchMarkers(value) {
  let removed = 0;
  const drop = () => { removed++; return ''; };
  const text = String(value ?? '')
    .replace(/[ \t]*\uE200[^\uE201\n]*\uE201/g, drop)
    // "([site](https://…); [site](https://…))" is a citation as a whole.
    .replace(new RegExp(String.raw`[ \t]*\((?:[\s;,]*` + LINK + String.raw`)+[\s;,]*\)`, 'g'), drop)
    // A linked word keeps the word; a linked address or number goes.
    .replace(new RegExp('([ \\t]*)' + LINK, 'g'), (all, space) => {
      const label = /\[([^\]\n]+)\]/.exec(all)[1];
      removed++;
      return addressLike(label) ? '' : space + label;
    })
    .replace(/[ \t]*\(\s*https?:\/\/[^\s)]+\s*\)/g, drop)
    .replace(new RegExp('[ \\t]*(?:' + NUMBERED.source + ')', 'gi'), drop);
  return {text, removed};
}

// The letter, and the passages of it quoted for the evidence audit and highlights, are cleaned alike so they still match.
export function cleanSearchResult(result) {
  if (!result || typeof result !== 'object') return {result, removed: 0};
  const {text, removed} = removeSearchMarkers(result.proposedDraft);
  if (!removed) return {result, removed};
  const clean = (item, keys) => item && typeof item === 'object'
    ? {...item, ...Object.fromEntries(keys.filter(k => typeof item[k] === 'string').map(k => [k, removeSearchMarkers(item[k]).text]))} : item;
  const out = {...result, proposedDraft: text};
  if (Array.isArray(result.evidenceAudit?.claims)) out.evidenceAudit = {...result.evidenceAudit, claims: result.evidenceAudit.claims.map(c => clean(c, ['draftQuote']))};
  if (Array.isArray(result.highlightSelections)) out.highlightSelections = result.highlightSelections.map(s => clean(s, ['text', 'context']));
  return {result: out, removed};
}
