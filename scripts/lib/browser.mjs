// Shared helpers: browsers (Chromium, WebKit, Firefox), devices, the network guard that keeps a QA run
// from polluting analytics or sending real leads, the run folder, and the issue format every check writes.
import { chromium, webkit, firefox, devices } from 'playwright';
import fs from 'fs';
import path from 'path';

// Hosts and paths that record a visit or an event. The guard lets their scripts load (so we can see what
// fires and when) but answers the hits themselves locally, so the site's stats stay clean.
export const TRACKERS = [
  ['Google Analytics', /google-analytics\.com|analytics\.google\.com|\/g\/collect|googletagmanager\.com\/gtag/i],
  ['Google Tag Manager', /googletagmanager\.com\/gtm/i],
  ['Google Ads / DoubleClick', /doubleclick\.net|googleadservices|googlesyndication|google\.com\/pagead/i],
  ['Meta Pixel', /connect\.facebook\.net|facebook\.com\/tr/i],
  ['Yandex Metrica', /mc\.yandex\.(ru|com)|metrika/i],
  ['Microsoft Clarity', /clarity\.ms/i],
  ['Hotjar', /hotjar\.(com|io)/i],
  ['LinkedIn Insight', /snap\.licdn\.com|px\.ads\.linkedin/i],
  ['TikTok Pixel', /analytics\.tiktok\.com/i],
  ['X (Twitter) Pixel', /static\.ads-twitter\.com|analytics\.twitter\.com/i],
  ['Segment', /cdn\.segment\.(com|io)|api\.segment\.io/i],
  ['Mixpanel', /mixpanel\.com/i],
  ['Amplitude', /amplitude\.com/i],
  ['PostHog', /posthog\.com|\/ingest\/(e|decide|batch)/i],
  ['Plausible', /plausible\.io/i],
  ['Umami', /umami\.is|\/umami\.js/i],
  ['Vercel Analytics', /\/_vercel\/(insights|speed-insights)|vercel-insights/i],
  ['Sentry', /sentry\.io|ingest\.sentry/i],
  ['Intercom', /intercom(cdn)?\.(io|com)/i],
];
// requests that are the hit itself (a beacon), as opposed to loading the tracker's script
const HIT = /\/collect|\/g\/collect|\/tr[/?]|\/watch\/|\/webvisor|\/e\/?\?|\/batch|\/track|\/capture|\/i\/v\d|\/api\/event|\/ingest|\/beacon|\/px|\/pixel|insights\/view|\/event/i;

export const tracker = url => (TRACKERS.find(([, re]) => re.test(url)) || [])[0] || null;

export const ENGINES = { chromium, webkit, firefox };

// Phones and tablets get touch and their own user agent; desktops a plain window.
export const VIEWPORTS = [
  { name: 'iphone-se', width: 375, height: 667, dpr: 2, touch: true, device: 'iPhone SE' },
  { name: 'iphone-15', width: 393, height: 852, dpr: 3, touch: true, device: 'iPhone 15' },
  { name: 'android', width: 360, height: 800, dpr: 3, touch: true, device: 'Galaxy S9+' },
  { name: 'small-phone', width: 320, height: 568, dpr: 2, touch: true, device: 'iPhone SE' },
  { name: 'phone-landscape', width: 844, height: 390, dpr: 3, touch: true, device: 'iPhone 13 landscape' },
  { name: 'ipad', width: 820, height: 1180, dpr: 2, touch: true, device: 'iPad Air' },
  { name: 'laptop', width: 1280, height: 800, dpr: 2 },
  { name: 'desktop', width: 1440, height: 900, dpr: 1 },
  { name: 'full-hd', width: 1920, height: 1080, dpr: 1 },
  { name: 'wide', width: 2560, height: 1440, dpr: 1 },
];

export async function launch(engine = 'chromium') {
  const E = ENGINES[engine];
  if (engine === 'chromium') {
    try { return await E.launch({ channel: 'chrome', headless: true }); } catch { /* fall back to Playwright's Chromium */ }
  }
  return E.launch({ headless: true });
}

