// "Add an advert from any job site": picking a recruiter's email from Gmail (read-only) and reading its details locally.
// Fake Gmail readers and a fake worker process only: nothing is spawned and no network is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import {interpretRecruiterEmail, splitSender, domainOrganisation, gmailAfterDate, createGmailAdvertPicker, pickerDays} from '../../src/application/recruiter-email-advert.js';
import {readRecentEmailThreads, readEmailThread} from '../../src/application/gmail-reply-reader.js';
import {normalizeWebImport, createMemoryWebAdvertRepository} from '../../src/application/web-advert-import.js';
import {createJobImportService, createMemoryJobImportRepository} from '../../src/application/linkedin-job-import.js';
import {createJobImportHandler} from '../../src/interfaces/http/job-import-http.js';
import {applyImportedJob} from '../../src/interfaces/http/job-import-controls.js';
import {withFix} from '../../src/domain/errors/error-fixes.js';

const ME = 'me@example.test', SAM = 'sam@agency.test';
const EMAIL = [
  'Hi Vijay,',
  '',
  'I hope you are well. I am recruiting for a Delivery Lead on behalf of Northwind Insurance, a contract role in London.',
  '',
  'Role: Delivery Lead',
  'Location: London',
  'Rate: £600 - £650 per day',
  'Duration: 6 months initial',
  'Start: ASAP',
  'Ref: JN-123456',
  '',
  'The role leads three agile teams delivering a claims platform, working with product owners and architects. Hybrid, two days a week in the office. Outside IR35.',
  '',
  'Kind regards,',
  'Sam Recruiter',
  'Senior Consultant, Example Talent'
].join('\n');
const message = (extra = {}) => ({threadId: 't1', messageId: 'm1', fromName: 'Sam Recruiter | Example Talent', fromAddress: 'Sam.Recruiter@example-talent.co.uk', replyTo: '',
  subject: 'Contract opportunity - Delivery Lead - London', date: 'Mon, 7 Dec 2026 09:00:00 +0000', text: EMAIL, ...extra});

test('a recruiter email fills the recruiter, agency, named end client, role, location, rate and reference', () => {
  const {fields, found, warnings} = interpretRecruiterEmail(message());
  assert.equal(fields.recruiterName, 'Sam Recruiter');
  assert.equal(fields.recruiterEmail, 'sam.recruiter@example-talent.co.uk');
  assert.equal(fields.agencyName, 'Example Talent');
  assert.equal(fields.endClient, 'Northwind Insurance');
  assert.equal(fields.jobTitle, 'Delivery Lead');
  assert.equal(fields.location, 'London, Hybrid (two days a week in the office)');
  assert.equal(fields.payText, '£600 - £650 per day, Outside IR35');
  assert.equal(fields.jobReference, 'JN-123456');
  assert.match(fields.jobDescriptionText, /three agile teams/);
  assert.deepEqual(warnings, []);
  const labels = Object.fromEntries(found.map(f => [f.label, f.value]));
  assert.equal(labels['Contract type'], 'Contract');
  assert.equal(labels.Duration, '6 months initial');
  assert.equal(labels.Start, 'ASAP');
});

test('a named end client stops at the full stop and never runs into the next line', () => {
  const text = 'Delivery Lead role leading agile teams across a programme of change, on behalf of Northwind Insurance.\n\nKind regards,\nSam Recruiter';
  assert.equal(interpretRecruiterEmail(message({text})).fields.endClient, 'Northwind Insurance');
});

test('the end client is never guessed: a vague or confidential client stays blank', () => {
  for (const line of ['Client: Confidential', 'Client: a leading insurer', 'I am working on behalf of a large bank.', 'My client is a global retailer.']) {
    const {fields, found} = interpretRecruiterEmail(message({text: line + '\n\n' + 'Delivery Lead role leading agile teams across a programme of change. '.repeat(2)}));
    assert.equal(fields.endClient, '', line);
    assert.match(found.find(f => f.label === 'End client').value, /never guessed/);
  }
});

