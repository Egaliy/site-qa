// Crawl the site: every same-site page reachable from the start URL (up to qa.json → maxPages), plus
// sitemap.xml entries. For each page: status, redirects, title, description, H1s, canonical, language,
// links, buttons, forms, images, text length. Then every link found (internal and external) gets a status.
// node scripts/crawl.mjs <run-dir>  →  crawl.json
import { launch, newContext, newPage, open, warm, runDir, writeJSON, Issues, sameSite, short } from './lib/browser.mjs';

const R = runDir(process.argv[2]);
const I = new Issues('crawl');
const start = R.cfg.url, max = R.cfg.maxPages || 30, skip = (R.cfg.skip || []).map(s => new RegExp(s));
const norm = u => { try { const x = new URL(u, start); x.hash = ''; if (x.pathname !== '/' && x.pathname.endsWith('/')) x.pathname = x.pathname.slice(0, -1); return x.href; } catch { return null; } };
const isPage = u => sameSite(u, start) && !/\.(pdf|jpe?g|png|gif|webp|avif|svg|mp4|webm|zip|xml|txt|json|css|js|ico|woff2?)$/i.test(new URL(u).pathname) && !skip.some(r => r.test(u));

const queue = [norm(start)], seen = new Set(queue), pagesOut = [], links = new Map();
try {
  const sm = await fetch(new URL('/sitemap.xml', start)).then(r => r.ok ? r.text() : '');
  for (const m of sm.matchAll(/<loc>([^<]+)<\/loc>/g)) { const u = norm(m[1].trim()); if (u && isPage(u) && !seen.has(u)) { seen.add(u); queue.push(u); } }
} catch {}

const b = await launch('chromium');
const ctx = await newContext(b);
const page = await newPage(ctx);
while (queue.length && pagesOut.length < max) {
  const url = queue.shift();
  page.errors.length = 0;
  const chain = [];
  const onResp = r => { if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) chain.push({ url: r.url(), status: r.status() }); };
  page.on('response', onResp);
  const res = await open(page, url, { wait: 1200 });
  page.off('response', onResp);
  if (!res.ok) { pagesOut.push({ url, ok: false, error: res.error }); I.add('P0', 'Page does not open', { where: short(url), detail: res.error }); continue; }
  await warm(page);
  const info = await page.evaluate(() => {
    const vis = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0'; };
    const meta = n => document.querySelector(`meta[name="${n}"], meta[property="${n}"]`)?.content || '';
    return {
      title: document.title, description: meta('description'), lang: document.documentElement.lang || '',
      canonical: document.querySelector('link[rel=canonical]')?.href || '',
      robots: meta('robots'), viewport: meta('viewport'),
      h1: [...document.querySelectorAll('h1')].map(h => h.innerText.trim()).filter(Boolean),
      hreflang: [...document.querySelectorAll('link[rel=alternate][hreflang]')].map(l => [l.hreflang, l.href]),
      og: { title: meta('og:title'), description: meta('og:description'), image: meta('og:image'), url: meta('og:url') },
      twitter: { card: meta('twitter:card'), image: meta('twitter:image') },
      jsonld: [...document.querySelectorAll('script[type="application/ld+json"]')].map(s => s.textContent.slice(0, 20000)),
      links: [...document.querySelectorAll('a[href]')].map(a => ({ href: a.href, raw: a.getAttribute('href'), text: (a.innerText || a.getAttribute('aria-label') || a.title || '').trim().slice(0, 80), visible: vis(a), blank: a.target === '_blank', rel: a.rel })),
      buttons: [...document.querySelectorAll('button, [role=button], input[type=submit], input[type=button]')].filter(vis).map(e => (e.innerText || e.value || e.getAttribute('aria-label') || '').trim().slice(0, 60)),
      forms: [...document.querySelectorAll('form')].map(f => ({ action: f.action, method: f.method, fields: [...f.elements].filter(e => e.name || e.id).map(e => ({ name: e.name || e.id, type: e.type, required: e.required })) })),
      images: [...document.images].map(i => ({ src: i.currentSrc || i.src, alt: i.getAttribute('alt'), w: i.naturalWidth, h: i.naturalHeight, cw: i.clientWidth, ch: i.clientHeight, broken: i.complete && i.naturalWidth === 0 && !!(i.currentSrc || i.src) })),
      words: (document.body.innerText || '').split(/\s+/).filter(Boolean).length,
      html: true,
    };
  }).catch(e => ({ error: e.message }));
  const status = chain[chain.length - 1]?.status || res.status;
  pagesOut.push({ url, final: page.url(), status, redirects: chain.length > 1 ? chain : [], ok: status < 400, errors: [...page.errors], ...info });
  if (status >= 400) I.add('P0', `Page answers ${status}`, { where: short(url) });
  for (const l of info.links || []) {
    const u = norm(l.href); if (!u || !/^https?:/.test(u)) continue;
    if (!links.has(u)) links.set(u, { url: u, from: new Set(), text: l.text });
    links.get(u).from.add(short(url));
    if (isPage(u) && !seen.has(u)) { seen.add(u); queue.push(u); }
  }
  process.stdout.write(`  ${status} ${short(url)}\n`);
}
await b.close();
if (queue.length) I.add('P2', `Crawl stopped at ${max} pages`, { detail: `${queue.length} more pages were found; raise maxPages in qa.json to check them`, fix: 'Raise maxPages if those pages matter' });

// every link once: internal ones we already have, the rest get a HEAD (then GET) request
const done = new Map(pagesOut.map(p => [p.url, p.status]));
const toCheck = [...links.values()].filter(l => !done.has(l.url));
let k = 0;
await Promise.all(Array.from({ length: 8 }, async () => {
  while (k < toCheck.length) {
    const l = toCheck[k++];
    let st = 0;
    try { st = (await fetch(l.url, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'Mozilla/5.0 site-qa link check' } })).status; } catch {}
    if (!st || st === 405 || st === 403 || st === 404) { try { st = (await fetch(l.url, { redirect: 'follow', signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'Mozilla/5.0 site-qa link check' } })).status; } catch { st = st || 0; } }
    done.set(l.url, st);
  }
}));
const linkList = [...links.values()].map(l => ({ url: l.url, text: l.text, from: [...l.from], status: done.get(l.url) || 0, internal: sameSite(l.url, start) }));
for (const l of linkList) {
  if (l.status >= 400 || l.status === 0) {
    const blocked = !l.internal && [0, 401, 403, 429, 999].includes(l.status);
    I.add(blocked ? 'P2' : (l.internal ? 'P0' : 'P1'), blocked ? 'External link could not be verified' : 'Broken link', { where: l.from.slice(0, 3).join(', '), detail: `${l.status || 'no answer'} ${l.url} "${l.text}"`, fix: blocked ? 'Open it by hand: some sites refuse automated checks' : 'Fix or remove the link' });
  }
}
I.pass('pages crawled', `${pagesOut.length}`);
linkList.some(l => l.internal && l.status >= 400) ? I.fail('internal links work') : I.pass('internal links work');
I.save(R, { pages: pagesOut, links: linkList });