// A context for one viewport with the guard on. `log` collects every request, every tracker hit and every
// form submission the guard stopped. A form run may authorize one specific request after a dry run.
export async function newContext(browser, vp = VIEWPORTS[7], { formTest = false, engine = 'chromium', storage } = {}) {
  const d = vp.device && devices[vp.device] ? devices[vp.device] : {};
  const opts = { viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.dpr || 1, isMobile: !!vp.touch && engine !== 'firefox', hasTouch: !!vp.touch, locale: 'en-US' };
  if (d.userAgent) opts.userAgent = d.userAgent;
  if (storage) opts.storageState = storage;
  const ctx = await browser.newContext({ ...opts, serviceWorkers: 'block' });
  if (formTest) await ctx.routeWebSocket('**/*', socket => socket.close());
  const log = { requests: [], trackers: [], stopped: [], failed: [] };
  ctx.log = log;
  await ctx.route('**/*', async route => {
    const r = route.request(), url = r.url(), method = r.method(), t = tracker(url);
    log.requests.push({ url, method, type: r.resourceType(), t: Date.now() });
    if (t) {
      log.trackers.push({ name: t, url, method, hit: method !== 'GET' || HIT.test(url), t: Date.now() });
      if (method !== 'GET' || HIT.test(url) || r.resourceType() === 'image' || r.resourceType() === 'ping') return route.fulfill({ status: 204, body: '' });
      if (!ctx.testingForm) return route.continue();
    }
    // Arm before filling, including input listeners and native GET form navigation.
    if (formTest && ctx.testingForm && method === 'GET') {
      if (r.isNavigationRequest() || new URL(url).search || ['fetch', 'xhr'].includes(r.resourceType())) {
        log.stopped.push({ url, method, body: new URL(url).search.slice(1), t: Date.now() });
        return route.fulfill({ status: 204 });
      }
    }
    if (formTest && ctx.allowOnce?.(r)) return route.continue();
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS' && r.resourceType() !== 'websocket') {
      log.stopped.push({ url, method, body: (r.postData() || '').slice(0, 4000), headers: r.headers(), t: Date.now() });
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"qa":"answered locally by site-qa, nothing was sent"}' });
    }
    return route.continue();
  });
  ctx.on('requestfailed', r => log.failed.push({ url: r.url(), error: r.failure()?.errorText }));
  return ctx;
}

export async function newPage(ctx) {
  const page = await ctx.newPage();
  page.errors = [];
  // errors caused by running headless (the page counts as hidden) are not the site's fault
  const NOISE = /document (being|is) hidden|ResizeObserver loop/i;
  page.on('pageerror', e => { const t = String(e.message || e); if (!NOISE.test(t)) page.errors.push({ type: 'exception', text: t.slice(0, 300) }); });
  page.on('console', m => { if (m.type() === 'error' && !NOISE.test(m.text())) page.errors.push({ type: 'console', text: m.text().slice(0, 300) }); });
  page.on('response', r => { if (r.status() >= 400) page.errors.push({ type: 'http', status: r.status(), text: `${r.status()} ${r.url()}`.slice(0, 300) }); });
  return page;
}

export async function open(page, url, { wait = 2500 } = {}) {
  let res = null;
  try { res = await page.goto(url, { waitUntil: 'load', timeout: 60000 }); } catch (e) { return { ok: false, error: e.message.split('\n')[0] }; }
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(wait);
  return { ok: true, status: res?.status(), url: page.url() };
}

// scroll through so lazy content loads, then back to the top
export async function warm(page) {
  for (let k = 0; k < 200; k++) {
    const done = await page.evaluate(() => { window.scrollBy(0, innerHeight * 0.8); return scrollY + innerHeight >= document.documentElement.scrollHeight - 4; }).catch(() => true);
    await page.waitForTimeout(150);
    if (done) break;
  }
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
  await page.waitForTimeout(500);
}

