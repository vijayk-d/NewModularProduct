// Serves the Automate browser module and the pure run rules it imports. Read-only; nothing else is exposed.
import {readFile} from 'node:fs/promises';

const ASSETS = new Map([
  ['/application-automation.js', './application-automation.js'],
  ['/automation-sound.js', './automation-sound.js'],
  ['/automation-send-queue.js', './automation-send-queue.js'],
  ['/advert-preview.js', './advert-preview.js'],
  ['/domain/workflow/automation-run.js', '../../domain/workflow/automation-run.js']
]);

export function createApplicationAutomationHandler({sendText}) {
  return async (req, res, url) => {
    const file = ASSETS.get(url.pathname);
    if (!file || (req.method || 'GET') !== 'GET') return false;
    sendText(res, 200, await readFile(new URL(file, import.meta.url), 'utf8'), {'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store'});
    return true;
  };
}
