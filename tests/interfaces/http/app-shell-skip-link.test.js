import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {injectShell} from '../../../src/interfaces/http/app-shell.js';
import {createLocalServer} from '../../../src/interfaces/http/create-local-server.js';

const wrap = (body) => `<!doctype html><html lang="en"><head><title>T</title></head><body>${body}</body></html>`;

test('the skip link comes first and targets the main content, which can take focus', () => {
  const out = injectShell(wrap('<main class="x">Hi</main>'), '/', {NMP_ENV: 'development'});
  assert.match(out, /<body data-nmp-env="development"><a class="nmp-skip" href="#nmp-main">Skip to content<\/a><header class="nmp-shell"/);
  assert.match(out, /<main id="nmp-main" tabindex="-1" class="x">/);
});

test("a main that already has an id keeps it and the skip link uses it", () => {
  const out = injectShell(wrap('<main id="content" tabindex="-1">Hi</main>'), '/', {});
  assert.match(out, /href="#content">Skip to content/);
  assert.match(out, /<main id="content" tabindex="-1">/);
  assert.doesNotMatch(out, /nmp-main/);
});

test('a page without a main has no skip link', () => {
  const out = injectShell(wrap('<div>Hi</div>'), '/', {});
  assert.doesNotMatch(out, /nmp-skip/);
});

test('the shell stylesheet also carries the page kit and the phone-width bar rules', async (t) => {
  const server = createLocalServer(); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const css = await (await fetch(`http://127.0.0.1:${server.address().port}/app-shell.css`)).text();
  assert.match(css, /\.nmp-shell-spacer\{height:var\(--nmp-shell-h\)\}/);
  assert.match(css, /\.nmp-skip:focus/);
  for (const rule of ['.nmp-page-header', '.nmp-card', '.nmp-button--danger', '.nmp-status--error', '.nmp-table-wrap']) assert.ok(css.includes(rule), rule);
});
