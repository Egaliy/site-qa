// Run every check in order. A check that fails does not stop the others.
// node scripts/run-all.mjs <run-dir> [--quick] [--skip audits,perf]
import { spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import { runDir, exists } from './lib/browser.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const dir = process.argv[2];
const R = runDir(dir);
const quick = process.argv.includes('--quick');
const si = process.argv.indexOf('--skip'); const skip = si > 0 ? process.argv[si + 1].split(',') : [];
const steps = [
  ['crawl', []], ['layout', quick ? ['--quick', '--pages', '3'] : []], ['clicks', quick ? ['--pages', '3'] : []], ['forms', []], ['privacy', []],
  ['seo', []], ['a11y', quick ? ['--pages', '3'] : []], ['text', []], ['facts', []], ['perf', quick ? ['--pages', '2'] : []], ['audits', quick ? ['--pages', '1', '--no-ssl'] : []],
];
const t0 = Date.now(), done = [];
for (const [name, args] of steps) {
  if (skip.includes(name) || (name === 'crawl' && exists(R.out('crawl.json')) && !process.argv.includes('--recrawl'))) continue;
  console.log(`\n── ${name}`);
  const t = Date.now();
  const r = spawnSync(process.execPath, [path.join(HERE, name + '.mjs'), dir, ...args], { stdio: 'inherit' });
  done.push(`${name}: ${r.status === 0 ? 'ok' : 'FAILED (exit ' + r.status + ')'} in ${Math.round((Date.now() - t) / 1000)}s`);
}
console.log('\n' + done.join('\n') + `\n\nall in ${Math.round((Date.now() - t0) / 60000)} min. Next: look at shots/sheet-*.jpg, read text/*.txt and facts/claims.md, then node ${path.join(HERE, 'report.mjs')} ${dir} --list`);