test('the role comes from the subject when the email has no labelled role, and the agency from the sender domain', () => {
  const {fields} = interpretRecruiterEmail(message({fromName: 'Alex Morgan', fromAddress: 'alex@harveynash.com', subject: 'RE: Urgent requirement: Scrum Master | £550/day | Remote',
    text: 'Hello, Harvey Nash have a fully remote Scrum Master contract. '.repeat(3)}));
  assert.equal(fields.jobTitle, 'Scrum Master');
  assert.equal(fields.agencyName, 'Harvey Nash');
  assert.equal(fields.recruiterName, 'Alex Morgan');
  assert.equal(fields.location, 'Remote');
  assert.equal(fields.payText, '£550/day');
  assert.equal(fields.jobReference, '');
});

test('sender names are split into person and organisation, and free mail gives no agency', () => {
  assert.deepEqual(splitSender('"Sam Recruiter (Example Talent)"'), {name: 'Sam Recruiter', org: 'Example Talent'});
  assert.deepEqual(splitSender('Recruiter, Sam'), {name: 'Sam Recruiter', org: ''});
  assert.deepEqual(splitSender('Example Recruitment'), {name: '', org: 'Example Recruitment'});
  assert.equal(domainOrganisation('sam@gmail.com', 'text'), '');
  assert.equal(domainOrganisation('sam@mail.example-talent.co.uk', ''), 'Example Talent');
  const {fields, warnings} = interpretRecruiterEmail(message({fromName: 'Example Recruitment', fromAddress: 'jobs@gmail.com', text: 'Short note.\n\nKind regards,\nJo Bloggs'}));
  assert.equal(fields.recruiterName, 'Jo Bloggs', 'name from the sign-off');
  assert.equal(fields.agencyName, 'Example Recruitment');
  assert.match(warnings.join(' '), /attachment/);
});

test('a no-reply sender uses the Reply-To address for the recruiter', () => {
  assert.equal(interpretRecruiterEmail(message({fromAddress: 'no-reply@agency.test', replyTo: 'Jo@Agency.test'})).fields.recruiterEmail, 'jo@agency.test');
});

test('the fields read from an email save as a recruiter-email advert, with the rate and reference kept and applied', () => {
  const {fields} = interpretRecruiterEmail(message());
  const p = normalizeWebImport({channel: 'recruiter-email', ...fields});
  assert.equal(p.channel, 'recruiter-email');
  assert.match(p.jobAdvertLink, /^https:\/\/recruiter-email\.invalid\/advert\/[a-f0-9]{16}$/);
  assert.equal(p.pay.text, '£600 - £650 per day, Outside IR35');
  assert.equal(p.jobReference, 'JN-123456');
  const plain = normalizeWebImport({channel: 'recruiter-email', ...fields, payText: '', jobReference: ''});
  assert.equal('pay' in plain, false, 'no empty extras, so older adverts keep their content hash');
  assert.equal('jobReference' in plain, false);
  assert.throws(() => normalizeWebImport({channel: 'recruiter-email', ...fields, jobReference: 'A\nB'}), /single line/);
  const values = {};
  const form = {elements: {namedItem: n => (values[n] ??= {value: '', dispatchEvent() {}})}};
  assert.equal(applyImportedJob(form, {...p, importId: 'web-import-1', revision: 1}), true);
  assert.equal(values.jobReference.value, 'JN-123456');
  assert.equal(values.advertiserRelationship.value, 'recruitment-intermediary');
  assert.equal(values.organisationName.value, 'Example Talent');
});

test('Gmail search date is two weeks back, in Gmail format', () => {
  assert.equal(gmailAfterDate(new Date('2026-12-09T10:00:00Z')), '2026/11/25');
});

function fakeReader({threads = {ok: true, mailbox: ME, threads: [{threadId: 't1', subject: 'Delivery Lead', fromName: 'Sam', fromAddress: 'sam@agency.test', latestDate: 5, messageCount: 2}, {threadId: 'bad id!'}]},
  thread = {ok: true, mailbox: ME, messages: [message()]}} = {}) {
  const calls = [];
  return {calls, mailbox: ME, listThreads: async a => { calls.push(['list', a]); return threads; }, readThread: async a => { calls.push(['read', a]); return thread; }};
}

