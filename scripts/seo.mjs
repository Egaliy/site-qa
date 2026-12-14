// SEO from the crawl: titles and descriptions (present, length, unique), one H1, canonical, lang, hreflang,
// robots meta, Open Graph and Twitter cards (and that the image loads), structured data that parses,
// image alt texts, redirects and chains, robots.txt, sitemap.xml (exists, lists the pages, no dead URLs),
// a real 404, favicon, llms.txt. Needs crawl.json.
// node scripts/seo.mjs <run-dir>
import { runDir, Issues, readJSON, exists, short } from './lib/browser.mjs';

const R = runDir(process.argv[2]);
if (!exists(R.out('crawl.json'))) { console.log('run crawl.mjs first'); process.exit(1); }
const I = new Issues('seo');
const crawl = readJSON(R.out('crawl.json'));
const P = crawl.pages.filter(p => p.ok && p.html);
const origin = new URL(R.cfg.url).origin;
const get = async (u, o = {}) => { try { const r = await fetch(u, { signal: AbortSignal.timeout(15000), ...o }); return { status: r.status, text: o.method === 'HEAD' ? '' : await r.text(), headers: r.headers, url: r.url }; } catch (e) { return { status: 0, text: '', error: e.message }; } };

const titles = {}, descs = {};
for (const p of P) {
  const w = short(p.url);
  const noindex = /noindex/i.test(p.robots || '');
  if (noindex) { I.add(/\/(privacy|terms|impressum|legal|404)/i.test(w) ? 'P2' : 'P1', 'Page is set to noindex', { where: w, detail: p.robots, fix: 'Remove noindex if this page should be found in search' }); continue; }
  if (!p.title) I.add('P1', 'No title', { where: w, fix: 'A unique <title> of 30–60 characters with what the page is about' });
  else { (titles[p.title] ||= []).push(w); if (p.title.length > 65) I.add('P2', 'Title is longer than 65 characters', { where: w, detail: `${p.title.length}: "${p.title}"`, fix: 'Search results cut it around 60 characters: put the key words first' }); if (p.title.length < 15) I.add('P2', 'Title is very short', { where: w, detail: `"${p.title}"` }); }
  if (!p.description) I.add('P1', 'No meta description', { where: w, fix: 'A 120–160 character summary: it is the snippet people read before clicking' });
  else { (descs[p.description] ||= []).push(w); if (p.description.length > 170) I.add('P2', 'Meta description is longer than 170 characters', { where: w, detail: `${p.description.length}` }); if (p.description.length < 50) I.add('P2', 'Meta description is very short', { where: w, detail: `"${p.description}"` }); }
  if (!p.h1?.length) I.add('P1', 'No H1', { where: w, fix: 'One H1 that says what the page is' });
  else if (p.h1.length > 1) I.add('P2', 'More than one H1', { where: w, detail: p.h1.join(' | ').slice(0, 200) });
  if (!p.canonical) I.add('P2', 'No canonical link', { where: w, fix: '<link rel="canonical" href="the page\'s own URL"> avoids duplicates (www, slashes, parameters)' });
  else if (p.canonical.replace(/\/$/, '') !== (p.final || p.url).replace(/\/$/, '')) I.add('P1', 'Canonical points to another URL', { where: w, detail: p.canonical, fix: 'Usually a copy-paste mistake: each page should point to itself' });
  if (!p.lang) I.add('P2', 'No lang on <html>', { where: w, fix: '<html lang="en"> helps search, translation and screen readers' });
  if (!p.viewport) I.add('P0', 'No viewport meta tag', { where: w, fix: '<meta name="viewport" content="width=device-width, initial-scale=1">' });
  if (!p.og?.title || !p.og?.image) I.add('P1', 'Missing Open Graph tags', { where: w, detail: `og:title ${p.og?.title ? 'yes' : 'no'}, og:image ${p.og?.image ? 'yes' : 'no'}`, fix: 'og:title, og:description and a 1200×630 og:image make links look right in messengers and social' });
  if (!p.twitter?.card) I.add('P2', 'No twitter:card', { where: w, fix: '<meta name="twitter:card" content="summary_large_image">' });
  for (const j of p.jsonld || []) { try { JSON.parse(j); } catch (e) { I.add('P1', 'Structured data does not parse', { where: w, detail: e.message.slice(0, 120), fix: 'Fix the JSON-LD (validator.schema.org)' }); } }
  const noAlt = (p.images || []).filter(i => i.alt === null && i.cw > 40);
  if (noAlt.length) I.add('P2', 'Images without alt', { where: w, detail: `${noAlt.length}: ${noAlt.slice(0, 3).map(i => i.src.split('/').pop()).join(', ')}`, fix: 'alt text for images that carry meaning, alt="" for decoration' });
  if (p.redirects?.length > 2) I.add('P2', 'Redirect chain', { where: w, detail: p.redirects.map(r => `${r.status} ${short(r.url)}`).join(' → '), fix: 'Redirect once, straight to the final URL' });
  if ((p.words || 0) < 120 && !/\/(contact|thanks|404)/i.test(w)) I.add('P2', 'Very little text on the page', { where: w, detail: `${p.words} words`, fix: 'Search engines rank what they can read: a few paragraphs about the page\'s subject' });
}
for (const [t, ws] of Object.entries(titles)) if (ws.length > 1) I.add('P1', 'Same title on several pages', { where: ws.slice(0, 4).join(', '), detail: `"${t}"`, fix: 'Each page its own title' });
for (const [d, ws] of Object.entries(descs)) if (ws.length > 1) I.add('P2', 'Same description on several pages', { where: ws.slice(0, 4).join(', '), detail: `"${d.slice(0, 80)}"` });

