// Career-portal version of a reviewed letter. Pure string rules: the saved letter is never changed.
export const PORTAL_GREETING = 'Dear Hiring Manager/Talent Recruiter,';
import {REDIRECTION_CLOSING_STARTS, INTRO_LINES} from './outreach-closing.js';
// The career-portal copy drops any closing that asks to go round the process; the public-sector closing stays.
const STARTS = REDIRECTION_CLOSING_STARTS;
const firstStart = text => { const at = STARTS.map(s => text.indexOf(s)).filter(i => i >= 0); return at.length ? Math.min(...at) : -1; };
const hasStart = text => firstStart(text) >= 0;
const GREETING_LINE = /^[ \t]*Dear\b[^\n]*$/m;
const GREETING_HTML = /Dear(?:\s|&nbsp;)+[^<\n]{0,120}?,/;
const BLOCK = /<(p|div|li)\b[^>]*>((?:(?!<\/?(?:p|div|li)\b)[\s\S])*?)<\/\1>/g;

const textOf = html => String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const startsRedirection = text => { const t = text.replace(/\s+/g, ' ').trim(); return STARTS.some(s => t.startsWith(s)); };

function portalPlain(plain) {
  let greeting = false;
  let text = String(plain).replace(GREETING_LINE, () => { greeting = true; return PORTAL_GREETING; });
  const paragraphs = text.split(/\n[ \t]*\n/);
  const kept = paragraphs.filter(p => !startsRedirection(p));
  const removed = kept.length !== paragraphs.length;
  if (removed) text = kept.join('\n\n');
  return {text, greeting, removed};
}

function portalHtml(html) {
  let greeting = false, removed = false;
  let out = String(html).replace(GREETING_HTML, () => { greeting = true; return PORTAL_GREETING; });
  out = out.replace(BLOCK, (block, tag, inner) => {
    if (!startsRedirection(textOf(inner))) return block;
    removed = true;
    return '';
  });
  if (!removed) {
    // Letters saved as <br>-separated lines: drop the paragraph line and one following blank line.
    const at = hasStart(textOf(out)) ? firstStart(out) : -1;
    if (at >= 0) {
      const rest = out.slice(at);
      const end = /<br\s*\/?>(?:\s*<br\s*\/?>)?|<\/(?:p|div|li)>/i.exec(rest);
      const stop = end ? (end[0].startsWith('</') ? at + end.index : at + end.index + end[0].length) : out.length;
      out = out.slice(0, at) + out.slice(stop);
      removed = true;
    }
  }
  return {html: out, greeting, removed};
}

// Returns the portal version of both forms, or explains why they could not be changed consistently.
// The opening's proactive line speaks of "the online application" as something else: wrong inside the portal itself.
// It is a paragraph of its own: dropped with its blank line (plain) or its block or <br> pair (HTML).
const isIntro = text => INTRO_LINES.includes(text.replace(/\s+/g, ' ').trim());
const dropIntroPlain = plain => String(plain).split(/\n[ \t]*\n/).filter(p => !isIntro(p)).join('\n\n');
const dropIntroHtml = html => INTRO_LINES.reduce((out, line) => out.split(line + '<br><br>').join('').split('<br><br>' + line).join(''),
  String(html).replace(BLOCK, (block, tag, inner) => (isIntro(textOf(inner)) ? '' : block)));
// The email names the LinkedIn job number and location in case its link is stripped. In a portal they read as
// system text, so the opening says "advertised on LinkedIn". Both forms change, or neither does.
const PLAIN_JOB_NUMBER = /^(I am applying for the [^\n]*?)[ \t]*\(LinkedIn job \d{4,}(?:, [^()\n]*)?\)/m;
const HTML_JOB_NUMBER = /(?:\s|&nbsp;)*\(LinkedIn job \d{4,}(?:, [^()<]*)?\)/;
function plainAdvertSource(plain, html) {
  const found = PLAIN_JOB_NUMBER.exec(plain);
  if (!found || !HTML_JOB_NUMBER.test(html)) return {plain, html};
  const source = / opportunity advertised by /.test(found[1]) ? ' on LinkedIn' : ', advertised on LinkedIn';
  return {plain: plain.replace(PLAIN_JOB_NUMBER, (_, start) => start + source), html: html.replace(HTML_JOB_NUMBER, () => source)};
}
export function toPortalLetter(letter) {
  const {plain, html} = plainAdvertSource(String(letter.plain), String(letter.html));
  const p = portalPlain(dropIntroPlain(plain)), h = portalHtml(dropIntroHtml(html));
  if (p.greeting !== h.greeting) return {ok: false, reason: 'greeting'};
  if (p.removed !== h.removed || hasStart(textOf(h.html)) || hasStart(p.text)) return {ok: false, reason: 'closing'};
  return {ok: true, plain: p.text, html: h.html, greetingReplaced: p.greeting, closingRemoved: p.removed};
}
