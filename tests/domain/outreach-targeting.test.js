import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyRole, targetingPlan, summaryText, contactHistory, normaliseSettings, DEFAULT_SETTINGS, areasIn} from '../../src/domain/outreach-targeting/targeting-rules.js';
import {createOutreachTargeting} from '../../src/application/outreach-targeting/outreach-targeting.js';

const NOW = Date.parse('2026-12-12T12:00:00Z');
const DAY = 86400000;

test('roles fall into recruiters, decision-makers in your areas, other leaders, or none', () => {
  for (const [role, group] of [
    ['Head of Delivery', 'decision'], ['Programme Director', 'decision'], ['Head of PMO', 'decision'], ['Transformation Director', 'decision'],
    ['Chief Digital Officer', 'decision'], ['CTO', 'decision'], ['Director of IT', 'decision'], ['CEO', 'decision'], ['Managing Director', 'decision'],
    ['Talent Acquisition Partner', 'recruiter'], ['Senior Recruiter', 'recruiter'], ['HR Business Partner', 'recruiter'], ['Resourcing Manager', 'recruiter'],
    ['Head of Sales', 'other'], ['Chief Financial Officer', 'other'], ['Legal Director', 'other'], ['Marketing Director', 'other'],
    ['Software Engineer', 'none'], ['Intern, Technology', 'none'], ['Former Head of Delivery', 'none'], ['Making it happen | Director', 'other'], ['', 'none']
  ]) assert.equal(classifyRole(role), group, role);
  assert.deepEqual(areasIn('Senior Delivery Manager – Digital Programmes'), ['delivery', 'programme', 'digital']);
});

const person = (id, role, extra = {}) => ({contactId: id, role, email: id + '@acme.test', emailSource: 'linkedin', ...extra});

test('the poster, then up to 5 recruiters and 10 decision-makers are ticked; the closest to the advert first', () => {
  const contacts = [
    person('job-poster-1', 'Hiring lead', {isJobPoster: true}),
    ...Array.from({length: 7}, (_, i) => person('rec' + i, i === 0 ? 'Head of Talent' : 'Recruiter')),
    person('cto', 'CTO'), person('ceo', 'CEO'), person('hod', 'Head of Delivery'), person('dd', 'Delivery Director'),
    ...Array.from({length: 9}, (_, i) => person('tech' + i, 'Director of Technology')),
    person('dm', 'Delivery Manager'), person('sales', 'Head of Sales'), person('fin', 'Finance Director'), person('eng', 'Software Engineer')
  ];
  const {plan, summary} = targetingPlan(contacts, {jobTitle: 'Senior Delivery Manager', now: NOW});
  const ticked = contacts.filter(c => plan.get(c.contactId).tick).map(c => c.contactId);
  assert.ok(ticked.includes('job-poster-1'));
  assert.equal(ticked.filter(id => id.startsWith('rec')).length, 5);
  assert.ok(ticked.includes('rec0'), 'the most senior recruiter first');
  const decision = ticked.filter(id => plan.get(id).group === 'decision');
  assert.equal(decision.length, 10);
  assert.equal(plan.get('dd').rank, 1, 'a director in the advert\'s own area ranks first');
  assert.equal(plan.get('hod').rank, 2);
  assert.ok(plan.get('cto').tick && !plan.get('ceo').tick, 'leaders in your areas before general senior titles');
  assert.equal(plan.get('dm').tick, false, 'a manager-level peer ranks after senior leaders');
  for (const id of ['sales', 'fin', 'eng']) assert.equal(plan.get(id).tick, false, id);
  assert.match(plan.get('sales').reason, /outside your areas/);
  assert.match(plan.get('rec6').reason, /limit of 5/);
  assert.match(summaryText(summary), /^Ticked for you: the job poster, 5 of 7 recruiter or talent contacts \(limit 5\), 10 of 14 decision-makers in your areas \(limit 10\)\. Closest to this advert: delivery\. 3 other contacts listed but not ticked\./);
});

test('someone emailed recently is shown, not ticked, and the next person takes the place', () => {
  const contacts = [person('a', 'Head of Delivery'), person('b', 'Delivery Director'), person('c', 'Head of Change')];
  const history = new Map([['b@acme.test', [{at: NOW - 3 * DAY, jobTitle: 'Programme Manager', outcome: 'No reply'}]], ['c@acme.test', [{at: NOW - 40 * DAY, jobTitle: 'PMO Lead'}]]]);
  const {plan} = targetingPlan(contacts, {jobTitle: 'Delivery Manager', settings: {...DEFAULT_SETTINGS, decisionMakers: 2}, history, now: NOW});
  assert.equal(plan.get('b').tick, false);
  assert.match(plan.get('b').reason, /emailed in the last 14 days/);
  assert.match(plan.get('b').history.text, /^Emailed 9 Dec for Programme Manager; application outcome: No reply$/);
  assert.equal(plan.get('a').tick, true);
  assert.equal(plan.get('c').tick, true, 'emailed 40 days ago: ticked as normal, history still shown');
  assert.equal(plan.get('c').history.recent, false);
});

test('a found address ranks before one guessed from the company pattern; no address means no tick', () => {
  const {plan} = targetingPlan([person('g', 'Head of Delivery', {emailSource: 'inferred'}), person('f', 'Head of Delivery'), person('n', 'Head of Delivery', {email: ''})],
    {jobTitle: 'Delivery Manager', settings: {...DEFAULT_SETTINGS, decisionMakers: 1}, now: NOW});
  assert.equal(plan.get('f').tick, true);
  assert.equal(plan.get('g').tick, false);
  assert.equal(plan.get('n').reason, 'No email address yet.');
});

