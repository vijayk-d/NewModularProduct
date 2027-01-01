import fs from 'node:fs/promises';
import {test, expect} from '@playwright/test';
import {injectShell, NAV_GROUPS} from '../../src/interfaces/http/app-shell.js';
import {FEATURES} from '../../src/config/feature-toggles.js';

// The menu bar with every optional item switched on, in production (the longest badge): nothing is cut off or overlaps.
const WIDTHS = [360, 390, 430, 431, 480, 560, 640, 641, 768, 880, 881, 1024, 1100, 1101, 1200, 1201, 1280, 1440, 1640, 1700, 1899, 1900, 1920, 2560];
test('the menu bar fits at every width with all optional items on', async ({page}) => {
  const css = await fs.readFile(new URL('../../src/interfaces/http/app-shell.css', import.meta.url), 'utf8');
  const env = {NMP_ENV: 'production', PORT: '3100', NMP_RELEASE_COMMIT: 'abcdef1234', ...Object.fromEntries(FEATURES.map(f => [f.env, 'true']))};
  const problems = [];
  for (const path of NAV_GROUPS.flatMap(g => g.items.map(i => i.href))) {
    const html = injectShell('<!doctype html><html><head><title>x</title></head><body><main style="height:3000px"><h1>x</h1></main></body></html>', path, env)
      .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>html{overflow-y:scroll}${css}</style>`);
    await page.setContent(html);
    for (const width of WIDTHS) {
      await page.setViewportSize({width, height: 700});
      const bad = await page.evaluate(() => {
        const bar = document.querySelector('header.nmp-shell'), box = bar.getBoundingClientRect(), right = bar.querySelector('.nmp-shell__right').getBoundingClientRect();
        const links = [...bar.querySelectorAll('.nmp-shell__nav > * > .nmp-shell__link')].map(e => e.getBoundingClientRect());
        const overlap = links.some(l => l.right > right.left + 1 && l.bottom > right.top && l.top < right.bottom);
        const space = document.querySelector('.nmp-shell-spacer').getBoundingClientRect().bottom;
        return [right.right > box.right + 1 && 'badge cut off', overlap && 'items under the badge', links.some(l => l.right > box.right + 1) && 'item cut off', box.bottom > space + 1 && `bar ends at ${Math.round(box.bottom)} px, over the page (starts at ${Math.round(space)})`].filter(Boolean).join(', ');
      });
      if (bad) problems.push(`${path} at ${width}: ${bad}`);
    }
  }
  expect(problems).toEqual([]);
});