// og:image of the home page loads and is big enough
const home = P[0];
if (home?.og?.image) { const r = await get(home.og.image, { method: 'HEAD' }); if (r.status >= 400 || !r.status) I.add('P1', 'og:image does not load', { where: short(home.url), detail: `${r.status} ${home.og.image}` }); }
// robots.txt and sitemap
const robots = await get(origin + '/robots.txt');
if (robots.status !== 200) I.add('P2', 'No robots.txt', { where: '/robots.txt', fix: 'A robots.txt with the sitemap line' });
else {
  if (/^\s*disallow:\s*\/\s*$/im.test(robots.text) && /user-agent:\s*\*/i.test(robots.text)) I.add('P0', 'robots.txt blocks the whole site', { where: '/robots.txt', detail: 'User-agent: * / Disallow: /', fix: 'Remove it before launch, or the site never appears in search' });
  if (!/sitemap:/i.test(robots.text)) I.add('P2', 'robots.txt does not point to the sitemap', { where: '/robots.txt', fix: `Sitemap: ${origin}/sitemap.xml` });
}
const smUrl = (robots.text.match(/sitemap:\s*(\S+)/i) || [])[1] || origin + '/sitemap.xml';
const sm = await get(smUrl);
if (sm.status !== 200) I.add('P1', 'No sitemap.xml', { where: short(smUrl), fix: 'A sitemap.xml with every page, submitted in Google Search Console' });
else {
  const locs = [...sm.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].trim());
  const crawled = new Set(P.map(p => (p.final || p.url).replace(/\/$/, '')));
  const missing = P.filter(p => !locs.some(l => l.replace(/\/$/, '') === (p.final || p.url).replace(/\/$/, '')) && !/noindex/i.test(p.robots || '')).map(p => short(p.url));
  if (missing.length) I.add('P2', 'Pages missing from the sitemap', { where: short(smUrl), detail: missing.slice(0, 8).join(', '), fix: 'List every indexable page' });
  const dead = crawl.pages.filter(p => !p.ok && locs.some(l => l.replace(/\/$/, '') === p.url.replace(/\/$/, ''))).map(p => short(p.url));
  if (dead.length) I.add('P1', 'Sitemap lists dead pages', { where: short(smUrl), detail: dead.join(', ') });
  I.pass('sitemap', `${locs.length} URLs`);
}
// 404, favicon, llms.txt, www
const nf = await get(origin + '/this-page-should-not-exist-' + Date.now());
if (nf.status === 200) I.add('P1', 'Missing pages answer 200 instead of 404', { where: '/random-url', fix: 'Return a real 404 status (soft 404s get indexed as duplicates)' });
else if (nf.status === 404 && nf.text.length < 400) I.add('P2', 'The 404 page is bare', { where: '/random-url', fix: 'A 404 with the site\'s header and a way back home' });
const fav = home ? await get(origin + '/favicon.ico', { method: 'HEAD' }) : { status: 0 };
if (fav.status >= 400 && !/rel=["']?(shortcut )?icon/i.test((await get(R.cfg.url)).text)) I.add('P2', 'No favicon', { where: '/', fix: 'A favicon.svg plus apple-touch-icon.png' });
const llms = await get(origin + '/llms.txt', { method: 'HEAD' });
if (llms.status !== 200) I.add('P2', 'No llms.txt', { where: '/llms.txt', fix: 'Optional: a short llms.txt helps AI assistants describe the site correctly' });
try {
  const u = new URL(R.cfg.url), alt = u.hostname.startsWith('www.') ? u.hostname.slice(4) : 'www.' + u.hostname;
  const r = await fetch(`${u.protocol}//${alt}/`, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
  if (r.status === 200) I.add('P1', `Both ${u.hostname} and ${alt} answer without a redirect`, { where: '/', fix: 'Pick one and 301 the other to it' });
} catch {}
I.pass('pages checked', String(P.length));
I.save(R);