const CONSENT_ACCEPT = /^(accept|accept all|accept cookies|allow all|allow cookies|agree|i agree|got it|ok|okay|принять|принять все|согласен|понятно|хорошо|alle akzeptieren|akzeptieren|tout accepter|accepter|aceptar|aceptar todo)$/i;
const CONSENT_REJECT = /^(reject|reject all|decline|deny|refuse|only necessary|necessary only|essential only|use necessary cookies only|отклонить|отказаться|только необходимые|ablehnen|alle ablehnen|tout refuser|refuser|rechazar|rechazar todo)$/i;
export async function consentButtons(page) {
  return page.evaluate(([acc, rej]) => {
    const A = new RegExp(acc, 'i'), R = new RegExp(rej, 'i'), out = { accept: null, reject: null, settings: null };
    const els = [...document.querySelectorAll('button, [role=button], a, input[type=button], input[type=submit]')].filter(e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; });
    for (const e of els) {
      const t = (e.innerText || e.value || '').trim().replace(/\s+/g, ' ');
      if (!t || t.length > 40) continue;
      const r = e.getBoundingClientRect(), box = { x: r.x, y: r.y, w: r.width, h: r.height, text: t };
      if (!out.accept && A.test(t)) out.accept = box;
      else if (!out.reject && R.test(t)) out.reject = box;
      else if (!out.settings && /settings|preferences|customi[sz]e|manage|настро|einstellungen|paramètres/i.test(t)) out.settings = box;
    }
    return out;
  }, [CONSENT_ACCEPT.source, CONSENT_REJECT.source]).catch(() => ({}));
}

export async function acceptCookies(page) {
  const b = await consentButtons(page);
  if (b.accept) { await page.mouse.click(b.accept.x + b.accept.w / 2, b.accept.y + b.accept.h / 2).catch(() => {}); await page.waitForTimeout(800); return true; }
  return false;
}

// ---- the run folder and the issue format ----
export const readJSON = f => JSON.parse(fs.readFileSync(f, 'utf8'));
export const writeJSON = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 2)); };
export const exists = f => fs.existsSync(f);

export function runDir(arg) {
  if (!arg) { console.log('usage: node scripts/<check>.mjs <run-dir>   (create it with: node scripts/new.mjs <url>)'); process.exit(1); }
  const cfg = path.join(arg, 'qa.json');
  if (!fs.existsSync(cfg)) { console.log(`no qa.json in ${arg}: run node scripts/new.mjs <url> first`); process.exit(1); }
  return { dir: arg, cfg: readJSON(cfg), out: f => path.join(arg, f) };
}

// pages to check: the crawl's list if there is one, else the start URL; `limit` keeps slow checks short
export function pages(R, limit) {
  const f = R.out('crawl.json');
  const list = exists(f) ? readJSON(f).pages.filter(p => p.ok && p.html).map(p => p.url) : [R.cfg.url];
  const pick = R.cfg.pages?.length ? R.cfg.pages : list;
  return limit ? pick.slice(0, limit) : pick;
}

// severity: P0 blocks launch or breaks the law or a lead; P1 a real user notices; P2 polish
export class Issues {
  constructor(area) { this.area = area; this.list = []; this.checks = []; }
  add(sev, title, { where = '', detail = '', fix = '', shot = '' } = {}) {
    const key = `${sev}|${title}|${where}`;
    if (!this.list.some(i => i.key === key)) this.list.push({ key, area: this.area, sev, title, where, detail: String(detail).slice(0, 600), fix, shot });
  }
  pass(name, detail = '') { this.checks.push({ name, ok: true, detail }); }
  fail(name, detail = '') { this.checks.push({ name, ok: false, detail }); }
  save(R, extra = {}) {
    writeJSON(R.out(`${this.area}.json`), { area: this.area, at: new Date().toISOString(), checks: this.checks, issues: this.list.map(({ key, ...i }) => i), ...extra });
    const c = s => this.list.filter(i => i.sev === s).length;
    console.log(`${this.area}: ${this.checks.filter(x => x.ok).length}/${this.checks.length} checks pass · P0 ${c('P0')} · P1 ${c('P1')} · P2 ${c('P2')} → ${R.out(this.area + '.json')}`);
  }
}

export const sameSite = (a, b) => { try { return new URL(a).hostname.replace(/^www\./, '') === new URL(b).hostname.replace(/^www\./, ''); } catch { return false; } };
export const short = u => { try { const x = new URL(u); return (x.pathname + x.search) || '/'; } catch { return u; } };
export const slug = u => short(u).replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home';