test('the picker searches your Gmail only for the one sender address you give, the last two weeks, one call per click', async () => {
  const reader = fakeReader(), picker = createGmailAdvertPicker({...reader, now: () => new Date('2026-12-09T10:00:00Z')});
  assert.deepEqual(picker.status(), {enabled: true, mailbox: ME, days: 14, minDays: 1, maxDays: 90});
  for (const bad of ['', 'sam', '@agency.test', 'sam@agency.test OR in:sent', 'x" OR (', ME, ' ME@Example.test '])
    await assert.rejects(picker.list({fromAddress: bad}), e => e.code === 'GMAIL_INVALID_REQUEST' && e.statusCode === 400, bad);
  assert.equal(reader.calls.length, 0, 'nothing read without one full recruiter address');
  const listed = await picker.list({fromAddress: ' Sam@Agency.test '});
  assert.deepEqual(reader.calls[0], ['list', {after: '2026/11/25', fromAddress: SAM, expectedAddress: ME}]);
  assert.equal(listed.fromAddress, SAM);
  assert.deepEqual(listed.threads.map(t => t.threadId), ['t1'], 'a malformed thread ID is dropped');
  const read = await picker.read({fromAddress: SAM, threadId: 't1'});
  assert.deepEqual(reader.calls[1], ['read', {threadId: 't1', fromAddress: SAM, expectedAddress: ME}]);
  assert.equal(read.email.subject, 'Contract opportunity - Delivery Lead - London');
  assert.equal(read.fields.jobTitle, 'Delivery Lead');
  await assert.rejects(picker.read({fromAddress: SAM, threadId: '../x'}), e => e.statusCode === 400);
  assert.equal(reader.calls.length, 2);
});

test('Gmail failures are passed on with a "How to fix" code, never retried', async () => {
  for (const [code, mapped] of [['SCOPE_MISSING', 'GMAIL_SCOPE_MISSING'], ['SENDER_MISMATCH', 'GMAIL_MAILBOX_MISMATCH'], ['READ_FAILED', 'GMAIL_READ_FAILED'], ['READ_TIMEOUT', 'GMAIL_READ_FAILED']]) {
    const reader = fakeReader({threads: {ok: false, code, error: 'Gmail could not be read.'}});
    await assert.rejects(createGmailAdvertPicker(reader).list({fromAddress: SAM}), e => e.code === mapped);
    assert.equal(reader.calls.length, 1, code + ' is not retried');
  }
  assert.match(withFix({ok: false, code: 'GMAIL_READ_FAILED', error: 'Gmail could not be read.'}).error, /How to fix: .*Gmail sign-in/);
  assert.match(withFix({ok: false, code: 'GMAIL_READ_DISABLED', error: 'Off.'}).error, /ENABLE_GMAIL=true/);
  const off = createGmailAdvertPicker({mailbox: ME, listThreads: null, readThread: null});
  assert.equal(off.status().enabled, false);
  await assert.rejects(off.list({fromAddress: SAM}), e => e.code === 'GMAIL_READ_DISABLED');
});

const service = () => createJobImportService(createMemoryJobImportRepository(), {webRepo: createMemoryWebAdvertRepository()});
async function invoke(gmailPicker, {method = 'POST', route, payload = {}, origin = 'http://127.0.0.1:3000', remote = '127.0.0.1'} = {}) {
  const req = Readable.from([Buffer.from(JSON.stringify(payload))]);
  req.method = method; req.headers = {host: '127.0.0.1:3000', 'content-type': 'application/json', origin}; req.socket = {remoteAddress: remote};
  let status, data;
  await createJobImportHandler({service: service(), getReview: () => null, sendJson: (r, code, d) => { status = code; data = d; }, sendText() {}, gmailPicker})(req, {}, new URL('http://127.0.0.1:3000' + route));
  return {status, data};
}

