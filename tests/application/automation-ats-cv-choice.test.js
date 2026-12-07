import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { chooseCvs } from '../../src/domain/workflow/automation-run.js';
import { createAchievementEvidenceService } from '../../src/application/achievement-evidence.js';
import { createAchievementPreparationHandler } from '../../src/interfaces/http/achievement-preparation-http.js';

const evidence = [{roleCode: 'EDL', relevance: [6, 6, 5]}, {roleCode: 'PM', relevance: [4, 3, 3]}, {roleCode: 'SM', relevance: [2]}];

test('Automation picks the highest ATS-scored CV, not the best evidence match', () => {
  const c = chooseCvs(evidence, {ats: [{roleCode: 'PM', score: 82}, {roleCode: 'EDL', score: 61}, {roleCode: 'SM', score: 40}]});
  assert.equal(c.evidenceCv, 'PM'); assert.equal(c.basis, 'ats'); assert.equal(c.atsScore, 82);
  assert.equal(c.roleCodes[0], 'PM', 'the chosen CV is the first role code ticked');
});

test('an ATS-top CV without evidence statements is passed over for the next ATS-ranked one', () => {
  const c = chooseCvs(evidence, {ats: [{roleCode: 'NO_DOC', score: 90}, {roleCode: 'SM', score: 70}, {roleCode: 'EDL', score: 60}]});
  assert.equal(c.evidenceCv, 'SM'); assert.deepEqual(c.roleCodes, ['SM', 'EDL']);
});

test('without an ATS ranking the best evidence match is used, as before', () => {
  for (const ats of [null, [], [{roleCode: 'PM', score: 'n/a'}]]) {
    const c = chooseCvs(evidence, {ats}); assert.equal(c.evidenceCv, 'EDL'); assert.equal(c.basis, 'evidence');
  }
  assert.equal(chooseCvs([{roleCode: 'PM', relevance: [0]}], {ats: [{roleCode: 'PM', score: 90}]}).evidenceCv, '', 'no evidence still chooses nothing');
});

const inventory = {cvs: [
  {role_code: 'EDL', role_name: 'Enterprise Delivery Lead', local_path: 'EDL.pdf', tags: ['enterprise', 'transformation'], use_cases: ['AI enabled transformation']},
  {role_code: 'SM', role_name: 'Scrum Master', local_path: 'SM.pdf', tags: ['scrum', 'agile', 'sprint', 'retrospective', 'jira'], use_cases: ['Scrum master for agile squads, sprint planning and retrospectives in Jira']},
  {role_code: 'BA', role_name: 'Business Analyst'}]};
const service = () => createAchievementEvidenceService({inventoryRepository: {async load() { return structuredClone(inventory); }}, documentExtractor: {async extract() { return {text: ''}; }}});
const advert = 'Scrum Master. We need an experienced scrum master to run sprint planning, retrospectives and agile ceremonies for squads using Jira.';

test('the CV ranking is the review page ATS ranking, highest first, with each CV document flag', async () => {
  const ranked = await service().rank({jobDescriptionText: advert, jobTitle: 'Scrum Master'});
  assert.equal(ranked[0].roleCode, 'SM'); assert.equal(ranked.length, 3);
  assert.ok(ranked[0].score >= ranked[1].score && ranked[1].score >= ranked[2].score);
  assert.equal(ranked.find(r => r.roleCode === 'BA').hasDocument, false);
  await assert.rejects(service().rank({jobDescriptionText: ' '}), /Invalid CV ranking request/);
});

test('POST /api/preparation/cv-ranking returns the ranking and rejects unknown fields', async t => {
  const sendJson = (res, code, data) => { res.writeHead(code, {'content-type': 'application/json'}); res.end(JSON.stringify(data)); };
  const handler = createAchievementPreparationHandler({service: service(), sendJson, sendText: () => {}});
  const server = createServer((req, res) => handler(req, res, new URL(req.url, 'http://localhost')).then(h => { if (!h) { res.writeHead(404); res.end(); } }));
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(r => { server.closeAllConnections(); server.close(r); }));
  const post = async (route, body) => { const r = await fetch(`http://127.0.0.1:${server.address().port}${route}`, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)}); return {status: r.status, data: await r.json()}; };
  const ok = await post('/api/preparation/cv-ranking', {jobDescriptionText: advert, jobTitle: 'Scrum Master'});
  assert.equal(ok.status, 200); assert.equal(ok.data.ranked[0].roleCode, 'SM');
  assert.equal((await post('/api/preparation/cv-ranking', {jobDescriptionText: advert, extra: 1})).status, 400);
  assert.equal((await post('/api/preparation/options', {})).status, 405);
});

test('the CV ranking reads indexed CV text when available and ranks ticked role codes first', async () => {
  const withText = structuredClone(inventory);
  withText.cvs[0].text = 'Scrum master for agile squads: sprint planning, retrospectives, agile ceremonies and Jira.';
  const s = createAchievementEvidenceService({inventoryRepository: {async load() { return structuredClone(inventory); }}, rankingInventoryRepository: {async load() { return structuredClone(withText); }}, documentExtractor: {async extract() { return {text: ''}; }}});
  const plain = await service().rank({jobDescriptionText: advert, jobTitle: 'Scrum Master'});
  const read = await s.rank({jobDescriptionText: advert, jobTitle: 'Scrum Master'});
  assert.ok(read.find(r => r.roleCode === 'EDL').score > plain.find(r => r.roleCode === 'EDL').score, 'CV text lifts the EDL score');
  const ticked = await s.rank({jobDescriptionText: advert, jobTitle: 'Scrum Master', preferredRoleCodes: ['BA']});
  assert.equal(ticked[0].roleCode, 'BA'); assert.equal(ticked[0].shortlisted, true);
  assert.ok(ticked.slice(1).every(r => r.shortlisted === false));
  await assert.rejects(s.rank({jobDescriptionText: advert, preferredRoleCodes: 'BA'}), /Invalid CV ranking request/);
});
