// Text: every page's visible text goes to text/<page>.txt for Claude to read for sense, tone and logic.
// Automatic part: spelling (cspell, English and Russian dictionaries, words the site uses a lot are
// treated as its own vocabulary), placeholders left in (lorem ipsum, TODO, undefined, NaN, {{ }}),
// doubled words, one word spelled several ways, and contacts or prices that differ between pages.
// node scripts/text.mjs <run-dir> [--pages 30]
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { launch, newContext, newPage, open, runDir, Issues, pages, VIEWPORTS, short, slug, acceptCookies, warm } from './lib/browser.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const R = runDir(process.argv[2]);
const arg = k => { const i = process.argv.indexOf('--' + k); return i < 0 ? null : process.argv[i + 1]; };
const I = new Issues('text');
const list = pages(R, +(arg('pages') || 30));
fs.mkdirSync(R.out('text'), { recursive: true });
const texts = {};
const b = await launch('chromium');
const ctx = await newContext(b, VIEWPORTS.find(v => v.name === 'desktop'));
const page = await newPage(ctx);
for (const url of list) {
  if (!(await open(page, url, { wait: 1500 })).ok) continue;
  await acceptCookies(page); await warm(page);
  const t = await page.evaluate(() => {
    const alts = [...document.images].map(i => i.alt).filter(Boolean);
    const meta = [document.title, document.querySelector('meta[name=description]')?.content || ''];
    return { body: document.body.innerText, alts, meta, buttons: [...document.querySelectorAll('button, a')].map(e => (e.innerText || '').trim()).filter(t => t && t.length < 40) };
  });
  texts[url] = t;
  fs.writeFileSync(R.out(`text/${slug(url)}.txt`), `${url}\n\n# title / description\n${t.meta.join('\n')}\n\n# page\n${t.body}\n\n# image alt texts\n${t.alts.join('\n')}\n`);
  process.stdout.write(`  ${short(url)}: ${t.body.split(/\s+/).length} words\n`);
}
await b.close();

