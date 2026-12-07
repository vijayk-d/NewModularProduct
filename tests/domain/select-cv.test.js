import test from 'node:test';
import assert from 'node:assert/strict';
import { parseJobDescription } from '../../src/domain/job-description/parse-job-description.js';
import {
  rankCvCandidates,
  selectCv
} from '../../src/domain/cv/select-cv.js';

test('selects the specialist CV over a weak alternative', () => {
  const jobDescription = parseJobDescription(
    'Release Train Engineer for SAFe PI Planning and cloud transformation'
  );

  const result = selectCv(jobDescription, {
    cv_inventory: {
      cvs: [
        {
          role_code: 'RTE',
          role_name: 'Release Train Engineer',
          tags: ['safe', 'pi-planning', 'cloud'],
          use_cases: ['SAFe ART facilitation'],
          priority: 'very-high'
        },
        {
          role_code: 'PM',
          role_name: 'Project Manager',
          tags: ['waterfall'],
          use_cases: ['PMO'],
          priority: 'medium'
        }
      ]
    }
  });

  assert.equal(result.bestCv.role_code, 'RTE');
  assert.equal(result.alternativeCv.role_code, 'PM');
  assert.ok(result.ats.score > 0);
});

test('accepts the direct cvs inventory shape', () => {
  const jobDescription = parseJobDescription('Agile Delivery Lead');

  const ranked = rankCvCandidates(jobDescription, {
    cvs: [
      {
        role_code: 'ADL',
        role_name: 'Agile Delivery Lead',
        tags: ['agile'],
        priority: 'high'
      }
    ]
  });

  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].cv.role_code, 'ADL');
});

test('throws a meaningful error when no CV candidates exist', () => {
  const jobDescription = parseJobDescription('Agile Delivery Lead');

  assert.throws(
    () => rankCvCandidates(jobDescription, { cvs: [] }),
    { message: 'CV inventory contains no CV entries.' }
  );
});

test('ticked role codes form a shortlist that ranks first, others follow', () => {
  const jobDescription = parseJobDescription('Unrelated role');

  const ranked = rankCvCandidates(
    jobDescription,
    {
      cvs: [
        {
          role_code: 'GENERAL',
          role_name: 'Candidate',
          priority: 'low'
        },
        {
          role_code: 'RTE',
          role_name: 'Candidate',
          priority: 'low'
        },
        {
          role_code: 'PM',
          role_name: 'Candidate',
          priority: 'low'
        }
      ]
    },
    ['PM', 'RTE']
  );

  assert.deepEqual(
    ranked.map(({ cv }) => cv.role_code),
    ['RTE', 'PM', 'GENERAL']
  );
});

test('preserves original order for candidates with identical score and preference', () => {
  const jobDescription = parseJobDescription('Unrelated role');

  const ranked = rankCvCandidates(jobDescription, {
    cvs: [
      {
        role_code: 'FIRST',
        role_name: 'Candidate',
        priority: 'low'
      },
      {
        role_code: 'SECOND',
        role_name: 'Candidate',
        priority: 'low'
      }
    ]
  });

  assert.deepEqual(
    ranked.map(({ cv }) => cv.role_code),
    ['FIRST', 'SECOND']
  );
});

test('returns null as the alternative when only one CV is available', () => {
  const jobDescription = parseJobDescription('Agile Delivery Lead');

  const result = selectCv(jobDescription, {
    cvs: [
      {
        role_code: 'ADL',
        role_name: 'Agile Delivery Lead',
        priority: 'high'
      }
    ]
  });

  assert.equal(result.bestCv.role_code, 'ADL');
  assert.equal(result.alternativeCv, null);
});

test('a better-matching CV beats a very-high-priority generic one (no fixed priority bonus)', () => {
  const jobDescription = parseJobDescription(
    'Scrum Master\nFacilitate sprint planning, retrospectives and daily stand-ups for two Scrum teams. Coach the team on Kanban and Jira.',
    { role: 'Scrum Master' }
  );
  const ranked = rankCvCandidates(jobDescription, {
    cvs: [
      { role_code: 'DM', role_name: 'Delivery Manager', priority: 'very-high', tags: ['delivery'], use_cases: ['Programme governance', 'Stakeholder reporting', 'Team leadership'], text: 'Delivery manager leading programme governance, budgets and stakeholder reporting.' },
      { role_code: 'SM', role_name: 'Scrum Master', priority: 'low', tags: [], use_cases: [], text: 'Scrum Master for two Scrum teams: sprint planning, retrospectives, daily stand-ups, Kanban coaching and Jira.' }
    ]
  });
  assert.equal(ranked[0].cv.role_code, 'SM');
  assert.ok(ranked[0].ats.score - ranked[1].ats.score >= 30);
});

test('a generic word such as Manager in the job title does not lift every manager CV', () => {
  const jobDescription = parseJobDescription('Project Manager\nRun project plans and risk management.', { role: 'Project Manager' });
  const ranked = rankCvCandidates(jobDescription, {
    cvs: [
      { role_code: 'DM', role_name: 'Delivery Manager', priority: 'very-high' },
      { role_code: 'PM', role_name: 'Project Manager', priority: 'low' }
    ]
  });
  assert.equal(ranked[0].cv.role_code, 'PM');
  assert.equal(ranked.find(r => r.cv.role_code === 'DM').ats.components.titleMatch, 0);
});

test('the best ticked CV is recommended even when an unticked CV scores higher', () => {
  const jobDescription = parseJobDescription('Project Manager\nRun project plans and risk management.', { role: 'Project Manager' });
  const result = selectCv(jobDescription, {
    cvs: [
      { role_code: 'PM', role_name: 'Project Manager', text: 'Project plans and risk management.' },
      { role_code: 'PGM', role_name: 'Programme Manager', text: 'Programme governance.' },
      { role_code: 'SM', role_name: 'Scrum Master', text: 'Scrum.' }
    ]
  }, ['SM', 'PGM']);
  assert.equal(result.bestCv.role_code, 'PGM');
  assert.equal(result.alternativeCv.role_code, 'SM');
});

test('stored role codes that match no CV leave every CV in the ranking', () => {
  const jobDescription = parseJobDescription('Project Manager', { role: 'Project Manager' });
  const ranked = rankCvCandidates(jobDescription, { cvs: [{ role_code: 'SM', role_name: 'Scrum Master' }, { role_code: 'PM', role_name: 'Project Manager' }] }, ['OLD']);
  assert.equal(ranked[0].cv.role_code, 'PM');
  assert.ok(ranked.every(r => r.shortlisted === false));
});
