import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {replaceRefreshToken, checkGrant, authorisationUrl, READONLY, COMPOSE, GmailAuthorisationError} from '../../src/domain/gmail-authorisation/gmail-authorisation-rules.js';
import {createGmailAuthorisation} from '../../src/application/gmail-authorisation/gmail-authorisation.js';
import {createEnvTokenFile, createGoogleOAuth, createLoopbackCallbacks, startedEnvFile} from '../../src/infrastructure/gmail-authorisation/gmail-authorisation-adapters.js';
import {isOwnPageOnThisComputer, createGmailAuthorisationHandler} from '../../src/interfaces/http/gmail-authorisation-http.js';
import {renderSystemCheck, SYSTEM_CHECK_CSP} from '../../src/interfaces/http/system-check-http.js';

const SETTINGS = {enabled: true, clientId: 'client-1', clientSecret: 'secret-1', fromAddress: 'Me@Example.test', envFile: 'C:/app/.env'};

test('only the refresh-token line changes; BOM, CRLF and other lines are kept', () => {
  const text = '\uFEFFA=1\r\nGMAIL_OAUTH_REFRESH_TOKEN=\'old\'\r\nB=2\r\n';
  assert.equal(replaceRefreshToken(text, 'new-token'), '\uFEFFA=1\r\nGMAIL_OAUTH_REFRESH_TOKEN=\'new-token\'\r\nB=2\r\n');
  assert.throws(() => replaceRefreshToken('A=1\n', 't'), /exactly one GMAIL_OAUTH_REFRESH_TOKEN/);
  assert.throws(() => replaceRefreshToken('GMAIL_OAUTH_REFRESH_TOKEN=a\nGMAIL_OAUTH_REFRESH_TOKEN=b\n', 't'), /exactly one/);
});

test('nothing is saved unless both Gmail permissions, the right mailbox and a usable token came back', () => {
  const good = {grantedScope: `${READONLY} ${COMPOSE} openid`, mailbox: 'me@example.test', expectedMailbox: 'Me@Example.test', refreshToken: '1//abc'};
  assert.doesNotThrow(() => checkGrant(good));
  assert.throws(() => checkGrant({...good, grantedScope: READONLY}), /drafting access was not granted/);
  assert.throws(() => checkGrant({...good, grantedScope: COMPOSE}), /Read-only Gmail access/);
  assert.throws(() => checkGrant({...good, mailbox: 'other@example.test'}), /sign in as Me@Example\.test/);
  assert.throws(() => checkGrant({...good, refreshToken: ''}), /no usable long-term sign-in/);
  assert.throws(() => checkGrant({...good, refreshToken: "a'b"}), GmailAuthorisationError);
  const url = new URL(authorisationUrl({clientId: 'c', account: 'me@example.test', redirectUri: 'http://127.0.0.1:5000/', state: 's', challenge: 'ch'}));
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('prompt'), 'consent');
  assert.equal(url.searchParams.get('scope'), `${COMPOSE} ${READONLY}`);
});

function fakeFlow(overrides = {}) {
  const calls = {exchange: 0, saved: [], applied: [], closed: 0};
  let onRequest, timer;
  const auth = createGmailAuthorisation({
    settings: () => ({...SETTINGS, ...(overrides.settings || {})}),
    callbacks: {open: async o => { onRequest = o.onRequest; return {redirectUri: 'http://127.0.0.1:5555/', close: () => { calls.closed++; }}; }},
    google: {
      exchange: async args => { calls.exchange++; calls.exchangeArgs = args; return overrides.tokens || {scope: `${READONLY} ${COMPOSE}`, refresh_token: '1//new', access_token: 'at'}; },
      mailbox: async () => overrides.mailbox || 'me@example.test'
    },
    tokenFile: {replace: async (file, transform) => { calls.saved.push(transform("GMAIL_OAUTH_REFRESH_TOKEN='old'\n")); return file + '.before-gmail-reset-x'; }},
    applyToken: t => calls.applied.push(t),
    pkce: () => ({verifier: 'v', challenge: 'c', state: 'state-1'}),
    now: () => new Date('2026-12-12T21:00:00Z'),
    setTimer: fn => { timer = fn; return 1; }, clearTimer: () => {}
  });
  return {auth, calls, answer: q => onRequest(q), expire: () => timer()};
}

test('a completed sign-in saves the token, uses it at once and returns to System check', async () => {
  const {auth, calls, answer} = fakeFlow();
  assert.equal(auth.available(), true);
  const {url} = await auth.start({returnTo: 'http://127.0.0.1:3100/system-check'});
  assert.equal(new URL(url).searchParams.get('redirect_uri'), 'http://127.0.0.1:5555/');
  assert.equal((await answer({state: 'wrong', code: 'x'})).status, 400, 'a foreign answer is ignored');
  assert.equal(calls.exchange, 0);
  const done = await answer({state: 'state-1', code: 'code-1'});
  assert.deepEqual(done, {status: 303, redirect: 'http://127.0.0.1:3100/system-check?gmail=reauthorised'});
  assert.equal(calls.exchangeArgs.verifier, 'v');
  assert.deepEqual(calls.saved, ["GMAIL_OAUTH_REFRESH_TOKEN='1//new'\n"]);
  assert.deepEqual(calls.applied, ['1//new']);
  assert.equal(calls.closed, 1);
  assert.match(auth.lastOutcome().message, /no restart is needed/);
  assert.equal(auth.waiting(), false);
});

