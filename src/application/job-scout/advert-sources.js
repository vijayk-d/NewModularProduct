// Job Scout advert sources. A source is read-only and has one method:
//   collect({after: Date}) -> Promise<{ok: true, adverts: [Advert]} | {ok: false, code, error}>
// Advert: {sourceKey, source, jobId, link, title, company, location, workPattern, salary, text, receivedAt}.
// More sources (other job boards' alert emails, RSS) are new factories with the same shape.
import {parseJobAlert} from '../../domain/scout/parse-job-alert.js';
import {parseCareerAlert} from '../../domain/scout/parse-career-alert.js';

const pad = n => String(n).padStart(2, '0');
export const gmailDate = d => `${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}`;

// LinkedIn job-alert emails already in Gmail, read by the Python worker (find_job_alerts). Never sends or changes mail.
// read: ({after, expectedAddress}) -> worker result {ok, alerts: [{messageId, internalDate, subject, text}]}.
export function createGmailJobAlertSource({read, expectedAddress = ''}) {
  return {
    name: 'LinkedIn job alerts (Gmail)',
    async collect({after}) {
      if (!String(expectedAddress).trim()) return {ok: false, code: 'GMAIL_NOT_CONFIGURED', error: 'Gmail is not configured, so job alerts cannot be read.'};
      const result = await read({after: gmailDate(after), expectedAddress});
      if (!result?.ok) return {ok: false, code: result?.code || 'READ_FAILED', error: result?.error || 'Gmail could not be read. Nothing was changed.'};
      const adverts = [], seen = new Set();
      for (const alert of result.alerts || []) {
        const receivedAt = new Date(Number(alert.internalDate) || Date.now()).toISOString();
        for (const card of parseJobAlert(alert.text)) {
          if (seen.has(card.jobId)) continue;
          seen.add(card.jobId);
          adverts.push({...card, sourceKey: 'linkedin:' + card.jobId, source: 'linkedin-alert', text: [card.title, card.company, card.location, card.salary].filter(Boolean).join('\n'), receivedAt});
        }
      }
      return {ok: true, adverts};
    }
  };
}

// Career Alert job-alert emails (alerts@careeralert.co.uk) already in Gmail, read by the same worker action with
// source 'careeralert'. Used only when the board is ticked in Job Scout preferences (board: 'careeralert').
export function createCareerAlertSource({read, expectedAddress = ''}) {
  return {
    name: 'Career Alert job alerts (Gmail)', board: 'careeralert',
    async collect({after}) {
      if (!String(expectedAddress).trim()) return {ok: false, code: 'GMAIL_NOT_CONFIGURED', error: 'Gmail is not configured, so job alerts cannot be read.'};
      const result = await read({after: gmailDate(after), expectedAddress, source: 'careeralert'});
      if (!result?.ok) return {ok: false, code: result?.code || 'READ_FAILED', error: result?.error || 'Gmail could not be read. Nothing was changed.'};
      const adverts = [], seen = new Set();
      for (const alert of result.alerts || []) {
        const receivedAt = new Date(Number(alert.internalDate) || Date.now()).toISOString();
        for (const card of parseCareerAlert(alert.text)) {
          if (seen.has(card.key)) continue;
          seen.add(card.key);
          const {key, ...rest} = card;
          adverts.push({...rest, jobId: '', sourceKey: 'careeralert:' + key, source: 'careeralert-alert', text: [card.title, card.company, card.location, card.salary].filter(Boolean).join('\n'), receivedAt});
        }
      }
      return {ok: true, adverts};
    }
  };
}

// For tests and the verification server: a fixed list, read-only like any other source.
export function createFixedAdvertSource(adverts = [], {name = 'Fixed adverts', board} = {}) {
  return {name, ...(board ? {board} : {}), async collect() { return {ok: true, adverts: structuredClone(adverts)}; }};
}
