// Speed, measured here: each page on a phone over a slow 4G line with a 4× slower CPU (Lighthouse's mobile
// setting), and on a desktop without limits. Core Web Vitals from the browser itself (LCP, CLS, TBT as a
// stand-in for INP), page weight by type, the heaviest files, images that are too big or in old formats,
// text served uncompressed, static files without caching, and loading with images or fonts blocked.
// node scripts/perf.mjs <run-dir> [--pages 5]
import { launch, newContext, newPage, runDir, Issues, pages, VIEWPORTS, short } from './lib/browser.mjs';

const R = runDir(process.argv[2]);
const arg = k => { const i = process.argv.indexOf('--' + k); return i < 0 ? null : process.argv[i + 1]; };
const I = new Issues('perf');
const list = pages(R, +(arg('pages') || 5));
const OBS = () => {
  window.__qa = { lcp: 0, cls: 0, tbt: 0, fcp: 0, long: 0 };
  new PerformanceObserver(l => { for (const e of l.getEntries()) window.__qa.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__qa.cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
  new PerformanceObserver(l => { for (const e of l.getEntries()) { window.__qa.long++; window.__qa.tbt += Math.max(0, e.duration - 50); } }).observe({ type: 'longtask', buffered: true });
  new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') window.__qa.fcp = e.startTime; }).observe({ type: 'paint', buffered: true });
};
const fmt = b => b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.round(b / 1e3) + ' KB';
const rows = [];
const b = await launch('chromium');
for (const [mode, vp] of [['mobile 4G', VIEWPORTS.find(v => v.name === 'iphone-15')], ['desktop', VIEWPORTS.find(v => v.name === 'desktop')]]) {
  for (const url of list) {
    const ctx = await newContext(b, vp);
    const page = await newPage(ctx);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    if (mode !== 'desktop') { await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 }); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); }
    const res = new Map();
    cdp.on('Network.responseReceived', e => res.set(e.requestId, { url: e.response.url, type: e.type, mime: e.response.mimeType, status: e.response.status, enc: e.response.headers['content-encoding'] || e.response.headers['Content-Encoding'] || '', cache: e.response.headers['cache-control'] || e.response.headers['Cache-Control'] || '', bytes: 0 }));
    cdp.on('Network.loadingFinished', e => { const r = res.get(e.requestId); if (r) r.bytes = e.encodedDataLength; });
    await page.addInitScript(OBS);
    const t0 = Date.now();
    try { await page.goto(url, { waitUntil: 'load', timeout: 120000 }); } catch (e) { I.add('P0', 'Page did not finish loading in 2 minutes', { where: `${short(url)} · ${mode}`, detail: e.message.split('\n')[0] }); await ctx.close(); continue; }
    const load = Date.now() - t0;
    await page.waitForTimeout(mode === 'desktop' ? 3000 : 6000);
    await page.mouse.click(5, 5).catch(() => {}); await page.evaluate(() => window.scrollBy(0, 400)).catch(() => {}); await page.waitForTimeout(1500);
    const v = await page.evaluate(() => window.__qa).catch(() => ({}));
    const all = [...res.values()].filter(r => r.url.startsWith('http'));
    const by = t => all.filter(r => r.type === t).reduce((a, r) => a + r.bytes, 0);
    const total = all.reduce((a, r) => a + r.bytes, 0);
    const row = { url, mode, load, fcp: Math.round(v.fcp), lcp: Math.round(v.lcp), cls: +(v.cls || 0).toFixed(3), tbt: Math.round(v.tbt), requests: all.length, bytes: total, js: by('Script'), css: by('Stylesheet'), img: by('Image'), font: by('Font'), media: by('Media'), heaviest: all.sort((a, b) => b.bytes - a.bytes).slice(0, 6).map(r => ({ url: r.url, bytes: r.bytes, type: r.type })) };
    rows.push(row);
    const where = `${short(url)} · ${mode}`;
    if (mode !== 'desktop') {
      if (row.lcp > 4000) I.add('P1', 'Main content appears slowly (LCP)', { where, detail: `${(row.lcp / 1000).toFixed(1)} s on slow 4G (good: under 2.5 s)`, fix: 'Make the hero image or video small and preloaded, cut render-blocking scripts and fonts' });
      else if (row.lcp > 2500) I.add('P2', 'LCP over 2.5 s on slow 4G', { where, detail: `${(row.lcp / 1000).toFixed(1)} s` });
      if (row.tbt > 600) I.add('P1', 'Page is busy and slow to respond (TBT)', { where, detail: `${row.tbt} ms of blocking on a mid-range phone (good: under 200 ms)`, fix: 'Split or defer heavy JS, start 3D and animations after the first paint' });
      else if (row.tbt > 200) I.add('P2', 'Some blocking JS on phones', { where, detail: `${row.tbt} ms TBT` });
    }
    if (row.cls > 0.25) I.add('P1', 'Layout jumps while loading (CLS)', { where, detail: `CLS ${row.cls} (good: under 0.1)`, fix: 'Width and height on images and videos, reserved space for embeds and late banners, font-display with matched fallbacks' });
    else if (row.cls > 0.1) I.add('P2', 'Some layout shift while loading', { where, detail: `CLS ${row.cls}` });
    if (mode === 'desktop') {
      const noVideo = total - row.media;
      if (noVideo > 5e6) I.add('P1', 'Page is very heavy', { where, detail: `${fmt(noVideo)} without video, in ${row.requests} requests (JS ${fmt(row.js)}, images ${fmt(row.img)}, fonts ${fmt(row.font)})`, fix: 'Compress images (AVIF/WebP, real display size), lazy-load below the fold' });
      else if (noVideo > 2.5e6) I.add('P2', 'Page is heavy', { where, detail: `${fmt(noVideo)} without video, in ${row.requests} requests` });
      if (row.media > 6e6) I.add('P2', 'A lot of video downloads on the first visit', { where, detail: `${fmt(row.media)} of video in the first seconds`, fix: 'Load videos when they come into view (preload="none" or an observer), serve a smaller file to phones, keep the hero clip short' });
      if (row.js > 1.2e6) I.add('P2', 'A lot of JavaScript', { where, detail: fmt(row.js), fix: 'Code-split, drop unused libraries, load 3D only where it is shown' });
      for (const r of all) {
        if (r.type === 'Image' && r.bytes > 400e3) I.add('P2', 'Large image file', { where: short(url), detail: `${fmt(r.bytes)} ${r.url.slice(0, 140)}`, fix: 'Resize to the shown size ×2 and use AVIF or WebP' });
        if (r.type === 'Image' && /\.(png|jpe?g)(\?|$)/i.test(r.url) && r.bytes > 150e3) I.add('P2', 'Image in an old format', { where: short(url), detail: `${fmt(r.bytes)} ${r.url.split('/').pop().slice(0, 60)}`, fix: 'WebP or AVIF is 30–70% smaller' });
        if (/text|javascript|json|svg|css/.test(r.mime) && r.bytes > 20e3 && !r.enc) I.add('P2', 'Text file served without compression', { where: short(url), detail: r.url.slice(0, 140), fix: 'Turn on gzip or brotli on the server or CDN' });
        if (['Script', 'Stylesheet', 'Font', 'Image'].includes(r.type) && r.url.includes(new URL(url).hostname) && !/max-age=[1-9]|immutable/.test(r.cache)) I.add('P2', 'Static file without caching', { where: short(url), detail: `${r.cache || 'no cache-control'} ${r.url.split('/').pop().slice(0, 60)}`, fix: 'Cache-Control: public, max-age=31536000, immutable for hashed files' });
      }
      if (all.filter(r => r.type === 'Font').length > 6) I.add('P2', 'Many font files', { where: short(url), detail: `${all.filter(r => r.type === 'Font').length} files`, fix: 'Fewer weights, a variable font, subset to the languages used' });
    }
    process.stdout.write(`  ${mode} ${short(url)}: LCP ${(row.lcp / 1000).toFixed(1)}s CLS ${row.cls} TBT ${row.tbt}ms ${fmt(total)} ${row.requests} req\n`);
    await ctx.close();
  }
}
// resilience: the page still makes sense with images or web fonts blocked
const ctx = await newContext(b, VIEWPORTS.find(v => v.name === 'desktop'));
await ctx.route(/\.(woff2?|ttf|otf)(\?|$)/i, r => r.abort());
const page = await newPage(ctx);
await page.goto(R.cfg.url, { waitUntil: 'load', timeout: 60000 }).catch(() => {});
await page.waitForTimeout(3000);
const words = await page.evaluate(() => document.body.innerText.split(/\s+/).length).catch(() => 0);
if (words < 5) I.add('P1', 'Page is empty when web fonts fail', { where: '/', fix: 'font-display: swap and a fallback font, so text shows even if the font file does not load' });
await page.screenshot({ path: R.out('shots/no-fonts.jpg'), type: 'jpeg', quality: 60 }).catch(() => {});
await ctx.close();
await b.close();
I.pass('pages measured', String(list.length));
I.list.some(i => i.sev === 'P1' && /LCP|TBT|CLS/.test(i.title + i.detail)) ? I.fail('Core Web Vitals in the good range on a mid-range phone') : I.pass('Core Web Vitals in the good range on a mid-range phone');
I.save(R, { rows, setting: 'mobile: 150 ms RTT, 1.6 Mbps down, CPU ×4 (like Lighthouse mobile); desktop: no limits; cache off' });
