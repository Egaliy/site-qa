// Layout on every device and browser engine. For each page × engine × viewport: sideways scroll and the
// element that causes it, elements cut by the right edge, text overlapping text or buttons, text cut off
// inside its box, tap targets too small on touch screens, text too small to read, broken and blurry
// images, JS errors. Screenshots of the first screen and of the whole page, and contact sheets to look at.
// node scripts/layout.mjs <run-dir> [--pages 6] [--quick]
//   --quick  Chromium only, 4 viewports (for a fast re-check after fixes)
import fs from 'fs';
import { launch, newContext, newPage, open, warm, runDir, Issues, pages, VIEWPORTS, short, slug, acceptCookies } from './lib/browser.mjs';
import { sheet } from './lib/sheet.mjs';

const R = runDir(process.argv[2]);
const arg = k => { const i = process.argv.indexOf('--' + k); return i < 0 ? null : process.argv[i + 1]; };
const quick = process.argv.includes('--quick');
const I = new Issues('layout');
const list = pages(R, +(arg('pages') || R.cfg.layoutPages || 6));
const VP = n => VIEWPORTS.find(v => v.name === n);
const picked = R.cfg.viewports?.length ? R.cfg.viewports.map(VP).filter(Boolean) : VIEWPORTS;
const plan = quick ? { chromium: ['iphone-15', 'ipad', 'laptop', 'full-hd'].map(VP) }
  : { chromium: picked, webkit: ['iphone-se', 'iphone-15', 'ipad', 'desktop'].map(VP), firefox: ['android', 'laptop', 'desktop'].map(VP) };
for (const e of Object.keys(plan)) if (!(R.cfg.engines || ['chromium', 'webkit', 'firefox']).includes(e)) delete plan[e];
fs.mkdirSync(R.out('shots/layout'), { recursive: true });

