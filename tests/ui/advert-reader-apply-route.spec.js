// LinkedIn advert reader v0.5.5: tells a career portal from Easy Apply by reading the Apply button, and never clicks it.
// Runs the real userscript on local stand-in pages with stubbed GM_* functions; nothing reaches LinkedIn.
import {test, expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

const SCRIPT = readFileSync(new URL('../../tampermonkey/LinkedIn-Job-Advert-Reader-v0.5.5-dual-port.user.js', import.meta.url), 'utf8');
const OFF = 'Promoted by hirer · Responses managed off LinkedIn';
const advert = (buttons, {status = 'Promoted by hirer', after = ''} = {}) => `<main><div>Example Systems</div><h1>Delivery/Project Manager</h1>
  <div>Leicester, England, United Kingdom · Reposted 4 days ago · 61 people clicked apply</div><div>${status}</div><div>${buttons}<button>Save</button></div>
  <section><h2>About the job</h2><p>Lead delivery for a claims platform. Easy Apply is mentioned in this text.</p></section>${after}</main>`;

async function read(page, html) {
  await page.route('https://www.linkedin.com/**', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: `<!doctype html><body>${html}</body>`}));
  await page.addInitScript(() => {
    window.GM_getValue = (k, d) => d; window.GM_setValue = () => {}; window.GM_setClipboard = () => {}; window.GM_xmlhttpRequest = () => ({abort() {}});
    window.applyClicks = 0; document.addEventListener('click', e => { if (/apply/i.test(e.target.closest('a,button')?.textContent || '')) window.applyClicks++; }, true);
  });
  await page.goto('https://www.linkedin.com/jobs/view/222/');
  await page.addScriptTag({content: SCRIPT});
  await page.getByRole('button', {name: 'Extract LinkedIn job'}).click();
  const output = page.locator('#ljr-review-panel textarea');
  const shown = /^HOW TO APPLY: (.*)$/m.exec(await output.inputValue())?.[1];
  await page.getByRole('button', {name: 'Import JSON only'}).click();
  const payload = JSON.parse(await output.inputValue());
  expect(await page.evaluate(() => window.applyClicks), 'the Apply button is never clicked').toBe(0);
  return {shown, sent: payload.applyRoute};
}

test('Apply with "Responses managed off LinkedIn" is a career portal, even when the page does not hold its address', async ({page}) => {
  const {shown, sent} = await read(page, advert('<button>Apply <svg width="16" height="16"></svg></button>', {status: OFF}));
  expect(shown).toBe('Career portal — its address is not on this page; paste it on the application page');
  expect(sent).toEqual({route: 'portal', url: ''});
});

test('the portal address is taken from the link, directly or inside LinkedIn\'s leaving link', async ({page}) => {
  const target = 'https://careers.example.test/job/42?source=LinkedIn';
  const wrapped = await read(page, advert(`<a href="/safety/go/?url=${encodeURIComponent(target)}&trk=x" aria-label="Apply on company website">Apply</a>`));
  expect(wrapped.sent).toEqual({route: 'portal', url: target});
  expect(wrapped.shown).toBe('Career portal — ' + target);
});

test('Easy Apply is not a career portal', async ({page}) => {
  const {shown, sent} = await read(page, advert('<button aria-label="Easy Apply to Delivery/Project Manager at Example Systems">Easy Apply</button>'));
  expect(shown).toBe('Easy Apply on LinkedIn (no career portal)');
  expect(sent).toEqual({route: 'none', url: ''});
});

for (const [name, html, reason] of [
  ['a plain Apply with no sign of where it leads', advert('<button>Apply</button>'), /nothing shows where it leads/],
  ['a closed or already-applied advert', advert('<span>Applied 2 days ago</span>'), /No Apply button was found/],
  ['mixed signs', advert('<button>Easy Apply</button>', {status: OFF}), /both found/],
  ['only another job further down the page has an Apply button', advert('', {after: '<section><h2>More jobs</h2><button>Easy Apply</button></section>'}), /No Apply button was found/]
]) test(`not known, and nothing is sent: ${name}`, async ({page}) => {
  const {shown, sent} = await read(page, html);
  expect(shown).toMatch(/^Not known — /); expect(shown).toMatch(reason);
  expect(sent).toBeUndefined();
});
