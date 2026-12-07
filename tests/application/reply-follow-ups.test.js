import test from 'node:test';
import assert from 'node:assert/strict';
import {createRecruiterReplyService, validateReplyRequest, REPLY_PURPOSES} from '../../src/application/recruiter-reply.js';
import {buildReplyApiRequest, REPLY_INSTRUCTIONS} from '../../src/infrastructure/refinement/perplexity-recruiter-reply-adapter.js';

// Synthetic application and evidence only. Follow-ups are your own emails, so they need no message from them.
const evidence = [{text: 'At Example Bank, I facilitated PI planning for five squads.', source: 'Selected achievement'}];
const reviews = new Map([['r1', {formData: {jobTitle: 'Delivery Manager', organisationName: 'Example Ltd'}}]]);
const writer = () => { const calls = []; return {calls, available: true, buildRequest: buildReplyApiRequest, async write(request, model) { calls.push(request); return {reply: 'Hello Sam,\n\nThank you for your time on Tuesday.\n\nKind regards,\nTest Candidate', notes: '', model}; }}; };

test('follow-ups need no message from them and leave the online application out unless chosen', () => {
  assert.deepEqual(Object.keys(REPLY_PURPOSES), ['reply', 'interview-thanks', 'interview-follow-up', 'application-follow-up', 'applied-now', 'feedback-request', 'keep-in-touch']);
  const v = validateReplyRequest({purpose: 'interview-thanks', ownerNote: 'Met Sam on Tuesday.'});
  assert.deepEqual([v.purpose, v.theirMessage, v.applicationStatus], ['interview-thanks', '', 'none']);
  assert.throws(() => validateReplyRequest({purpose: 'reply', applicationStatus: 'applied'}), /required/, 'a reply still needs their message');
  assert.throws(() => validateReplyRequest({purpose: 'chase-them'}), /what this email is for/);
  assert.equal(validateReplyRequest({applicationStatus: 'applied', theirMessage: 'Please apply through our online portal, thank you.'}).purpose, 'reply', 'no purpose means a reply, as before');
});

test('the purpose reaches the writer with rules for each follow-up, and a follow-up never moves the Outcome', async () => {
  const w = writer(), recorded = [];
  const outcomes = {history: () => [], record: (id, o) => { recorded.push(o); return o; }};
  const s = createRecruiterReplyService({reviews, writer: w, evidence: async () => evidence, candidateName: 'Test Candidate', outcomes});
  const body = {purpose: 'interview-follow-up', ownerNote: 'Interviewed on 2 December with Sam.', recipientName: 'Sam', theirMessage: 'Thanks for coming in today, we will be in touch.'};
  const e = await s.estimate('r1', body);
  await s.write('r1', {...body, model: e.model, confirmedCostProof: e.costProof});
  const sent = JSON.parse(buildReplyApiRequest(w.calls[0], 'm').input[1].content[0].text);
  assert.equal(sent.purpose, 'Follow up after an interview (no decision yet)');
  assert.equal(sent.applicationStatus, 'Not part of this reply (do not mention the online application)');
  assert.deepEqual(recorded, [], 'only their own reply updates the Outcome');
  for (const label of Object.values(REPLY_PURPOSES)) assert.ok(REPLY_INSTRUCTIONS.includes('purpose "' + label + '"'), label);
  assert.match(REPLY_INSTRUCTIONS, /never imply they ignored the candidate/);
  assert.notEqual((await s.estimate('r1', {...body, purpose: 'interview-thanks'})).costProof, e.costProof, 'a different purpose needs a new estimate');
});

test('"I have now applied online" is a follow-up purpose whose instructions ask for no invented date and invite questions by phone or email', async () => {
  const {REPLY_INSTRUCTIONS} = await import('../../src/infrastructure/refinement/perplexity-recruiter-reply-adapter.js');
  const v = validateReplyRequest({purpose: 'applied-now'});
  assert.equal(v.applicationStatus, 'none');
  assert.equal(v.theirMessage, '');
  assert.match(REPLY_INSTRUCTIONS, /purpose "Let them know I have now applied online": .*without inventing a date or reference.*hearing from the recruitment team soon.*by phone or email/);
  assert.match(REPLY_INSTRUCTIONS, /Never greet anyone by their surname alone/);
});
