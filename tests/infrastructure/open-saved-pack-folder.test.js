import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter, once} from 'node:events';
import {mkdtemp, mkdir, rm, symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createApplicationOutputFolder} from '../../src/infrastructure/applications/application-output-folder.js';
import {createExplorerFolderOpener} from '../../src/infrastructure/applications/explorer-folder-opener.js';
import {createDurableReviewStore, createMemoryReviewRepository} from '../../src/application/durable-review-store.js';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {openSavedFolder} from '../../src/interfaces/http/application-export-controls.js';

const code = code => error => error.code === code;
async function temp(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'open-folder-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  return dir;
}
function fakeOpener() { const opened = []; return {opened, async open(folder) { opened.push(folder); return {opened: true}; }}; }
function store() {
  const s = createDurableReviewStore(createMemoryReviewRepository());
  s.set('r', {formData: {jobTitle: 'Project Manager', organisationName: 'Marston Holdings'}, currentDraftPlainText: 'x', currentDraftSubject: 's'});
  return s;
}
async function serve(t, options) {
  const server = createLocalServer(options);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections?.(); await new Promise(r => server.close(r)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return (body, headers = {origin: base}) => fetch(base + '/api/application-reviews/open-folder', {method: 'POST', headers: {'content-type': 'application/json', ...headers}, body: JSON.stringify(body)});
}

test('locate finds only an existing application folder inside the output folder', async t => {
  const dir = await temp(t), folder = createApplicationOutputFolder({folder: dir});
  await mkdir(path.join(dir, 'Marston-Holdings-Project-Manager'));
  assert.equal(path.basename(await folder.locate('Marston-Holdings-Project-Manager')), 'Marston-Holdings-Project-Manager');
  for (const sub of ['..', '../x', 'a/b', 'a\\b', '', '.', 'C:\\Windows']) await assert.rejects(folder.locate(sub), code('OUTPUT_FOLDER_UNSAFE_NAME'), sub);
  await assert.rejects(folder.locate('Not-Saved-Yet'), e => e.code === 'OUTPUT_FOLDER_SUBFOLDER_MISSING' && /no longer exists/.test(e.message));
  await assert.rejects(createApplicationOutputFolder({folder: ''}).locate('x'), code('OUTPUT_FOLDER_NOT_SET'));
});

test('locate refuses a folder that links outside the output folder', async t => {
  const dir = await temp(t), outside = await temp(t);
  try { await symlink(outside, path.join(dir, 'Escape'), 'junction'); } catch { t.skip('links not allowed here'); return; }
  await assert.rejects(createApplicationOutputFolder({folder: dir}).locate('Escape'), code('OUTPUT_FOLDER_UNSAFE_NAME'));
});

test('open-folder opens the review own saved folder, from a local same-origin page only', async t => {
  const dir = await temp(t), opener = fakeOpener();
  await mkdir(path.join(dir, 'Marston-Holdings-Project-Manager'));
  const post = await serve(t, {applicationReviewStore: store(), applicationOutputFolder: createApplicationOutputFolder({folder: dir}), folderOpener: opener});
  for (const headers of [{origin: 'https://evil.test'}, {}, {origin: 'http://127.0.0.1:1'}]) assert.equal((await post({reviewId: 'r'}, headers)).status, 403);
  assert.deepEqual(opener.opened, []);
  const response = await post({reviewId: 'r'}), data = await response.json();
  assert.equal(response.status, 200, JSON.stringify(data));
  assert.equal(opener.opened.length, 1);
  assert.equal(path.basename(opener.opened[0]), 'Marston-Holdings-Project-Manager');
  assert.equal(data.folder, opener.opened[0]);
});

test('open-folder never takes a path from the request', async t => {
  const dir = await temp(t), opener = fakeOpener();
  const post = await serve(t, {applicationReviewStore: store(), applicationOutputFolder: createApplicationOutputFolder({folder: dir}), folderOpener: opener});
  for (const body of [{reviewId: 'r', folder: 'C:\\Windows'}, {folder: dir}, {reviewId: '../r'}, ['r']]) assert.equal((await post(body)).status, 400, JSON.stringify(body));
  assert.equal((await post({reviewId: 'missing'})).status, 404);
  const gone = await post({reviewId: 'r'});
  assert.equal(gone.status, 404);
  assert.match((await gone.json()).error, /no longer exists/);
  assert.deepEqual(opener.opened, []);
});

test('Explorer opener starts explorer.exe without a shell, with the folder as its only argument', async () => {
  const calls = [];
  const spawnImpl = (file, args, options) => { calls.push({file, args, options}); const child = new EventEmitter(); child.unref = () => {}; queueMicrotask(() => child.emit('spawn')); return child; };
  const opener = createExplorerFolderOpener({platform: 'win32', spawnImpl, systemRoot: 'C:\\Windows'});
  assert.deepEqual(await opener.open('D:\\JobApplications\\Marston-Holdings-Project-Manager'), {opened: true});
  assert.equal(calls[0].file, 'C:\\Windows\\explorer.exe');
  assert.deepEqual(calls[0].args, ['D:\\JobApplications\\Marston-Holdings-Project-Manager']);
  assert.equal(calls[0].options.shell, false);
  for (const bad of ['', 'relative\\x', '/select,C:\\x', 'D:\\a,b', 'D:\\a"b']) await assert.rejects(opener.open(bad), code('FOLDER_OPEN_UNSAFE'), bad);
  assert.equal(calls.length, 1);
});

test('Explorer opener does nothing off Windows and reports a failed start', async () => {
  let started = false;
  await assert.rejects(createExplorerFolderOpener({platform: 'linux', spawnImpl: () => { started = true; }}).open('D:\\x'), e => e.code === 'FOLDER_OPEN_UNSUPPORTED' && /only available on Windows/.test(e.message));
  assert.equal(started, false);
  const failing = () => { const child = new EventEmitter(); queueMicrotask(() => child.emit('error', new Error('ENOENT'))); return child; };
  await assert.rejects(createExplorerFolderOpener({platform: 'win32', spawnImpl: failing}).open('D:\\x'), code('FOLDER_OPEN_FAILED'));
});

test('client sends only the review id to open the folder', async () => {
  let sent;
  await openSavedFolder({reviewId: 'r', fetchImpl: async (route, init) => { sent = {route, body: JSON.parse(init.body)}; return {ok: true, json: async () => ({ok: true, folder: 'X'})}; }});
  assert.deepEqual(sent, {route: '/api/application-reviews/open-folder', body: {reviewId: 'r'}});
  await assert.rejects(openSavedFolder({reviewId: 'r', fetchImpl: async () => ({ok: false, json: async () => ({ok: false, error: 'The folder no longer exists.'})})}), /no longer exists/);
});
