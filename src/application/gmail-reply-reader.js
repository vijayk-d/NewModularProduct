// Read-only: asks the Python worker for replies: in the threads of emails you sent, and recent messages from the contacts.
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const gmailReplyReadingEnabled = (env = process.env) => String(env.ENABLE_GMAIL || '').trim().toLowerCase() === 'true'
  && Boolean(String(env.GMAIL_FROM_ADDRESS || '').trim()) && (env.NMP_ENV || 'development') !== 'verification';

export function readGmailReplies({threads = [], fromAddresses = [], after = '', expectedAddress, env = process.env, spawnImpl = spawn, timeoutMs = 60000}) {
  return runReader({action: 'find_replies', threads, fromAddresses, after, expectedAddress}, 'replies', {env, spawnImpl, timeoutMs});
}

// Read-only: the open and click alert emails your tracker (Mailsuite, formerly Mailtrack) sent you since a date (YYYY/MM/DD).
export function readTrackingAlerts({after, expectedAddress, env = process.env, spawnImpl = spawn, timeoutMs = 90000}) {
  return runReader({action: 'find_tracking_alerts', after, expectedAddress}, 'alerts', {env, spawnImpl, timeoutMs});
}

// Read-only: one board's job-alert emails received since a date (YYYY/MM/DD), for Job Scout. source: 'linkedin' (default,
// jobalerts-noreply@linkedin.com) or 'careeralert' (alerts@careeralert.co.uk); the worker holds the fixed searches.
export function readJobAlerts({after, expectedAddress, source = 'linkedin', env = process.env, spawnImpl = spawn, timeoutMs = 90000}) {
  return runReader({action: 'find_job_alerts', after, expectedAddress, source}, 'alerts', {env, spawnImpl, timeoutMs});
}

// Read-only: the "we have received your application" emails since a date (YYYY/MM/DD); the worker holds the fixed search.
export function readPortalConfirmations({after, expectedAddress, env = process.env, spawnImpl = spawn, timeoutMs = 90000}) {
  return runReader({action: 'find_portal_confirmations', after, expectedAddress}, 'emails', {env, spawnImpl, timeoutMs});
}

// Read-only: the threads since a date (YYYY/MM/DD) from one sender address, for choosing a recruiter's emailed advert.
export function readRecentEmailThreads({after, fromAddress, expectedAddress, env = process.env, spawnImpl = spawn, timeoutMs = 90000}) {
  return runReader({action: 'list_recent_threads', after, fromAddress, expectedAddress}, 'threads', {env, spawnImpl, timeoutMs});
}

// Read-only: the IDs of the threads with a message from someone else since a date (YYYY/MM/DD), for Apply-online leads.
export function readRepliedThreads({after, expectedAddress, env = process.env, spawnImpl = spawn, timeoutMs = 60000}) {
  return runReader({action: 'list_replied_threads', after, expectedAddress}, 'threadIds', {env, spawnImpl, timeoutMs});
}

// Read-only: whether each Gmail draft JobApp made is still a draft, was sent from Gmail, or is gone (check drafts in Gmail).
export function checkGmailDrafts({drafts, expectedAddress, env = process.env, spawnImpl = spawn, timeoutMs = 90000}) {
  return runReader({action: 'check_drafts', drafts, expectedAddress}, 'results', {env, spawnImpl, timeoutMs});
}

// Read-only: the first message from that sender in one chosen thread, as text.
export function readEmailThread({threadId, fromAddress, expectedAddress, env = process.env, spawnImpl = spawn, timeoutMs = 60000}) {
  return runReader({action: 'read_thread', threadId, fromAddress, expectedAddress}, 'messages', {env, spawnImpl, timeoutMs});
}

function runReader(request, listKey, {env, spawnImpl, timeoutMs}) {
  const expectedAddress = request.expectedAddress;
  return new Promise(resolve => {
    let child, out = '', done = false, timer;
    const finish = value => { if (done) return; done = true; clearTimeout(timer); resolve(value); };
    const failed = (code, error) => finish({ok: false, code, error});
    try {
      child = spawnImpl(env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-B', fileURLToPath(new URL('../../python-worker/gmail_reply_reader.py', import.meta.url))],
        {stdio: ['pipe', 'pipe', 'pipe'], env: {...env, PYTHONIOENCODING: 'utf-8:strict'}});
    } catch { failed('READER_UNAVAILABLE', 'The Gmail reader could not start. Check the Python configuration.'); return; }
    timer = setTimeout(() => { child.kill(); failed('READ_TIMEOUT', 'Reading Gmail timed out. Nothing was changed.'); }, timeoutMs);
    child.on('error', () => failed('READER_UNAVAILABLE', 'The Gmail reader could not start.'));
    child.stdin.on('error', () => failed('READER_UNAVAILABLE', 'The Gmail reader input failed.'));
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => { out += chunk; if (Buffer.byteLength(out) > 1000000) { child.kill(); failed('READ_TOO_LARGE', 'The Gmail thread is too large to read here.'); } });
    child.stderr.on('data', () => {});
    child.on('close', () => {
      try {
        const value = JSON.parse(out);
        if (value.ok === true && Array.isArray(value[listKey]) && String(value.mailbox || '').toLowerCase() === String(expectedAddress).toLowerCase()) finish(value);
        else if (value.ok === false && typeof value.code === 'string') finish({ok: false, code: value.code, error: String(value.error || 'Gmail could not be read.')});
        else throw new Error();
      } catch { failed('READ_FAILED', 'Gmail could not be read. Nothing was changed.'); }
    });
    child.stdin.end(JSON.stringify(request), 'utf8');
  });
}
