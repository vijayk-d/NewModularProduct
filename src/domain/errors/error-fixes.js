// How to fix the errors JobApp actually meets. Pure rules: no I/O. Each fix names the cause in plain words and the
// steps to take, pointing at the Maintenance card or System check row that does the work. Nothing here retries anything.

const MAINTENANCE = {label: 'Maintenance library', href: '/maintenance'};
const SYSTEM_CHECK = {label: 'System check', href: '/system-check'};

const GMAIL_RESET = {
  title: 'Google sign-in for Gmail has expired or was revoked.',
  steps: [
    'Stop JobApp (Ctrl+C in its window).',
    'On the Maintenance page, copy and run "Gmail token: reset (expired or revoked)", then sign in to Google as the sender account and approve.',
    'Start JobApp again and repeat the action. Nothing was sent meanwhile.',
    'If this happens every 7 days: in Google Cloud Console (the Gmail project), set Google Auth Platform, Audience to "In production", then reset once more.'
  ],
  links: [MAINTENANCE, SYSTEM_CHECK]
};

const FIXES = [
  {codes: ['GMAIL_AUTH_EXPIRED', 'GMAIL_OAUTH_REVOKED'], fix: GMAIL_RESET},
  {match: (code, text) => /invalid_grant|sign-in for Gmail failed|expired or was revoked/i.test(text), fix: GMAIL_RESET},
  {codes: ['GMAIL_SCOPE_MISSING'], fix: {
    title: 'The Gmail token does not have every permission JobApp needs.',
    steps: ['Stop JobApp.', 'On the Maintenance page, run "Gmail token: reset (expired or revoked)"; it asks for every permission again.', 'Start JobApp again.'],
    links: [MAINTENANCE]}},
  {codes: ['GMAIL_MAILBOX_MISMATCH'], fix: {
    title: 'Gmail is signed in as a different account from the configured sender.',
    steps: ['Stop JobApp.', 'On the Maintenance page, run "Gmail token: reset (expired or revoked)" and sign in as the sender address shown on the System check.', 'Start JobApp again.'],
    links: [MAINTENANCE, SYSTEM_CHECK]}},
  {codes: ['GMAIL_READ_FAILED'], fix: {
    title: 'Gmail could not be read.',
    steps: ['Nothing was changed or retried.', 'Open the System check and look at the "Gmail sign-in" row.', 'If it mentions invalid_grant, reset the Gmail token from the Maintenance page; otherwise check your internet connection and click again yourself.'],
    links: [SYSTEM_CHECK, MAINTENANCE]}},
  {codes: ['GMAIL_READ_DISABLED'], fix: {
    title: 'Reading Gmail is switched off in this copy of JobApp.',
    steps: ['In the configuration file, set ENABLE_GMAIL=true and GMAIL_FROM_ADDRESS to the signed-in Gmail address.', 'Restart JobApp. You can still paste the email by hand meanwhile.'],
    links: [SYSTEM_CHECK]}},
  {codes: ['GMAIL_SIGNATURE_READ_FAILED'], fix: {
    title: 'The Gmail signature could not be read.',
    steps: ['Open the System check and look at the Gmail rows.', 'If it mentions invalid_grant, reset the Gmail token from the Maintenance page.', 'Otherwise, check the signature exists in Gmail settings for the sender address, then try again.'],
    links: [SYSTEM_CHECK, MAINTENANCE]}},
  {codes: ['GMAIL_DRAFT_ATTACHMENT', 'CV_FILE_NOT_FOUND'], fix: {
    title: 'The CV to attach could not be found.',
    steps: ['On the application, choose the CV under "CV for evidence and attachment" again.', 'Open the System check: "CV files are on this PC" must pass (OneDrive files set to "Always keep on this device").', 'Try the draft again.'],
    links: [SYSTEM_CHECK]}},
  {match: code => /_TIMEOUT$/.test(code), fix: {
    title: 'The AI service did not answer in time.',
    steps: ['Nothing was retried and the current letter or answer is unchanged.', 'Wait a minute, then click again yourself.', 'If it keeps happening, check your internet connection and the Perplexity status page.'],
    links: []}},
  {match: (code, text) => /PROVIDER_FAILED$/.test(code) && /HTTP 401|HTTP 403/.test(text), fix: {
    title: 'Perplexity refused the API key.',
    steps: ['Check PERPLEXITY_API_KEY in the configuration file matches a live key in your Perplexity account.', 'Restart JobApp after changing it.', 'The System check shows whether a key is configured.'],
    links: [SYSTEM_CHECK]}},
  {match: (code, text) => /PROVIDER_FAILED$/.test(code) && /HTTP (?:402|429)/.test(text), fix: {
    title: 'Perplexity refused the request because of credit or rate limits.',
    steps: ['Check the API credit balance in your Perplexity account and top up if needed.', 'Wait a minute, then click again yourself. Nothing was retried.'],
    links: []}},
  {match: (code, text) => (code === 'REVIEW_STORE_READ_FAILED' || /storage is unavailable/i.test(text)), fix: {
    title: 'JobApp could not read or write its local data.',
    steps: ['Do not delete or replace any database.', 'Open the System check: "Databases open and pass an integrity check" and "Free disk space" show the cause.', 'Restart JobApp. If it persists, look at the newest log in shared\\logs (production) or the terminal (development).'],
    links: [SYSTEM_CHECK]}}
];

// The fix for an error, or null when there is no specific advice.
export function errorFix({code = '', message = ''} = {}) {
  const c = String(code || ''), text = String(message || '');
  for (const entry of FIXES) {
    if ((entry.codes && entry.codes.includes(c)) || (entry.match && entry.match(c, text))) return entry.fix;
  }
  return null;
}

export const fixText = fix => fix ? 'How to fix: ' + fix.steps.map((s, i) => `${i + 1}. ${s}`).join(' ') : '';

// Adds the fix to a failed JSON response: a structured "fix" field and the steps after the error text, so every page
// that shows the error shows the steps too. Leaves successful responses and unknown errors untouched.
export function withFix(payload) {
  if (!payload || typeof payload !== 'object' || payload.ok !== false || payload.fix || typeof payload.error !== 'string') return payload;
  const fix = errorFix({code: payload.code, message: payload.error});
  if (!fix || /How to fix:/.test(payload.error)) return payload;
  return {...payload, error: payload.error.replace(/\s+$/, '') + ' ' + fixText(fix), fix};
}
