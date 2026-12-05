import {test as base, expect} from '@playwright/test';
import {once} from 'node:events';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';
import {createApplicationAnswersStore} from '../../src/infrastructure/applications/sqlite-application-answers-store.js';
import {reviewFixture} from '../fixtures/cv-tailoring-fixtures.js';

// Synthetic letter and requirements only. Runs the real browser module against a letter like the one that was overdone.
const test = base.extend({app: async ({}, use) => {
  const server = createLocalServer({applicationReviewStore: reviewFixture(), answersStore: createApplicationAnswersStore({filePath: ':memory:'}),
    recruiterContactStore: {async listAll() { return []; }, async listByReview() { return []; }}, outreachRepository: {list: () => [], listDraftOperations: () => [], listSendAttempts: () => [], listSentEmails: () => []}});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { await use({url: 'http://127.0.0.1:' + server.address().port}); }
  finally { server.closeAllConnections(); await new Promise(res => server.close(res)); }
}});

test('Keywords highlights the first use of every requirement, with no limit, and leaves existing highlights alone', async ({page, app}) => {
  await page.goto(app.url + '/applications/r1');
  const result = await page.evaluate(async () => {
    const {markKeywordPhrases} = await import('/letter-keyword-controls.js');
    const editor = document.createElement('div');
    editor.innerHTML = [
      '<p>The Senior Project Manager role appeals to me for clear governance and benefits realisation.</p>',
      '<ul><li>At Example Data, I delivered a portfolio on time and on budget through structured RAID management and risk mitigation.</li>',
      '<li>At Example Bank, I led stakeholder engagement and supplier management for a core banking integration.</li>',
      '<li>At Example Energy, I set agile delivery methods across four time zones.</li>',
      '<li>At Example Retail, I improved release planning and change control for live services.</li></ul>',
      '<p>I value <mark data-highlight-origin="auto" data-highlight-id="x1">consistent governance</mark> and reliable reporting.</p>',
      '<p>I bring hands-on Jira and Confluence, and I hold PRINCE2.</p>'
    ].join('');
    document.body.append(editor);
    const t = (term, stems, category = 'skill', priority = 'essential') => ({term, stems, category, priority});
    const marked = markKeywordPhrases(editor, [
      t('Senior Project Manager', ['senior', 'project', 'manag']), t('Budget', ['budget']), t('Governance', ['governanc']),
      t('Benefits realisation', ['benefit', 'realis']), t('RAID management', ['raid', 'manag']), t('Risk mitigation', ['risk', 'mitig']),
      t('Stakeholder engagement', ['stakehold', 'engag']), t('Supplier management', ['supplier', 'manag']), t('Agile delivery', ['agil', 'deliver']),
      t('Release planning', ['releas', 'planning']), t('Change control', ['chang', 'control']), t('Reporting', ['report']),
      t('Jira', ['jira'], 'tool'), t('PRINCE2', ['prince2'], 'certification', 'desirable')]);
    const marks = [...editor.querySelectorAll('mark[data-highlight-origin]')];
    const perBlock = [...editor.querySelectorAll('p,li')].map(b => new Set([...b.querySelectorAll('mark')].map(m => m.dataset.highlightId || m.dataset.highlightQuote)).size);
    return {marked, total: new Set(marks.map(m => m.dataset.highlightId || m.dataset.highlightQuote)).size, texts: marks.map(m => m.textContent), perBlock};
  });
  expect(result.marked).toBeGreaterThan(5);
  expect(result.total).toBe(result.marked + 1);
  expect(result.texts).toContain('consistent governance');
  for (const words of [/RAID management/, /stakeholder engagement/, /release planning/, /Jira/, /PRINCE2/]) expect(result.texts.join(' | ')).toMatch(words);
  expect(result.perBlock.every(n => n <= 2)).toBe(true);
});