const PROBE = () => {
  const W = document.documentElement.clientWidth, out = { sideways: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - W, offenders: [], overlaps: [], clipped: [], small: [], tiny: [], images: [] };
  // painted for real: has size, not hidden, and every ancestor lets it show (opacity, visibility, clip)
  const vis = e => {
    const r = e.getBoundingClientRect(); if (r.width <= 1 || r.height <= 1 || r.bottom < -5000) return false;
    let o = 1; for (let x = e; x && x !== document.documentElement; x = x.parentElement) { const s = getComputedStyle(x); if (s.display === 'none' || s.visibility === 'hidden' || s.contentVisibility === 'hidden') return false; o *= +s.opacity; if (o < 0.05) return false; if (s.clipPath && /inset\(\s*(50|100)%|circle\(\s*0/.test(s.clipPath)) return false; }
    return true;
  };
  // effective opacity: overlaps only count between elements that are fully shown (not mid-fade)
  const opa = e => { let o = 1; for (let x = e; x && x !== document.documentElement; x = x.parentElement) o *= +getComputedStyle(x).opacity; return o; };
  const name = e => (e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '')).slice(0, 80);
  const label = e => (e.innerText || e.getAttribute('aria-label') || e.value || '').trim().replace(/\s+/g, ' ').slice(0, 50);
  const fixedish = e => { for (let x = e; x && x !== document.body; x = x.parentElement) { const p = getComputedStyle(x).position; if (p === 'fixed' || p === 'sticky') return true; } return false; };
  const all = [...document.body.querySelectorAll('*')];
  // what sticks out past the right edge (only the outermost culprit, inside no clipping parent)
  if (out.sideways > 1) for (const e of all) {
    const r = e.getBoundingClientRect(); if (r.right <= W + 1 || !vis(e)) continue;
    let clipped = false; for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) { const o = getComputedStyle(x).overflowX; if (o === 'hidden' || o === 'clip' || o === 'auto' || o === 'scroll') { clipped = true; break; } }
    if (!clipped && !(e.parentElement && e.parentElement.getBoundingClientRect().right > W + 1)) out.offenders.push({ el: name(e), right: Math.round(r.right), w: Math.round(r.width) });
    if (out.offenders.length > 5) break;
  }
  // text leaves and controls
  const texts = all.filter(e => vis(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().length > 1));
  const controls = all.filter(e => vis(e) && e.matches('a[href], button, [role=button], input, select, textarea, summary'));
  const boxes = [...new Set([...texts, ...controls])].slice(0, 1500).map(e => ({ e, r: e.getBoundingClientRect(), rs: getComputedStyle(e).display === 'inline' ? [...e.getClientRects()] : [e.getBoundingClientRect()], f: fixedish(e), o: opa(e) }));
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j]; if (a.f !== b.f || a.o < 0.9 || b.o < 0.9) continue;
    if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
    // inline text that wraps has one box per line: compare those, not the bounding box around both lines
    const hit = a.rs.some(ra => b.rs.some(rb => { const x = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), y = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top); return x > 4 && y > 4 && x * y > 0.25 * Math.min(ra.width * ra.height, rb.width * rb.height); }));
    if (hit) {
      out.overlaps.push({ a: label(a.e) || name(a.e), b: label(b.e) || name(b.e), y: Math.round(a.r.top + scrollY) });
      if (out.overlaps.length > 8) break;
    }
    if (out.overlaps.length > 8) break;
  }
  for (const { e } of boxes) {
    const s = getComputedStyle(e);
    if ((e.scrollWidth > e.clientWidth + 2 && /hidden|clip/.test(s.overflowX) && s.textOverflow !== 'ellipsis') || (e.scrollHeight > e.clientHeight + 4 && /hidden|clip/.test(s.overflowY) && !s.webkitLineClamp?.match(/\d/) && e.clientHeight > 0 && e.clientHeight < 400)) out.clipped.push({ el: name(e), text: label(e) });
    const fs = parseFloat(s.fontSize); if (fs < 12 && label(e).length > 3) out.small.push({ el: name(e), text: label(e), px: fs });
  }
  for (const e of controls) { const r = e.getBoundingClientRect(); if ((r.width < 24 || r.height < 24) && !e.matches('input[type=hidden]') && label(e).length < 40 && !(e.tagName === 'A' && getComputedStyle(e).display === 'inline')) out.tiny.push({ el: name(e), text: label(e), w: Math.round(r.width), h: Math.round(r.height) }); }
  for (const i of document.images) {
    if (!vis(i)) continue;
    if (i.complete && i.naturalWidth === 0 && (i.currentSrc || i.src)) out.images.push({ kind: 'broken', src: (i.currentSrc || i.src).slice(0, 160) });
    else if (i.naturalWidth && i.clientWidth > 80 && i.naturalWidth < i.clientWidth * devicePixelRatio * 0.6 && !/\.svg/i.test(i.currentSrc)) out.images.push({ kind: 'blurry', src: (i.currentSrc || i.src).slice(0, 160), natural: i.naturalWidth, shown: Math.round(i.clientWidth * devicePixelRatio) });
  }
  out.clipped = out.clipped.slice(0, 8); out.small = out.small.slice(0, 8); out.tiny = out.tiny.slice(0, 12); out.images = out.images.slice(0, 10);
  return out;
};