test('the Gmail picker routes are local, same-origin, read-only and off without Gmail', async () => {
  const picker = createGmailAdvertPicker(fakeReader());
  const status = await invoke(picker, {method: 'GET', route: '/api/job-imports/gmail/status'});
  assert.deepEqual([status.status, status.data.enabled, status.data.mailbox], [200, true, ME]);
  const listed = await invoke(picker, {route: '/api/job-imports/gmail/threads', payload: {fromAddress: SAM}});
  assert.equal(listed.status, 200); assert.equal(listed.data.threads[0].subject, 'Delivery Lead');
  const read = await invoke(picker, {route: '/api/job-imports/gmail/thread', payload: {fromAddress: SAM, threadId: 't1'}});
  assert.equal(read.status, 200); assert.equal(read.data.fields.recruiterName, 'Sam Recruiter');
  assert.equal((await invoke(picker, {route: '/api/job-imports/gmail/threads', payload: {fromAddress: 'x@y.test OR in:sent'}})).status, 400);
  assert.equal((await invoke(picker, {route: '/api/job-imports/gmail/threads', payload: {fromAddress: SAM}, origin: 'https://evil.test'})).status, 403);
  assert.equal((await invoke(picker, {route: '/api/job-imports/gmail/threads', payload: {fromAddress: SAM}, remote: '10.0.0.5'})).status, 403);
  assert.equal((await invoke(null, {method: 'GET', route: '/api/job-imports/gmail/status'})).data.enabled, false);
  const off = await invoke(null, {route: '/api/job-imports/gmail/threads', payload: {fromAddress: SAM}});
  assert.deepEqual([off.status, off.data.code], [503, 'GMAIL_READ_DISABLED']);
});

// A fake worker process: records the request it was given and answers with the canned stdout.
function fakeSpawn(stdout, seen) {
  return () => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter(); child.stdout.setEncoding = () => {}; child.stderr = new EventEmitter(); child.kill = () => {};
    child.stdin = {on() {}, end(text) { seen.push(JSON.parse(text)); setImmediate(() => { child.stdout.emit('data', stdout); child.emit('close', 0); }); }};
    return child;
  };
}

test('the Node side asks the read-only worker for recent threads and one thread, and checks the mailbox it answers for', async () => {
  const seen = [];
  const listed = await readRecentEmailThreads({after: '2026/11/25', fromAddress: SAM, expectedAddress: ME, env: {}, spawnImpl: fakeSpawn(JSON.stringify({ok: true, mailbox: ME, threads: []}), seen)});
  assert.equal(listed.ok, true);
  assert.deepEqual(seen[0], {action: 'list_recent_threads', after: '2026/11/25', fromAddress: SAM, expectedAddress: ME});
  const read = await readEmailThread({threadId: 't1', fromAddress: SAM, expectedAddress: ME, env: {}, spawnImpl: fakeSpawn(JSON.stringify({ok: true, mailbox: ME, messages: [message()]}), seen)});
  assert.equal(read.messages[0].messageId, 'm1');
  assert.deepEqual(seen[1], {action: 'read_thread', threadId: 't1', fromAddress: SAM, expectedAddress: ME});
  const wrong = await readEmailThread({threadId: 't1', expectedAddress: ME, env: {}, spawnImpl: fakeSpawn(JSON.stringify({ok: true, mailbox: 'other@x.test', messages: []}), seen)});
  assert.deepEqual([wrong.ok, wrong.code], [false, 'READ_FAILED']);
});

test('you choose how far back the picker searches: 14 days by default, a whole number from 1 to 90', async () => {
  assert.equal(pickerDays(undefined), 14);
  assert.equal(pickerDays(''), 14);
  assert.equal(pickerDays(30), 30);
  assert.equal(pickerDays('90'), 90);
  for (const bad of [0, 91, 2.5, 'x', -1]) assert.throws(() => pickerDays(bad), e => e.code === 'GMAIL_INVALID_REQUEST' && e.statusCode === 400, String(bad));
  const reader = fakeReader(), picker = createGmailAdvertPicker({...reader, now: () => new Date('2026-12-09T10:00:00Z')});
  const listed = await picker.list({fromAddress: SAM, days: 30});
  assert.equal(reader.calls[0][1].after, '2026/11/09');
  assert.equal(listed.days, 30);
  await assert.rejects(picker.list({fromAddress: SAM, days: 365}), e => e.statusCode === 400);
  assert.equal(reader.calls.length, 1, 'nothing read for an out-of-range number of days');
});
