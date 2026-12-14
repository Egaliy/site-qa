// Start a QA run: node scripts/new.mjs <url> [run-dir]
// Creates <run-dir>/qa.json (default qa/<host>/) with the URL and the intake fields to fill from INTAKE.md.
import fs from 'fs';
import path from 'path';
import { writeJSON } from './lib/browser.mjs';

const [url, d] = process.argv.slice(2);
if (!url || !/^https?:\/\//.test(url)) { console.log('usage: node scripts/new.mjs <https://site> [run-dir]'); process.exit(1); }
const dir = d || path.join('qa', new URL(url).hostname.replace(/^www\./, ''));
const f = path.join(dir, 'qa.json');
if (fs.existsSync(f)) { console.log(`${f} exists, keeping it`); process.exit(0); }
writeJSON(f, {
  url,
  brief: {
    what: '', audience: '', language: '', countries: [], company: '',
    scenarios: [], forms: [], leadsArriveAt: '', analytics: [], mustWork: [], knownIssues: [],
    submitForReal: false, testData: { name: 'QA Test', email: 'qa-test@example.com', phone: '+10000000000', message: 'TEST from site-qa, please ignore' },
  },
  pages: [],
  maxPages: 30,
  skip: [],
  engines: ['chromium', 'webkit', 'firefox'],
  viewports: [],
  reportLanguage: 'en',
});
console.log(`→ ${f}  (fill brief from INTAKE.md, then run the checks)`);