const results = [], firsts = {}, fulls = {};
for (const [engine, vps] of Object.entries(plan)) {
  let b; try { b = await launch(engine); } catch (e) { I.add('P1', `${engine} could not start`, { detail: e.message.split('\n')[0], fix: 'npx playwright install ' + engine }); continue; }
  for (const vp of vps) {
    const ctx = await newContext(b, vp, { engine });
    const page = await newPage(ctx);
    for (const url of list) {
      page.errors.length = 0;
      const res = await open(page, url);
      if (!res.ok) { I.add('P0', 'Page does not open', { where: `${short(url)} · ${engine} ${vp.name}`, detail: res.error }); continue; }
      await acceptCookies(page);
      await warm(page);
      const tag = `${slug(url)}--${engine}-${vp.name}`;
      const first = R.out(`shots/layout/${tag}.jpg`), full = R.out(`shots/layout/${tag}-full.jpg`);
      await page.screenshot({ path: first, type: 'jpeg', quality: 70 }).catch(() => {});
      const H = await page.evaluate(() => document.documentElement.scrollHeight).catch(() => 0);
      await page.screenshot({ path: full, type: 'jpeg', quality: 55, fullPage: true, clip: { x: 0, y: 0, width: vp.width, height: Math.min(H, 14000) } }).catch(() => {});
      const p = await page.evaluate(PROBE).catch(e => ({ error: e.message }));
      const where = `${short(url)} · ${engine} ${vp.name} ${vp.width}×${vp.height}`, shot = `shots/layout/${tag}.jpg`;
      if (p.sideways > 1) I.add(vp.touch ? 'P0' : 'P1', 'Page scrolls sideways', { where, shot, detail: `${p.sideways}px wider than the screen. Sticking out: ${p.offenders.map(o => o.el).join(', ') || 'not found (look at the full shot)'}`, fix: 'Find the wide element (often a 100vw block, a long word or a fixed-width image) and constrain it; overflow-x:clip on the section as a last resort' });
      for (const o of p.overlaps || []) I.add('P1', 'Text overlaps other text or a button', { where, shot, detail: `"${o.a}" over "${o.b}" at y≈${o.y}`, fix: 'Give the blocks room at this width: wrap, stack or shrink' });
      for (const c of p.clipped || []) I.add('P1', 'Text is cut off inside its box', { where, shot, detail: `${c.el} "${c.text}"`, fix: 'Let the box grow with its text, or use an ellipsis on purpose' });
      if (vp.touch) for (const s of p.small || []) I.add('P2', 'Text under 12px on a phone', { where, detail: `${s.el} ${s.px}px "${s.text}"`, fix: 'At least 12px for small print, 16px for body text' });
      if (vp.touch) for (const t of p.tiny || []) I.add('P2', 'Tap target smaller than 24×24px', { where, detail: `${t.el} "${t.text}" ${t.w}×${t.h}`, fix: 'Make the hit area at least 24px (44px is comfortable) with padding' });
      for (const im of p.images || []) I.add(im.kind === 'broken' ? 'P1' : 'P2', im.kind === 'broken' ? 'Image does not load' : 'Image is blurry at this size', { where, detail: im.kind === 'broken' ? im.src : `${im.src}: ${im.natural}px file shown at ${im.shown}px`, fix: im.kind === 'broken' ? 'Fix the path or the file' : 'Serve a larger file (srcset) for high-density screens' });
      for (const e of page.errors.filter(x => x.type !== 'http')) I.add('P1', 'JavaScript error', { where: `${short(url)} · ${engine}`, detail: e.text, fix: 'Fix the script; errors in one browser often mean a missing API or a syntax it does not know' });
      results.push({ url, engine, viewport: vp.name, ...p, errors: page.errors });
      (firsts[url] ||= []).push({ file: first, label: `${engine} · ${vp.name} ${vp.width}×${vp.height}` });
      (fulls[`${engine}-${vp.name}`] ||= []).push({ file: full, label: short(url) });
      process.stdout.write(`  ${engine} ${vp.name} ${short(url)}${p.sideways > 1 ? ' SIDEWAYS' : ''}${p.overlaps?.length ? ' overlaps:' + p.overlaps.length : ''}\n`);
    }
    await ctx.close();
  }
  await b.close();
}
// sheets: one per page with every engine and size, one per device with the whole pages
let n = 0;
for (const [url, items] of Object.entries(firsts)) await sheet(items, R.out(`shots/sheet-page-${String(++n).padStart(2, '0')}-${slug(url)}.jpg`), { cols: 5, tile: 300, title: `${url}: first screen on every device and engine` });
for (const [k, items] of Object.entries(fulls)) await sheet(items, R.out(`shots/sheet-full-${k}.jpg`), { cols: Math.min(items.length, 6), tile: 220, title: `${k}: whole pages` });
const any = t => I.list.some(i => i.title === t);
any('Page scrolls sideways') ? I.fail('no sideways scroll') : I.pass('no sideways scroll');
any('Text overlaps other text or a button') ? I.fail('no overlapping text') : I.pass('no overlapping text');
any('JavaScript error') ? I.fail('no JS errors') : I.pass('no JS errors');
const engines = [...new Set(results.map(r => r.engine))];
const viewports = [...new Set(results.map(r => r.viewport))];
const expected = list.length * Object.values(plan).flat().length;
if (!results.length) throw new Error('No layout results. Check engines, viewports and page availability.');
I.pass('screens checked', `${results.length} (${list.length} pages × ${Object.values(plan).flat().length} engine-device pairs)`);
I.save(R, { results, engines, viewports, expected, quick });
console.log('look at', R.out('shots/sheet-*.jpg'));