test('a refused sign-in changes nothing, is reported once and not retried', async () => {
  for (const [overrides, query, pattern] of [
    [{mailbox: 'other@example.test'}, {state: 'state-1', code: 'c'}, /different mailbox/],
    [{tokens: {scope: READONLY, refresh_token: 'r', access_token: 'a'}}, {state: 'state-1', code: 'c'}, /drafting access/],
    [{}, {state: 'state-1', error: 'access_denied'}, /cancelled or blocked/]
  ]) {
    const {auth, calls, answer} = fakeFlow(overrides);
    await auth.start({returnTo: 'http://127.0.0.1:3000/system-check'});
    assert.equal((await answer(query)).redirect, 'http://127.0.0.1:3000/system-check?gmail=failed');
    assert.deepEqual(calls.saved, []);
    assert.deepEqual(calls.applied, []);
    assert.ok(calls.exchange <= 1);
    assert.match(auth.lastOutcome().message, pattern);
  }
});

test('an unfinished sign-in times out, and the button is unavailable without settings', async () => {
  const {auth, expire} = fakeFlow();
  await auth.start({returnTo: 'http://127.0.0.1:3000/system-check'});
  expire();
  assert.match(auth.lastOutcome().message, /within 5 minutes/);
  assert.equal(fakeFlow({settings: {envFile: ''}}).auth.available(), false);
  await assert.rejects(fakeFlow({settings: {enabled: false}}).auth.start({returnTo: 'x'}), /switched off/);
  await assert.rejects(fakeFlow({settings: {envFile: ''}}).auth.start({returnTo: 'x'}), /--env-file/);
});

test('the settings file is backed up beside itself and replaced atomically', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'nmp-gmail-auth-'));
  try {
    const file = path.join(dir, 'production.env');
    writeFileSync(file, "A=1\nGMAIL_OAUTH_REFRESH_TOKEN='old'\n");
    const backup = await createEnvTokenFile({now: () => new Date('2026-12-12T21:00:05.123Z')}).replace(file, t => replaceRefreshToken(t, 'fresh'));
    assert.equal(path.basename(backup), 'production.env.before-gmail-reset-20261212T210005Z');
    assert.equal(readFileSync(backup, 'utf8'), "A=1\nGMAIL_OAUTH_REFRESH_TOKEN='old'\n");
    assert.equal(readFileSync(file, 'utf8'), "A=1\nGMAIL_OAUTH_REFRESH_TOKEN='fresh'\n");
    assert.deepEqual(readdirSync(dir).filter(n => n.endsWith('.tmp')), []);
  } finally { rmSync(dir, {recursive: true, force: true}); }
  assert.equal(startedEnvFile(['--env-file=.env'], 'D:/repo'), path.resolve('D:/repo', '.env'));
  assert.equal(startedEnvFile([], 'D:/repo'), '');
});

test('Google is called once per step, without following redirects, and refusals are explained', async () => {
  const seen = [];
  const google = createGoogleOAuth({fetchImpl: async (url, init) => {
    seen.push({url, redirect: init.redirect});
    if (url.includes('token')) return new Response(JSON.stringify({error: 'invalid_grant'}), {status: 400});
    return new Response(JSON.stringify({emailAddress: 'me@example.test'}), {status: 200});
  }});
  await assert.rejects(google.exchange({code: 'c', verifier: 'v', redirectUri: 'r', clientId: 'i', clientSecret: 's'}), /Token exchange: Google refused \(HTTP 400, invalid_grant\)/);
  assert.equal(await google.mailbox('at'), 'me@example.test');
  assert.deepEqual(seen.map(s => s.redirect), ['error', 'error']);
  assert.equal(seen.length, 2);
});