test('with a limit for others, the most senior of everyone else is ticked; interns and former staff never are', () => {
  const contacts = [person('rec', 'Recruiter'), person('sales', 'Head of Sales'), person('vp', 'VP Sales'), person('se', 'Solutions Engineer'),
    person('ae', 'Account Executive'), person('blank', ''), person('intern', 'Sales Intern'), person('ex', 'Former Head of Delivery'), person('none', 'Engineer', {email: ''})];
  const off = targetingPlan(contacts, {jobTitle: 'Delivery Manager', now: NOW});
  assert.deepEqual(contacts.filter(c => off.plan.get(c.contactId).tick).map(c => c.contactId), ['rec'], 'off by default: others are listed only');
  assert.match(off.plan.get('sales').reason, /outside your areas/);
  assert.equal(off.plan.get('se').reason, '');
  const {plan, summary} = targetingPlan(contacts, {jobTitle: 'Delivery Manager', settings: {...DEFAULT_SETTINGS, others: 3}, now: NOW});
  assert.deepEqual(contacts.filter(c => plan.get(c.contactId).tick).map(c => c.contactId), ['rec', 'sales', 'vp', 'se']);
  assert.ok(plan.get('vp').tick && plan.get('sales').tick, 'the most senior first');
  assert.equal([...plan.values()].filter(e => e.tick && e.group !== 'recruiter').length, 3);
  assert.equal(plan.get('blank').tick, false, 'a blank role ranks after a titled one');
  for (const id of ['intern', 'ex']) assert.equal(plan.get(id).tick, false, id);
  assert.equal(plan.get('none').reason, 'No email address yet.');
  assert.match(plan.get('blank').reason, /limit of 3 other contacts/);
  assert.match(summaryText(summary), /0 of 0 decision-makers in your areas \(limit 10\), 3 of 6 other contacts \(limit 3\)\. Closest to this advert: delivery\. 5 other contacts listed but not ticked\./);
});

test('settings are kept within sensible bounds', () => {
  assert.deepEqual(normaliseSettings({recruiters: '3', decisionMakers: -1, areas: ['delivery', 'nonsense'], recentDays: 999}), {recruiters: 3, decisionMakers: 10, others: 0, areas: ['delivery'], recentDays: 14});
  assert.deepEqual(normaliseSettings({areas: []}).areas, DEFAULT_SETTINGS.areas);
  assert.equal(contactHistory([], {now: NOW}), null);
  assert.match(contactHistory([{at: NOW - DAY}, {at: NOW - 30 * DAY}], {now: NOW}).text, /\(2 emails in total\)$/);
});

test('the server gives history only for the addresses on the page, and saves the rules as one preference', () => {
  const saved = new Map();
  const targeting = createOutreachTargeting({enabled: () => true,
    sentEmails: () => [{email: 'A@acme.test', sentAt: '2026-12-01T10:00:00Z', reviewId: 'r0'}, {email: 'other@x.test', sentAt: '2026-12-01T10:00:00Z', reviewId: 'r0'}, {email: 'a@acme.test', sentAt: 'bad'}],
    reviewFor: id => ({r0: {formData: {jobTitle: 'PMO Lead'}}, r1: {formData: {jobTitle: 'Delivery Manager'}}})[id],
    outcomeFor: () => ({label: 'Interview'}), preferences: {get: k => saved.get(k), set: (k, v) => saved.set(k, v)}});
  const data = targeting.forReview('r1', ['a@acme.test']);
  assert.equal(data.jobTitle, 'Delivery Manager');
  assert.deepEqual(Object.keys(data.history), ['a@acme.test']);
  assert.deepEqual(data.history['a@acme.test'], [{at: Date.parse('2026-12-01T10:00:00Z'), jobTitle: 'PMO Lead', outcome: 'Interview', sameApplication: false}]);
  assert.deepEqual(targeting.saveSettings({recruiters: 3, decisionMakers: 8, others: 4, areas: ['delivery'], recentDays: 7}), {recruiters: 3, decisionMakers: 8, others: 4, areas: ['delivery'], recentDays: 7});
  assert.equal(targeting.settings().decisionMakers, 8);
  assert.equal(createOutreachTargeting({}).forReview('r1', []).enabled, false);
});

test('the endpoints serve the page module, refuse other sites, and save the rules', async t => {
  const {createLocalServer} = await import('../../src/interfaces/http/create-local-server.js');
  const {once} = await import('node:events');
  const prefs = new Map();
  const server = createLocalServer({targetingEnabled: () => true, targetingPreferences: {get: k => prefs.get(k) ?? null, set: (k, v) => prefs.set(k, v)}});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  for (const asset of ['/outreach-targeting-client.js', '/domain/outreach-targeting/targeting-rules.js']) {
    const r = await fetch(base + asset);
    assert.equal(r.status, 200, asset);
    assert.match(r.headers.get('content-type'), /javascript/);
  }
  const post = (path, body, origin = base) => fetch(base + path, {method: 'POST', headers: {'content-type': 'application/json', origin}, body: JSON.stringify(body)});
  assert.equal((await post('/api/outreach-targeting/settings', {recruiters: 2}, 'https://evil.example')).status, 403);
  const saved = await (await post('/api/outreach-targeting/settings', {recruiters: 2, decisionMakers: 6, areas: ['delivery', 'change'], recentDays: 30})).json();
  assert.deepEqual(saved.settings, {recruiters: 2, decisionMakers: 6, others: 0, areas: ['delivery', 'change'], recentDays: 30});
  assert.deepEqual((await (await fetch(base + '/api/outreach-targeting/settings')).json()).settings, saved.settings);
  assert.equal((await post('/api/outreach-targeting/data', {})).status, 400);
});