const all = Object.entries(texts);
// placeholders and leftovers
const LEFT = [[/lorem ipsum|dolor sit amet/i, 'Lorem ipsum left in'], [/\b(TODO|TBD|FIXME|XXX)\b/, 'TODO / TBD left in'], [/\bundefined\b|\bNaN\b|\[object Object\]|\bnull\b(?! ?(and|or|hypothesis))/, '"undefined", "NaN" or "null" shown to visitors'], [/\{\{.*?\}\}|\$\{.*?\}|%[a-z_]+%/i, 'Template variable shown as text'], [/(example\.com|555-0|\+1 ?\(?555|your (company|name|email) here|placeholder)/i, 'Placeholder contact or text'], [/\b(\w{3,})[ \t]+\1\b/i, 'Doubled word']];
for (const [url, t] of all) for (const [re, title] of LEFT) {
  const m = t.body.match(re) || t.meta.join(' ').match(re);
  if (m) I.add(/Doubled/.test(title) ? 'P2' : 'P1', title, { where: short(url), detail: `…${(t.body.slice(Math.max(0, (m.index || 0) - 40), (m.index || 0) + 60)).replace(/\s+/g, ' ')}…`, fix: 'Replace with the real text' });
}
// the same word spelled differently across the site (JavaScript / Javascript, e-mail / email)
const forms = {};
for (const [, t] of all) for (const w of (t.body.match(/\p{L}[\p{L}\p{N}.-]*[\p{L}\p{N}]/gu) || []).filter(w => w.length >= 4)) { const k = w.toLowerCase().replace(/[-.]/g, ''); (forms[k] ||= {})[w] = ((forms[k] ||= {})[w] || 0) + 1; }
const shape = w => w === w.toLowerCase() ? 'lower' : w === w.toUpperCase() ? 'upper' : w === w[0].toUpperCase() + w.slice(1).toLowerCase() ? 'title' : 'mixed';
for (const [, v] of Object.entries(forms)) {
  const ws = Object.keys(v); if (ws.length < 2) continue;
  const joined = ws.some(w => /[-.]/.test(w)) && ws.some(w => !/[-.]/.test(w));      // e-mail / email
  const mixed = ws.some(w => shape(w) === 'mixed') && new Set(ws.filter(w => shape(w) !== 'upper')).size > 1;   // JavaScript / Javascript
  if ((joined || mixed) && Object.values(v).reduce((a, b) => a + b, 0) > 2)
    I.add('P2', 'Same word written several ways', { detail: Object.entries(v).map(([w, n]) => `${w} ×${n}`).join(', '), fix: 'Pick one spelling (brand names especially) and use it everywhere' });
}
// contacts and prices that differ between pages
const grab = (re, norm = x => x) => { const m = {}; for (const [url, t] of all) for (const x of (t.body.match(re) || []).map(norm)) (m[x] ||= new Set()).add(short(url)); return m; };
const emails = grab(/[\w.+-]+@[\w-]+\.[\w.]{2,}/g, x => x.toLowerCase());
const phones = grab(/\+?\d[\d\s().-]{8,}\d/g, x => x.replace(/[^\d+]/g, '')).valueOf();
const realPhones = Object.fromEntries(Object.entries(phones).filter(([p]) => p.replace('+', '').length >= 10 && p.replace('+', '').length <= 13 && !/^(19|20)\d\d/.test(p.replace('+', ''))));
if (Object.keys(emails).length > 2) I.add('P2', 'Several contact emails across the site', { detail: Object.entries(emails).map(([e, s]) => `${e} (${[...s].slice(0, 2).join(', ')})`).join('; '), fix: 'Check they are all meant to be there and all read' });
if (Object.keys(realPhones).length > 1) I.add('P1', 'Different phone numbers on different pages', { detail: Object.entries(realPhones).map(([e, s]) => `${e} (${[...s].slice(0, 2).join(', ')})`).join('; '), fix: 'One number, the same everywhere, unless they are meant for different things' });
// spelling with cspell
let unknown = [];
try {
  const own = Object.entries(forms).filter(([, v]) => Object.values(v).reduce((a, b) => a + b, 0) >= 3).map(([, v]) => Object.keys(v)[0]);
  const cfg = R.out('text/cspell.json');
  fs.writeFileSync(cfg, JSON.stringify({ version: '0.2', language: 'en,ru', import: [path.join(HERE, '..', 'node_modules', '@cspell', 'dict-ru_ru', 'cspell-ext.json')], words: own, ignoreRegExpList: ['/https?:\\S+/', '/[\\w.+-]+@[\\w-]+\\.[\\w.]+/', '/\\b[A-Z]{2,}\\b/'], minWordLength: 4 }));
  const bin = path.join(HERE, '..', 'node_modules', '.bin', 'cspell');
  let out = '';
  try { out = execFileSync(bin, ['--config', cfg, '--no-progress', '--no-summary', '--unique', '--words-only', R.out('text/*.txt')], { encoding: 'utf8' }); }
  catch (e) { out = e.stdout || ''; }
  unknown = [...new Set(out.split('\n').map(s => s.trim()).filter(Boolean))];
} catch (e) { console.log('cspell:', e.message.split('\n')[0]); }
fs.writeFileSync(R.out('text/unknown-words.txt'), unknown.join('\n') + '\n');
I.pass('pages read', String(all.length));
I.pass('spelling candidates', `${unknown.length} words not in the dictionaries (names included): text/unknown-words.txt`);
I.save(R, { pages: all.map(([u, t]) => ({ url: u, file: `text/${slug(u)}.txt`, words: t.body.split(/\s+/).length })), unknown, emails: Object.fromEntries(Object.entries(emails).map(([k, v]) => [k, [...v]])), phones: Object.fromEntries(Object.entries(realPhones).map(([k, v]) => [k, [...v]])) });
console.log('Claude: read text/*.txt for typos among unknown-words.txt, sense, tone, logic and claims that do not match; add findings to findings.json');