test('the temporary listener answers on 127.0.0.1 and closes', async () => {
  const listener = await createLoopbackCallbacks().open({onRequest: async q => q.state === 's' ? {status: 303, redirect: 'http://127.0.0.1:3000/system-check?gmail=reauthorised'} : {status: 400, text: 'no'}});
  try {
    assert.match(listener.redirectUri, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    const ok = await fetch(listener.redirectUri + '?state=s&code=c', {redirect: 'manual'});
    assert.equal(ok.status, 303);
    assert.equal(ok.headers.get('location'), 'http://127.0.0.1:3000/system-check?gmail=reauthorised');
    assert.equal((await fetch(listener.redirectUri + '?state=x')).status, 400);
    assert.equal((await fetch(listener.redirectUri + 'other')).status, 404);
  } finally { listener.close(); }
});

const req = (headers, remoteAddress = '127.0.0.1', method = 'POST') => ({method, headers: {host: '127.0.0.1:3100', ...headers}, socket: {remoteAddress}});

test('the button only works from this app on this computer', () => {
  assert.equal(isOwnPageOnThisComputer(req({origin: 'http://127.0.0.1:3100', 'sec-fetch-site': 'same-origin'})), true);
  assert.equal(isOwnPageOnThisComputer(req({origin: 'null', 'sec-fetch-site': 'same-origin'})), true);
  assert.equal(isOwnPageOnThisComputer(req({origin: 'null'})), false);
  assert.equal(isOwnPageOnThisComputer(req({origin: 'https://evil.example', 'sec-fetch-site': 'cross-site'})), false);
  assert.equal(isOwnPageOnThisComputer(req({})), false);
  assert.equal(isOwnPageOnThisComputer(req({origin: 'http://127.0.0.1:3100'}, '192.168.1.5')), false);
});

test('POST starts the sign-in with a redirect to Google; other requests are refused plainly', async () => {
  const sent = [];
  const sendHtml = (res, status, html) => sent.push({status, html});
  const started = [];
  const handler = createGmailAuthorisationHandler({sendHtml, authorisation: {start: async o => { started.push(o); return {url: 'https://accounts.google.com/o/oauth2/v2/auth?x=1'}; }}});
  const res = {writeHead(status, headers) { this.status = status; this.headers = headers; }, end() {}};
  const url = new URL('http://127.0.0.1:3100/maintenance/gmail/reauthorise');
  assert.equal(await handler(req({origin: 'http://127.0.0.1:3100', 'sec-fetch-site': 'same-origin'}), res, url), true);
  assert.equal(res.status, 303);
  assert.equal(res.headers.location, 'https://accounts.google.com/o/oauth2/v2/auth?x=1');
  assert.deepEqual(started, [{returnTo: 'http://127.0.0.1:3100/system-check'}]);
  await handler(req({origin: 'https://evil.example', 'sec-fetch-site': 'cross-site'}), res, url);
  await handler(req({}, '127.0.0.1', 'GET'), res, url);
  assert.deepEqual(sent.map(s => s.status), [403, 405]);
  assert.equal(started.length, 1);
  assert.equal(await handler(req({}), res, new URL('http://127.0.0.1:3100/other')), false);
});

test('System check shows the button only on a failed Gmail sign-in, and the outcome after returning', () => {
  const report = {checkedAt: '2026-12-12T21:00:00.000Z', overall: 'fail', counts: {fail: 1, warn: 0, pass: 0, off: 0},
    groups: [{group: 'Services', items: [{id: 'gmail-token', group: 'Services', label: 'Gmail sign-in', status: 'fail', detail: 'invalid_grant', fix: 'Click Re-authorise Gmail below'}]}]};
  const html = renderSystemCheck(report, {gmail: {available: true, outcome: null, flag: null}});
  assert.match(html, /<form method="post" action="\/maintenance\/gmail\/reauthorise"[^>]*><button type="submit" data-gmail-reauthorise>Re-authorise Gmail<\/button>/);
  assert.doesNotMatch(renderSystemCheck(report, {gmail: {available: false}}), /data-gmail-reauthorise/);
  assert.doesNotMatch(renderSystemCheck({...report, groups: [{group: 'Services', items: [{...report.groups[0].items[0], status: 'pass'}]}]}, {gmail: {available: true}}), /data-gmail-reauthorise/);
  assert.doesNotMatch(renderSystemCheck(report), /data-gmail-reauthorise/);
  const back = renderSystemCheck(report, {gmail: {available: true, flag: 'reauthorised', outcome: {ok: true, message: 'Gmail is re-authorised & in use now'}}});
  assert.match(back, /data-gmail-outcome="reauthorised">Gmail is re-authorised &amp; in use now/);
  assert.match(SYSTEM_CHECK_CSP, /form-action 'self' https:\/\/accounts\.google\.com/);
  assert.match(SYSTEM_CHECK_CSP, /script-src 'none'/);
});

test('the local server wires the button: page, Google redirect and content rule', async t => {
  const {createLocalServer} = await import('../../src/interfaces/http/create-local-server.js');
  const {runSystemCheck} = await import('../../src/application/system-check.js');
  const {once} = await import('node:events');
  const {auth} = fakeFlow();
  const server = createLocalServer({gmailAuthorisation: auth,
    systemCheck: async () => runSystemCheck([{id: 'gmail-token', group: 'Services', label: 'Gmail sign-in', run: async () => ({status: 'fail', detail: 'invalid_grant'})}])});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const page = await fetch(base + '/system-check');
  assert.match(page.headers.get('content-security-policy'), /form-action 'self' https:\/\/accounts\.google\.com/);
  assert.match(await page.text(), /data-gmail-reauthorise/);
  const go = await fetch(base + '/maintenance/gmail/reauthorise', {method: 'POST', redirect: 'manual', headers: {origin: base, 'sec-fetch-site': 'same-origin'}});
  assert.equal(go.status, 303);
  assert.match(go.headers.get('location'), /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
  assert.equal((await fetch(base + '/maintenance/gmail/reauthorise', {method: 'POST', headers: {origin: 'https://evil.example'}})).status, 403);
});
