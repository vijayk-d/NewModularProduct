// Re-authorise Gmail from the System check page, without stopping JobApp.
// Same flow as tools/maintenance/gmail_read_access.py --reset: Google sign-in with PKCE, answered on a temporary
// 127.0.0.1 listener; checks permissions and mailbox; backs up the settings file and replaces only the refresh token;
// then the running app uses the new token. One attempt per click: no retry. Nothing is ever sent from the mailbox.
import {authorisationUrl, checkGrant, replaceRefreshToken, GmailAuthorisationError} from '../../domain/gmail-authorisation/gmail-authorisation-rules.js';

export {GmailAuthorisationError};

export function createGmailAuthorisation({settings, callbacks, google, tokenFile, applyToken, pkce, now = () => new Date(), timeoutMs = 5 * 60 * 1000, setTimer = setTimeout, clearTimer = clearTimeout}) {
  let pending = null, outcome = null;

  const finish = (ok, message) => {
    if (pending) { clearTimer(pending.timer); pending.listener.close(); }
    const returnTo = pending?.returnTo;
    pending = null;
    outcome = {ok, message, at: now().toISOString()};
    return returnTo;
  };

  async function complete(query, current) {
    const s = settings();
    const tokens = await google.exchange({code: query.code, verifier: current.verifier, redirectUri: current.redirectUri, clientId: s.clientId, clientSecret: s.clientSecret});
    const mailbox = await google.mailbox(tokens.access_token);
    checkGrant({grantedScope: tokens.scope, mailbox, expectedMailbox: s.fromAddress, refreshToken: tokens.refresh_token});
    const backup = await tokenFile.replace(s.envFile, text => replaceRefreshToken(text, tokens.refresh_token));
    applyToken(tokens.refresh_token);
    return backup;
  }

  async function onRequest(query) {
    const current = pending;
    if (!current || query.state !== current.state) return {status: 400, text: 'This sign-in answer does not match the one JobApp started. Go back to JobApp and click Re-authorise Gmail again.'};
    current.answered = true;
    let ok = false, message;
    try {
      if (query.error) throw new GmailAuthorisationError('Google sign-in was cancelled or blocked. Nothing changed.');
      if (!query.code) throw new GmailAuthorisationError('Google returned no authorisation code. Nothing changed.');
      const backup = await complete(query, current);
      ok = true;
      message = `Gmail is re-authorised and in use now; no restart is needed. The previous settings file was kept as ${backup}.`;
    } catch (error) {
      message = error instanceof GmailAuthorisationError ? error.message : `Re-authorising Gmail failed (${error?.code || error?.name || 'unexpected error'}). Nothing changed; click Re-authorise Gmail again, or use the Maintenance page command.`;
    }
    const returnTo = finish(ok, message);
    return {status: 303, redirect: `${returnTo}?gmail=${ok ? 'reauthorised' : 'failed'}`};
  }

  return {
    available() {
      const s = settings();
      return Boolean(s.enabled && s.clientId && s.clientSecret && s.fromAddress && s.envFile);
    },
    async start({returnTo}) {
      const s = settings();
      if (!s.enabled) throw new GmailAuthorisationError('Gmail is switched off, so there is nothing to re-authorise.');
      if (!s.clientId || !s.clientSecret || !s.fromAddress) throw new GmailAuthorisationError('GMAIL_OAUTH_CLIENT_ID, GMAIL_OAUTH_CLIENT_SECRET and GMAIL_FROM_ADDRESS must be in the settings file first.');
      if (!s.envFile) throw new GmailAuthorisationError('JobApp was not started with a settings file (--env-file), so the new sign-in could not be saved. Use the Maintenance page command instead.');
      if (pending) { clearTimer(pending.timer); pending.listener.close(); pending = null; }
      const {verifier, challenge, state} = pkce();
      const listener = await callbacks.open({onRequest});
      pending = {state, verifier, returnTo, listener, redirectUri: listener.redirectUri,
        timer: setTimer(() => { if (pending?.state === state && !pending.answered) finish(false, 'Google sign-in was not completed within 5 minutes. Nothing changed; click Re-authorise Gmail to try again.'); }, timeoutMs)};
      return {url: authorisationUrl({clientId: s.clientId, account: s.fromAddress, redirectUri: listener.redirectUri, state, challenge})};
    },
    lastOutcome: () => outcome,
    waiting: () => Boolean(pending)
  };
}
