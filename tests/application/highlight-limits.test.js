import test from 'node:test';
import assert from 'node:assert/strict';
import {validateContextualHighlights, MAX_HIGHLIGHTS, MAX_HIGHLIGHT_WORDS} from '../../src/application/contextual-highlights.js';

// Synthetic letter, advert and evidence only.
const JD = 'Agile Project Manager. Remove blockers, manage RAID logs, run sprint ceremonies, report delivery metrics, coach squads, manage suppliers, plan releases.';
const EVIDENCE = 'I removed blockers for squads. I managed RAID logs. I ran sprint ceremonies. I reported delivery metrics weekly. I coached squads. I managed suppliers. I planned releases.';
const request = {jobDescriptionText: JD, selectedCvText: EVIDENCE, applicationJobTitle: 'Agile Project Manager', organisationName: 'Example Group'};
const sel = (text, context, jdRequirement, evidenceQuote) => ({text, context, jdRequirement, evidenceQuote, reason: 'Matches a stated requirement.'});

test('a phrase that only repeats the job title is not highlighted', () => {
  const body = 'I am drawn to future Agile Project Manager roles that remove blockers.';
  assert.deepEqual(validateContextualHighlights([sel('future Agile Project Manager roles', body, 'Remove blockers', 'I removed blockers for squads')], body, request), []);
  assert.equal(validateContextualHighlights([sel('remove blockers', body, 'Remove blockers', 'I removed blockers for squads')], body, request).length, 1);
});

test('a whole clause is not highlighted', () => {
  const body = 'I managed RAID logs and ran sprint ceremonies and reported delivery metrics weekly to every stakeholder group across the portfolio.';
  const long = 'managed RAID logs and ran sprint ceremonies and reported delivery metrics weekly to every stakeholder';
  assert.ok(long.split(' ').length > MAX_HIGHLIGHT_WORDS);
  assert.deepEqual(validateContextualHighlights([sel(long, body, 'manage RAID logs', 'I managed RAID logs')], body, request), []);
});

test('at most one highlight per paragraph or bullet, and five in all', () => {
  const lines = ['• I managed RAID logs and ran sprint ceremonies.', '• I reported delivery metrics weekly.', '• I coached squads.', '• I managed suppliers.', '• I planned releases.', '• I removed blockers for squads.'];
  const body = lines.join('\n');
  const picks = [
    sel('managed RAID logs', lines[0], 'manage RAID logs', 'I managed RAID logs'),
    sel('ran sprint ceremonies', lines[0], 'run sprint ceremonies', 'I ran sprint ceremonies'),
    sel('reported delivery metrics', lines[1], 'report delivery metrics', 'I reported delivery metrics weekly'),
    sel('coached squads', lines[2], 'coach squads', 'I coached squads'),
    sel('managed suppliers', lines[3], 'manage suppliers', 'I managed suppliers'),
    sel('planned releases', lines[4], 'plan releases', 'I planned releases'),
    sel('removed blockers', lines[5], 'Remove blockers', 'I removed blockers for squads')
  ];
  const kept = validateContextualHighlights(picks, body, request);
  assert.equal(MAX_HIGHLIGHTS, 5);
  assert.deepEqual(kept.map(k => k.text), ['managed RAID logs', 'reported delivery metrics', 'coached squads', 'managed suppliers', 'planned releases']);
  assert.ok(kept.every(k => !('lineStart' in k)));
});
