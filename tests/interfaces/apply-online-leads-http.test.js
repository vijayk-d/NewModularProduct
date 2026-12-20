import test from 'node:test';
import assert from 'node:assert/strict';
import {renderApplyOnlineLeadsPage, addRoleHref} from '../../src/interfaces/http/apply-online-leads-http.js';

const lead = {id: 'example data', organisation: 'Example <Data>', fromName: 'Sam "Talent"', fromAddress: 'careers@exampledata.test', receivedAt: Date.parse('2026-12-18T10:05:00Z'),
  reviewId: 'r1', jobTitle: 'Agile Delivery Manager', excerpt: 'We don\'t keep speculative CVs <b>on file</b>.', replies: 1, checkAgainOn: '2027-01-01', due: true, joinedAt: null, hidden: null,
  thankUrl: '/applications/r1#recruiter-reply', links: [{url: 'https://www.exampledata.test/careers/', kind: 'careers', label: 'Careers page'},
    {url: 'javascript:alert(1)', kind: 'other', label: 'Other link'}, {url: 'https://example.test/jobs/42-lead', kind: 'role', label: 'A specific role'}]};
const view = (leads, extra = {}) => ({enabled: true, canScan: true, show: 'open', leads, counts: {open: leads.length, due: 1, hidden: 0}, ...extra});

test('a card escapes their words, links only https and offers the actions', () => {
  const html = renderApplyOnlineLeadsPage(view([lead]));
  assert.ok(html.includes('Example &lt;Data&gt;') && html.includes('&lt;b&gt;on file&lt;/b&gt;') && html.includes('Sam &quot;Talent&quot;'));
  assert.ok(!html.includes('javascript:'));
  assert.match(html, /href="https:\/\/www\.exampledata\.test\/careers\/" target="_blank" rel="noopener noreferrer" data-lead-link="careers"/);
  for (const text of ['Check their careers page', 'Add a role from their site', 'Joined talent community', 'Thank them', 'Done', 'Not for me', 'Checked: remind me in 14 days'])
    assert.ok(html.includes(text), text);
  assert.match(html, /nonce="__SCRIPT_NONCE__"/);
});

test('Add a role from their site prefills the organisation and a specific role link', () => {
  assert.equal(addRoleHref(lead), '/?addAdvert=1&advertiser=Example+%3CData%3E&link=https%3A%2F%2Fexample.test%2Fjobs%2F42-lead#add-advert');
  assert.equal(addRoleHref({organisation: 'Acme', links: []}), '/?addAdvert=1&advertiser=Acme#add-advert');
});

test('switched off, or without Gmail, the page says how to fix it and Scan is disabled', () => {
  const off = renderApplyOnlineLeadsPage(view([], {enabled: false}));
  assert.match(off, /Switch on <strong>Gmail connection<\/strong> and <strong>Apply-online leads<\/strong>/);
  assert.match(off, /id="leads-scan" disabled/);
  assert.match(renderApplyOnlineLeadsPage(view([], {canScan: false})), /Reading Gmail is off here/);
  assert.match(renderApplyOnlineLeadsPage(view([])), /No leads yet/);
});
