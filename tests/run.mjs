// End-to-end test: serve tests/site (a small site with known problems) and check that each script finds them.
// npm test
import http from 'http';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..'), SITE = path.join(HERE, 'site');
let leads = 0, getLeaks = 0;
const server = http.createServer((q, r) => {
  if (q.url === '/api/lead' && q.method === 'POST') leads++;
  if (q.url.startsWith('/search?')) getLeaks++;
  const f = path.join(SITE, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (q.method !== 'GET') { r.writeHead(200, { 'content-type': 'application/json' }); return r.end('{"ok":true}'); }
  if (!f.startsWith(SITE) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { const i = path.join(SITE, 'index.html'); if (q.url === '/' ) { r.writeHead(200, { 'content-type': 'text/html' }); return r.end(fs.readFileSync(i)); } r.writeHead(404, { 'content-type': 'text/html' }); return r.end('<!doctype html><title>Not found</title><h1>Not found</h1>'); }
  r.writeHead(200, { 'content-type': f.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(fs.readFileSync(f));
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/`;
const dir = path.join(ROOT, 'work', 'test-run');
fs.rmSync(dir, { recursive: true, force: true });
// the server lives in this process, so each script runs as a child we wait for without blocking it
const go = (s, ...a) => new Promise(ok => { const c = spawn(process.execPath, [path.join(ROOT, 'scripts', s + '.mjs'), ...a], { stdio: ['ignore', 'pipe', 'pipe'] }); let o = ''; c.stdout.on('data', d => o += d); c.stderr.on('data', d => o += d); c.on('close', code => { if (code) throw new Error(s + ' exited ' + code + ': ' + o); ok(code); }); });
await go('new', url, dir);
const qa = JSON.parse(fs.readFileSync(path.join(dir, 'qa.json'), 'utf8')); qa.maxPages = 10; qa.name = 'Fixture shop (test site)'; fs.writeFileSync(path.join(dir, 'qa.json'), JSON.stringify(qa, null, 2));
for (const [s, ...a] of [['crawl'], ['layout', '--quick', '--pages', '1'], ['clicks', '--pages', '1'], ['forms'], ['seo'], ['text'], ['facts']]) { process.stdout.write(`${s}… `); await go(s, dir, ...a); }
if (fs.existsSync(path.join(HERE, 'findings.json'))) fs.copyFileSync(path.join(HERE, 'findings.json'), path.join(dir, 'findings.json'));
await go('report', dir, '--standalone');
const dryLeads = leads;
const report = fs.readFileSync(path.join(dir, 'report.html'), 'utf8');
// A separate, loopback-only run exercises the opt-in path without replacing the dry report.
const local = path.join(dir, 'fixture-submit');
fs.mkdirSync(local);
qa.brief.submitForReal = true;
qa.url = url + 'contact.html';
fs.writeFileSync(path.join(local, 'qa.json'), JSON.stringify(qa));
await go('forms', local, '--submit');
server.close();
const J = a => JSON.parse(fs.readFileSync(path.join(dir, a + '.json'), 'utf8'));
const has = (a, re, sev) => J(a).issues.some(i => re.test(i.title + ' ' + i.detail) && (!sev || i.sev === sev));
const tests = [
  ['standalone report embeds screenshots', () => {
    const html = fs.readFileSync(path.join(dir, 'report-standalone.html'), 'utf8');
    return html.includes('src="data:image/jpeg;base64,') && !html.includes('src="shots/');
  }],
  ['dry run delivers no leads', () => dryLeads === 0],
  ['native GET form data stays off the server', () => getLeaks === 0 && J('forms').forms.some(f => f.steps.filled.requests.some(r => r.method === 'GET'))],
  ['one opt-in POST across two viewports', () => leads === 1 && JSON.parse(fs.readFileSync(path.join(local, 'forms.json'))).realAttempts === 1],
  ['quick report shows actual coverage', () => report.includes('chromium · 4 screen sizes') && report.includes('Partial check') && !report.includes('Engines that did not start')],
  ['crawl finds the broken internal link', () => has('crawl', /nope\.html/, 'P0')],
  ['layout finds sideways scroll on a phone', () => has('layout', /sideways/i, 'P0')],
  ['layout finds overlapping text', () => has('layout', /overlap/i)],
  ['clicks finds the dead button', () => has('clicks', /does nothing/i) && J('clicks').rows.some(r => r.text === 'Learn more' && r.outcome === 'nothing')],
  ['clicks finds the malformed mailto', () => has('clicks', /contact link is malformed/i)],
  ['forms sees the request with the visitor data', () => J('forms').forms.some(f => f.steps.filled.carriesData && f.steps.filled.success)],
  ['forms finds the broken email accepted', () => has('forms', /broken email/i)],
  ['seo finds the missing description', () => has('seo', /no meta description/i)],
  ['seo finds no sitemap', () => has('seo', /sitemap/i)],
  ['text finds lorem ipsum', () => has('text', /lorem/i)],
  ['text finds the doubled word', () => has('text', /doubled/i)],
  ['facts finds years of experience that differ', () => has('facts', /years of experience differ/i)],
  ['facts finds two phone numbers', () => has('facts', /different phone/i)],
  ['facts finds two prices for the Pro plan', () => J('facts').issues.some(i => /different price/i.test(i.title) && /pro plan/.test(i.where))],
  ['facts finds the company name written differently', () => has('facts', /company name/i)],
  ['facts writes the claims worksheet', () => fs.readFileSync(path.join(dir, 'facts', 'claims.md'), 'utf8').includes('10 years of experience')],
  ['report is written', () => fs.existsSync(path.join(dir, 'report.html'))],
];
let fail = 0; console.log('');
for (const [name, f] of tests) { let ok = false; try { ok = f(); } catch (e) { ok = false; } console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) fail++; }
console.log(`\n${tests.length - fail}/${tests.length} pass`);
process.exit(fail ? 1 : 0);
