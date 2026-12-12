// Pure rules for re-authorising Gmail from the app (same rules as tools/maintenance/gmail_read_access.py --reset).
export const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const READONLY = 'https://www.googleapis.com/auth/gmail.readonly';
export const COMPOSE = 'https://www.googleapis.com/auth/gmail.compose';
export const REQUIRED_SCOPES = Object.freeze([COMPOSE, READONLY]);
const TOKEN_LINE = /^\s*(?:export\s+)?GMAIL_OAUTH_REFRESH_TOKEN\s*=/;

export class GmailAuthorisationError extends Error {}
const require = (ok, message) => { if (!ok) throw new GmailAuthorisationError(message); };

export function authorisationUrl({clientId, account, redirectUri, state, challenge}) {
  const q = new URLSearchParams({client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: REQUIRED_SCOPES.join(' '), state,
    code_challenge: challenge, code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', login_hint: account});
  return `${AUTH_URL}?${q}`;
}

// Checks Google's answer before anything is saved: both Gmail permissions granted, the right mailbox, a usable token.
export function checkGrant({grantedScope, mailbox, expectedMailbox, refreshToken}) {
  const granted = new Set(String(grantedScope || '').split(/\s+/).filter(Boolean));
  require(granted.has(READONLY), 'Read-only Gmail access was not granted. Try again and tick every Gmail permission on the Google screen. Nothing changed.');
  require(granted.has(COMPOSE), 'Gmail drafting access was not granted. Try again and tick every Gmail permission on the Google screen. Nothing changed.');
  require(String(mailbox || '').toLowerCase() === String(expectedMailbox || '').toLowerCase(),
    `You signed in as a different mailbox. Try again and sign in as ${expectedMailbox}. Nothing changed.`);
  require(typeof refreshToken === 'string' && refreshToken && refreshToken.length <= 4096 && !/[\r\n\0'"]/.test(refreshToken),
    'Google returned no usable long-term sign-in. Try again; if it repeats, use the Maintenance page command. Nothing changed.');
}

// The settings file with only the GMAIL_OAUTH_REFRESH_TOKEN line replaced. Keeps the BOM, the line endings and every other line.
export function replaceRefreshToken(text, token) {
  const bom = text.startsWith('﻿'), crlf = text.includes('\r\n');
  const lines = (bom ? text.slice(1) : text).replace(/\r\n/g, '\n').split('\n');
  const hits = lines.map((l, i) => TOKEN_LINE.test(l) ? i : -1).filter(i => i >= 0);
  require(hits.length === 1, 'The settings file must contain exactly one GMAIL_OAUTH_REFRESH_TOKEN line. Nothing changed.');
  lines[hits[0]] = `GMAIL_OAUTH_REFRESH_TOKEN='${token}'`;
  const out = lines.join('\n');
  return (bom ? '﻿' : '') + (crlf ? out.replace(/\n/g, '\r\n') : out);
}

export function backupName(fileName, now) {
  return `${fileName}.before-gmail-reset-${now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}`;
}
