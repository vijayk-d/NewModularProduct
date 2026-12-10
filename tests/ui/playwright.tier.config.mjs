// Playwright config for the local test tiers (npm run test:smoke / test:changed / test:full): the specs start their own
// in-process servers, so no development server is started. Specs that need development on port 3000 are skipped by the
// runner when it is not running.
import base from '../../playwright.config.js';
import {fileURLToPath} from 'node:url';

export default {...base, testDir: fileURLToPath(new URL('./', import.meta.url)), webServer: undefined};
