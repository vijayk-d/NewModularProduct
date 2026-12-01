import {test as base, expect} from '@playwright/test';
import {once} from 'node:events';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {createApplicationAnswersStore} from '../../src/infrastructure/applications/sqlite-application-answers-store.js';
import {reviewFixture} from '../fixtures/cv-tailoring-fixtures.js';

// Synthetic letter only, shaped like one where Keywords marked the job title, an employer name and a trailing word.
const test = base.extend({app: async ({}, use) => {
  const server = createLocalServer({applicationReviewStore: reviewFixture(), answersStore: createApplicationAnswersStore({filePath: ':memory:'}),
    recruiterContactStore: {async listAll() { return []; }, async listByReview() { return []; }}, outreachRepository: {list: () => [], listDraftOperations: () => [], listSendAttempts: () => [], listSentEmails: () => []}});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { await use({url: 'http://127.0.0.1:' + server.address().port}); }
  finally { server.closeAllConnections(); await new Promise(res => server.close(res)); }
}});

test('Keywords skips the job title and employer names, stops at a comma, and prefers the strongest lines', async ({page, app}) => {
  await page.goto(app.url + '/applications/r1');
  const texts = await page.evaluate(async () => {
    const {markKeywordPhrases} = await import('/letter-keyword-controls.js');
    const editor = document.createElement('div');
    editor.innerHTML = 'Dear Sam,<br><br>The Agile Coach role at Example Co stands out for its remit.<br><br>'
      + '<ul><li>At Example Insurance, I cut consultancy spend by upskilling internal squads.</li>'
      + '<li>At Example Energy, I led enterprise Agile transformation and scaling agility for teams.</li></ul>'
      + 'Alongside the role’s focus on continuous improvement, appeals to me.<br><br>Kind regards,<br>Test Person';
    document.body.append(editor);
    const t = (term, stems, category = 'skill', priority = 'essential') => ({term, stems, category, priority});
    markKeywordPhrases(editor, [t('Agile coaching', ['agil', 'coach']), t('Insurance', ['insur'], 'sector', 'desirable'),
      t('Agile transformation', ['agil', 'transform']), t('Scaling agility', ['scal', 'agil']), t('Continuous improvement', ['continu', 'improv'])]);
    return [...editor.querySelectorAll('mark')].map(m => m.textContent);
  });
  expect(texts.join(' | ')).not.toMatch(/Coach role|Insurance/);
  expect(texts).toContain('continuous improvement');
  expect(texts.some(x => /enterprise Agile transformation/.test(x))).toBe(true);
});