test('a letter whose paragraphs are separated by line breaks is highlighted throughout, not only in its first lines', async ({page, app}) => {
  await page.goto(app.url + '/applications/r1');
  const result = await page.evaluate(async () => {
    const {markKeywordPhrases} = await import('/letter-keyword-controls.js');
    const editor = document.createElement('div');
    editor.innerHTML = 'Dear Sam,<br><br>The role appeals for clear governance and benefits realisation.<br><br>'
      + '<ul><li>At Example Data, I ran structured RAID management.</li></ul>'
      + 'I value stakeholder engagement and supplier management.<br><br>I hold <mark data-highlight-origin="auto" data-highlight-id="x1">PRINCE2</mark>.<br><br>Kind regards,<br>Test Person';
    document.body.append(editor);
    const t = (term, stems, category = 'skill') => ({term, stems, category, priority: 'essential'});
    const terms = [t('Governance', ['governanc']), t('RAID management', ['raid', 'manag']), t('Stakeholder engagement', ['stakehold', 'engag']), t('PRINCE2', ['prince2'], 'certification')];
    const first = markKeywordPhrases(editor, terms);
    const again = markKeywordPhrases(editor, terms);
    return {first, again, texts: [...editor.querySelectorAll('mark')].map(m => m.textContent)};
  });
  expect(result.first).toBe(3);
  expect(result.again).toBe(0);
  expect(result.texts).toEqual(['clear governance', 'ran structured RAID management', 'value stakeholder engagement', 'PRINCE2']);
});

test('the job title is never highlighted, even with extras in the saved title or a requirement that is only a title', async ({page, app}) => {
  await page.goto(app.url + '/applications/r1');
  const result = await page.evaluate(async () => {
    const {markKeywordPhrases} = await import('/letter-keyword-controls.js');
    const editor = document.createElement('div');
    editor.innerHTML = '<p>I am applying for the Senior Agile Delivery Manager opportunity.</p>'
      + '<p>The Senior Agile Delivery Manager role appeals to me for its complex digital delivery and governance.</p>'
      + '<ul><li>At Example Bank, I introduced remote PI planning for distributed squads.</li></ul>';
    document.body.append(editor);
    const t = (term, stems) => ({term, stems, category: 'skill', priority: 'essential'});
    const marked = markKeywordPhrases(editor, [t('Agile delivery', ['agil', 'deliver']), t('Delivery Manager', ['deliver', 'manag']), t('Digital delivery', ['digital', 'deliver']), t('PI planning', ['pi', 'planning'])],
      {jobTitle: 'Senior Agile Delivery Manager (Contract) - London'});
    return {marked, texts: [...editor.querySelectorAll('mark')].map(m => m.textContent)};
  });
  expect(result.texts.join(' | ')).not.toMatch(/Senior|Agile Delivery Manager/);
  expect(result.texts.join(' | ')).toMatch(/complex digital delivery/);
  expect(result.texts.join(' | ')).toMatch(/PI planning/);
});

test('company and employer names are never highlighted, even when they contain a keyword', async ({page, app}) => {
  await page.goto(app.url + '/applications/r1');
  const texts = await page.evaluate(async () => {
    const {markKeywordPhrases} = await import('/letter-keyword-controls.js');
    const editor = document.createElement('div');
    editor.innerHTML = '<p>At Arabia Insurance, I led delivery of a policy platform.</p><p>I bring insurance domain knowledge to Duck Creek Technologies.</p>';
    document.body.append(editor);
    markKeywordPhrases(editor, [{term: 'insurance', stems: ['insur'], category: 'sector', priority: 'essential'}, {term: 'Duck Creek', stems: ['duck', 'creek'], category: 'skill', priority: 'essential'}],
      {skipNames: ['Arabia Insurance', 'Duck Creek Technologies']});
    return [...editor.querySelectorAll('mark')].map(m => m.textContent);
  });
  expect(texts.join(' | ')).not.toMatch(/Arabia|Duck Creek/);
  expect(texts.join(' | ')).toMatch(/insurance domain knowledge/);
});
