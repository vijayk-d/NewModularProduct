// Adapters for re-authorising Gmail: the temporary sign-in listener, Google's token and profile endpoints, PKCE values
// and the settings file. Each Google call is made once (no retry) and never follows a redirect.
import http from 'node:http';
import {createHash, randomBytes} from 'node:crypto';
import {readFile, writeFile, rename} from 'node:fs/promises';
import path from 'node:path';
import {GmailAuthorisationError, backupName} from '../../domain/gmail-authorisation/gmail-authorisation-rules.js';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const PROFILE_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/profile';

export function createPkce() {
  return () => {
    const verifier = randomBytes(48).toString('base64url');
    return {verifier, challenge: createHash('sha256').update(verifier).digest('base64url'), state: randomBytes(32).toString('base64url')};
  };
}

// A listener on 127.0.0.1 with a free port, for Google's answer (the redirect Google allows for desktop clients).
export function createLoopbackCallbacks({host = '127.0.0.1'} = {}) {
  return {
    open({onRequest}) {
      return new Promise((resolve, reject) => {
        const server = http.createServer(async (req, res) => {
          const url = new URL(req.url, `http://${host}`);
          if (req.method !== 'GET' || url.pathname !== '/') { res.writeHead(404, {'content-type': 'text/plain; charset=utf-8'}); res.end('Not found.'); return; }
          const answer = await onRequest(Object.fromEntries(url.searchParams));
          if (answer.redirect) res.writeHead(303, {location: answer.redirect, 'cache-control': 'no-store'});
          else res.writeHead(answer.status || 200, {'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store'});
          res.end(answer.text || '');
        });
        server.once('error', reject);
        server.listen(0, host, () => {
          const {port} = server.address();
          resolve({redirectUri: `http://${host}:${port}/`, close: () => server.close()});
        });
      });
    }
  };
}

export function createGoogleOAuth({fetchImpl = globalThis.fetch, timeoutMs = 15000} = {}) {
  const call = async (url, init, stage) => {
    let response;
    try { response = await fetchImpl(url, {...init, redirect: 'error', signal: AbortSignal.timeout(timeoutMs)}); }
    catch { throw new GmailAuthorisationError(`${stage}: Google did not answer. Check the internet connection, then click Re-authorise Gmail again. Nothing changed.`); }
    let body = {};
    try { body = await response.json(); } catch { body = {}; }
    if (!response.ok) {
      const reason = String(body?.error || '').replace(/[^a-z_]/gi, '').slice(0, 40);
      throw new GmailAuthorisationError(`${stage}: Google refused (HTTP ${response.status}${reason ? ', ' + reason : ''}). Nothing changed.`);
    }
    return body;
  };
  return {
    exchange: ({code, verifier, redirectUri, clientId, clientSecret}) => call(TOKEN_URL, {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({grant_type: 'authorization_code', code, code_verifier: verifier, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri}).toString()}, 'Token exchange'),
    mailbox: async accessToken => String((await call(PROFILE_URL, {headers: {authorization: `Bearer ${accessToken}`}}, 'Mailbox check')).emailAddress || '')
  };
}

// Reads the settings file, keeps a dated copy beside it and swaps in the new content atomically.
// Refuses when the file changed while the person was signing in.
export function createEnvTokenFile({now = () => new Date(), random = () => randomBytes(8).toString('hex')} = {}) {
  return {
    async replace(file, transform) {
      const before = await readFile(file, 'utf8');
      const updated = transform(before);
      if (await readFile(file, 'utf8') !== before) throw new GmailAuthorisationError('The settings file changed during sign-in. Nothing was overwritten; click Re-authorise Gmail again.');
      const backup = path.join(path.dirname(file), backupName(path.basename(file), now()));
      await writeFile(backup, before, {encoding: 'utf8', flag: 'wx'});
      const tmp = `${file}.${random()}.tmp`;
      await writeFile(tmp, updated, {encoding: 'utf8', flag: 'wx'});
      await rename(tmp, file);
      return backup;
    }
  };
}

// The settings file this process was started with (node --env-file=...), or ''.
export function startedEnvFile(execArgv = process.execArgv, cwd = process.cwd()) {
  const arg = execArgv.find(a => a.startsWith('--env-file='));
  return arg ? path.resolve(cwd, arg.slice('--env-file='.length)) : '';
}
