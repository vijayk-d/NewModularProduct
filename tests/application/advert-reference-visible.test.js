import test from 'node:test';
import assert from 'node:assert/strict';
import {composeOutreachLetter, roleReference} from '../../src/application/compose-outreach-letter.js';
import {renderLinkedRoleOpening, canonicalLinkedOpeningPlain} from '../../src/domain/shared/linked-role-opening.js';
import {prepareDraftSnapshot, withAdvertReferenceLine} from '../../src/application/outreach-message-snapshot.js';
import {coverLetterBudget} from '../../src/application/cover-letter-budget.js';

// Synthetic adverts and letters only. No network.
const linkedIn = 'https://www.linkedin.com/jobs/view/4242123456/';
const compose = extra => composeOutreachLetter({draft: 'I led delivery across teams.\n\nI am a strong fit for the role.', jobTitle: 'Delivery Manager', organisationName: 'Example Engineering', advertUrl: linkedIn, candidateName: 'Test Person', ...extra});
const opening = letter => letter.split('\n\n')[1];

test('the opening names the LinkedIn job number and location in plain words and keeps the advert address', () => {
  const letter = compose({jobLocation: 'London, United Kingdom (Hybrid)'});
  assert.equal(opening(letter), 'I am applying for the Delivery Manager opportunity at Example Engineering (LinkedIn job 4242123456, London, United Kingdom).\nRole details: ' + linkedIn);
});

test('another job site uses the vacancy reference; with neither, nothing is added', () => {
  assert.equal(roleReference(new URL('https://www.reed.co.uk/jobs/delivery/555'), 'ABC-12', 'Leeds'), ' (reference ABC-12, Leeds)');
  assert.equal(roleReference(new URL('https://www.reed.co.uk/jobs/delivery/555'), '', ''), '');
  assert.equal(roleReference('https://www.linkedin.com/jobs/search/?currentJobId=98765432', '', ''), ' (LinkedIn job 98765432)');
  assert.match(opening(compose({advertUrl: 'https://www.reed.co.uk/jobs/delivery/555'})), /Example Engineering\.\nRole details:/);
});

test('a recruiter emailed advert still has no link and no reference', () => {
  const letter = compose({advertUrl: 'https://recruiter-email.invalid/advert/0123456789abcdef', jobLocation: 'London'});
  assert.equal(opening(letter), 'Thank you for getting in touch about the Delivery Manager opportunity. I would like to be considered for it.');
});

test('the role title stays linked in the email when the reference follows it, with or without an organisation', () => {
  for (const extra of [{jobLocation: 'Manchester'}, {organisationName: '', allowUnknownOrganisation: true, jobLocation: 'Manchester'}]) {
    const letter = compose(extra), html = renderLinkedRoleOpening(letter);
    assert.ok(html, 'opening recognised');
    assert.ok(html.includes('<a href="' + linkedIn + '" target="_blank" rel="noopener noreferrer">Delivery Manager</a>'));
    assert.ok(html.includes('(LinkedIn job 4242123456, Manchester).'));
    assert.equal(canonicalLinkedOpeningPlain(letter), letter);
  }
});

test('the length budget counts the same opening the letter will have', () => {
  const base = {protectOutreachStructure: true, applicationJobTitle: 'Delivery Manager', organisationName: 'Example Engineering', jobAdvertLink: linkedIn, candidateDisplayName: 'Test Person', letterLengthMode: 'standard'};
  assert.ok(coverLetterBudget({...base, jobLocation: 'London, United Kingdom'}).protectedWords > coverLetterBudget(base).protectedWords);
});

const html = 'Dear {{firstname}},<br><br>I am applying for the <a href="' + linkedIn + '">Delivery Manager</a> opportunity.<br><br>I led delivery.<br><br>Warm regards,<br>Test Person';
const item = flag => ({id: 'q', status: 'new', email: 'ada@example.test', firstname: 'Ada', subject: 'Application', bodyPlainText: 'Dear {{firstname}},\n\nI am applying for the Delivery Manager opportunity.\nRole details: ' + linkedIn + '\n\nI led delivery.\n\nWarm regards,\nTest Person', bodyHtml: html, application: {jobAdvertLink: linkedIn, ...(flag ? {advertReferenceLine: true} : {})}});

test('a newly queued letter prints the advert address in small monospaced text above the sign-off, in the email only', () => {
  const d = prepareDraftSnapshot(item(true));
  const at = d.bodyHtml.indexOf('Job advert: ' + linkedIn);
  assert.ok(at > d.bodyHtml.indexOf('I led delivery.') && at < d.bodyHtml.indexOf('Warm regards,'));
  assert.match(d.bodyHtml, /<span data-advert-reference="true" style="font-family:Consolas,'Courier New',monospace;font-size:12px;color:#5f6368">Job advert: /);
  assert.ok(!d.bodyPlainText.includes('Job advert:'));
  assert.equal(withAdvertReferenceLine(d.bodyHtml, linkedIn), d.bodyHtml, 'added once only');
});

test('a letter queued before this change is drafted exactly as before, so its Gmail draft can still be updated', () => {
  assert.ok(!prepareDraftSnapshot(item(false)).bodyHtml.includes('Job advert:'));
});

test('no advert line for a recruiter emailed advert, an unsafe address or a letter without a sign-off', () => {
  assert.equal(withAdvertReferenceLine(html, 'https://recruiter-email.invalid/advert/0123456789abcdef'), html);
  assert.equal(withAdvertReferenceLine(html, 'javascript:alert(1)'), html);
  assert.equal(withAdvertReferenceLine('No sign-off here', linkedIn), 'No sign-off here');
});

test('updating a newly queued Gmail draft keeps the advert line in the old and new versions', async () => {
  const {createGmailDraftUpdatePort} = await import('../../src/application/gmail-draft-update-port.js');
  const {createHash} = await import('node:crypto');
  const sha = s => createHash('sha256').update(s).digest('hex'), normal = s => String(s).replace(/\r\n/g, '\n').trim();
  const calls = [], raw = Buffer.from('synthetic MIME').toString('base64url');
  const env = {ENABLE_GMAIL: 'true', ENABLE_GMAIL_DRAFT_UPDATES: 'true', GMAIL_FROM_ADDRESS: 'me@example.test', GMAIL_OAUTH_CLIENT_ID: 's', GMAIL_OAUTH_CLIENT_SECRET: 's', GMAIL_OAUTH_REFRESH_TOKEN: 's'};
  const port = createGmailDraftUpdatePort({env, runner: async ({payload}) => { calls.push(payload); return {ok: true, updated: false, updateAttempted: false, sent: false, draftId: 'draft-1', raw, contentHash: sha(Buffer.from(raw, 'base64url'))}; }});
  const queued = {...item(true), status: 'drafted', sendingAccount: 'me@example.test', draftId: 'draft-1'};
  await port.prepare({item: queued, next: {subject: 'Application', bodyPlainText: queued.bodyPlainText.replace('{{firstname}}', 'Ada'), bodyHtml: html.replace('{{firstname}}', 'Ada')}});
  assert.equal(calls[0].expectedHtmlHash, sha(normal(prepareDraftSnapshot({...queued, status: 'new'}).bodyHtml)));
  assert.ok(calls[0].bodyHtml.includes('Job advert: ' + linkedIn));
});
