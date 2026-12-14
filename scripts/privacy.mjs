// Cookies, consent, legal pages, analytics and basic security, by the countries in qa.json → brief.countries
// (EU, UK, US, CA, RU, ... ; empty means the strictest set, EU). Fresh visits with no stored consent:
//   1. before any click: which cookies are set and which trackers load or send hits
//   2. after "Reject": nothing non-essential may load or send
//   3. after "Accept": the expected analytics must load and count the page view
// Then the legal pages (privacy, cookies, terms, imprint, offer, consent) are found, opened and read for
// what they must name: the trackers in use, a contact, the company. HTTPS, redirects, mixed content and
// security headers too. This is a checklist, not legal advice: the report says so.
// node scripts/privacy.mjs <run-dir>
import { launch, newContext, newPage, open, runDir, Issues, VIEWPORTS, consentButtons, readJSON, exists, short, sameSite, tracker } from './lib/browser.mjs';

const R = runDir(process.argv[2]);
const I = new Issues('privacy');
const B = R.cfg.brief || {};
const C = (B.countries || []).map(c => String(c).toUpperCase());
const strict = !C.length || C.some(c => ['EU', 'EEA', 'UK', 'GB', 'DE', 'FR', 'IT', 'ES', 'NL', 'AT', 'PL', 'SE', 'BE', 'IE', 'PT', 'DK', 'FI', 'CZ', 'GR', 'RO', 'HU', 'CH', 'NO'].includes(c));
const ru = C.some(c => ['RU', 'RUSSIA', 'РФ', 'BY', 'KZ'].includes(c));
const us = C.some(c => ['US', 'USA', 'CA', 'CALIFORNIA'].includes(c));
const de = C.some(c => ['DE', 'AT', 'GERMANY', 'AUSTRIA'].includes(c));
const law = strict ? 'EU/UK (GDPR, ePrivacy)' : ru ? 'Russia (152-FZ)' : us ? 'US (CCPA, CalOPPA)' : C.join(', ');
const url = R.cfg.url;
const TRACKING_COOKIE = /^(_ga|_gid|_gat|_gcl|_fbp|_fbc|_ym|_hj|_clck|_clsk|_uet|_ttp|_pin|_scid|li_|lidc|bcookie|ajs_|mp_|amplitude|ph_|_tt_|IDE|NID|_rdt|hubspotutk|__hs|_hp2|intercom)/i;

async function visit(mode) {
  const b = await launch('chromium');
  const ctx = await newContext(b, VIEWPORTS.find(v => v.name === 'desktop'));
  const page = await newPage(ctx);
  const t0 = Date.now();
  await open(page, url, { wait: 5000 });
  const out = { mode, banner: await consentButtons(page), cmp: await page.evaluate(() => {
    const s = [...document.scripts].map(x => x.src).join(' ') + ' ' + document.documentElement.innerHTML.slice(0, 400000);
    return ['OneTrust', 'Cookiebot', 'Usercentrics', 'Didomi', 'iubenda', 'Termly', 'CookieYes', 'Osano', 'Klaro', 'Complianz', 'Quantcast', 'TrustArc', 'Axeptio', 'Borlabs', 'CookieScript', 'Consentmanager'].filter(n => s.toLowerCase().includes(n.toLowerCase()));
  }).catch(() => []) };
  const snap = async () => ({ cookies: (await ctx.cookies()).map(c => ({ name: c.name, domain: c.domain, expires: c.expires, third: !sameSite('https://' + c.domain.replace(/^\./, ''), url) })), trackers: [...new Set(ctx.log.trackers.map(t => t.name))], hits: [...new Set(ctx.log.trackers.filter(t => t.hit).map(t => t.name))], storage: await page.evaluate(() => Object.keys(localStorage)).catch(() => []) });
  out.before = await snap();
  if (mode !== 'none') {
    const btn = out.banner[mode];
    if (btn) {
      const n = ctx.log.trackers.length;
      await page.mouse.click(btn.x + btn.w / 2, btn.y + btn.h / 2); await page.waitForTimeout(3000);
      await page.evaluate(() => window.scrollBy(0, 800)).catch(() => {}); await page.waitForTimeout(2000);
      await open(page, url, { wait: 4000 });   // a second page view, as a visitor would make
      out.after = await snap();
      out.afterHits = [...new Set(ctx.log.trackers.slice(n).filter(t => t.hit).map(t => t.name))];
      out.afterLoads = [...new Set(ctx.log.trackers.slice(n).map(t => t.name))];
      out.bannerGone = !(await consentButtons(page))[mode];
    }
  }
  out.mixed = url.startsWith('https:') ? [...new Set(ctx.log.requests.filter(r => r.url.startsWith('http:')).map(r => r.url))].slice(0, 10) : [];
  out.thirdParty = [...new Set(ctx.log.requests.map(r => { try { return new URL(r.url).hostname; } catch { return ''; } }).filter(h => h && !sameSite('https://' + h, url)))];
  out.copyright = await page.evaluate(() => (document.body.innerText.match(/(©|\(c\)|copyright)\s*(\d{4})(\s*[–-]\s*(\d{4}))?/i) || []).slice(2, 5)).catch(() => []);
  out.ms = Date.now() - t0;
  await b.close();
  return out;
}

const none = await visit('none');
const banner = none.banner || {};
const hasBanner = !!(banner.accept || banner.reject || banner.settings || none.cmp.length);
const preHits = none.before.hits, preCookies = none.before.cookies.filter(c => TRACKING_COOKIE.test(c.name));
const W = short(url);
const needConsent = strict && (none.before.trackers.length || preCookies.length);

// 1. before consent
if (preHits.length || preCookies.length) {
  const sev = strict ? 'P0' : ru ? 'P1' : 'P2';
  I.add(sev, 'Tracking starts before consent', { where: W, detail: [preHits.length ? `hits sent: ${preHits.join(', ')}` : '', preCookies.length ? `cookies set: ${preCookies.map(c => c.name).join(', ')}` : ''].filter(Boolean).join('; '), fix: strict ? 'Under GDPR and ePrivacy, analytics and ads may only load after the visitor agrees: block the tags until consent (Consent Mode v2 in "denied" by default, or load the scripts from the banner\'s callback)' : 'Ask before tracking, or at least show a notice' });
  I.fail('no tracking before consent');
} else I.pass('no tracking before consent', none.before.trackers.length ? `trackers wait: ${none.before.trackers.join(', ')}` : 'no trackers found');
if (needConsent && !hasBanner) I.add('P0', 'No cookie banner, but trackers are on the site', { where: W, detail: `trackers: ${none.before.trackers.join(', ')}`, fix: 'Add a consent banner with Accept and Reject on the first screen, or drop the trackers (cookieless analytics like Plausible need no banner)' });
if (hasBanner) {
  I.pass('cookie banner', [banner.accept?.text, banner.reject?.text, banner.settings?.text].filter(Boolean).join(' / ') + (none.cmp.length ? ` (${none.cmp.join(', ')})` : ''));
  if (strict && banner.accept && !banner.reject) I.add('P1', 'No "Reject" next to "Accept" on the banner', { where: W, detail: `accept: "${banner.accept.text}"${banner.settings ? `, settings: "${banner.settings.text}"` : ''}`, fix: 'EU regulators expect refusing to be as easy as accepting: a Reject button on the first layer' });
  if (banner.accept && banner.reject && banner.accept.w * banner.accept.h > 2.2 * banner.reject.w * banner.reject.h) I.add('P2', 'Reject is much smaller than Accept', { where: W, detail: `${Math.round(banner.accept.w)}×${Math.round(banner.accept.h)} vs ${Math.round(banner.reject.w)}×${Math.round(banner.reject.h)}`, fix: 'Same size and weight for both choices' });
}
// 2. reject
let rej = null, acc = null;
if (banner.reject) {
  rej = await visit('reject');
  if (rej.afterHits?.length) I.add(strict ? 'P0' : 'P1', 'Trackers still send data after "Reject"', { where: W, detail: rej.afterHits.join(', '), fix: 'Honour the refusal: the tags must stay off (check the consent defaults and that tags read them)' });
  else I.pass('"Reject" is honoured');
  if (rej.after && !rej.bannerGone) I.add('P1', 'Banner comes back after "Reject"', { where: W, fix: 'Store the choice (a necessary cookie or localStorage) and do not ask on every page' });
}
// 3. accept
if (banner.accept) {
  acc = await visit('accept');
  if (acc.after && !acc.bannerGone) I.add('P1', 'Banner comes back after "Accept"', { where: W, fix: 'Store the choice and do not ask again on the next page' });
}
// analytics actually counts
const loaded = [...new Set([...(acc?.afterLoads || []), ...none.before.trackers])];
const counted = [...new Set([...(acc?.afterHits || []), ...preHits])];
for (const want of B.analytics || []) {
  const ok = loaded.some(n => n.toLowerCase().includes(String(want).toLowerCase().split(' ')[0]));
  if (!ok) I.add('P0', `${want} is not on the site`, { where: W, detail: `found: ${loaded.join(', ') || 'none'}`, fix: 'The tag is missing or blocked: data is not being collected' });
  else if (!counted.some(n => n.toLowerCase().includes(String(want).toLowerCase().split(' ')[0]))) I.add('P1', `${want} loads but sends no page view`, { where: W, fix: 'Check the tag ID, the consent mode, and that the config call runs' });
}
if (!(B.analytics || []).length && !loaded.length) I.add('P2', 'No analytics on the site', { where: W, fix: 'Without analytics nobody sees where visitors come from or where they leave. If that is the plan, fine' });
const dup = Object.entries((acc?.after?.trackers || []).reduce((m, n) => (m[n] = (m[n] || 0) + 1, m), {})).filter(([, k]) => k > 1);
I.pass('trackers found', loaded.join(', ') || 'none');

// 4. legal pages
const crawl = exists(R.out('crawl.json')) ? readJSON(R.out('crawl.json')) : { pages: [], links: [] };
const allLinks = crawl.links?.length ? crawl.links : [];
const find = re => allLinks.find(l => re.test(l.url) || re.test(l.text || ''));
const LEGAL = {
  privacy: /privacy|datenschutz|confidentialit|privacidad|политик|конфиденциальн|персональн/i,
  cookies: /cookie/i,
  terms: /terms|conditions|agb|cgu|условия|соглашени/i,
  imprint: /impressum|imprint|legal notice|mentions légales|aviso legal|реквизит/i,
  offer: /оферт|offer/i,
  consent: /согласие|consent/i,
};
const legal = {};
for (const [k, re] of Object.entries(LEGAL)) {
  const l = find(re); if (!l) continue;
  let text = '', status = l.status;
  try { const r = await fetch(l.url, { signal: AbortSignal.timeout(20000) }); status = r.status; text = (await r.text()).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '); } catch {}
  legal[k] = { url: l.url, status, words: text.split(' ').length, text: text.slice(0, 60000) };
}
const collects = crawl.pages.some(p => p.forms?.length) || loaded.length;
if (!legal.privacy) I.add(collects ? 'P0' : 'P1', 'No privacy policy', { where: W, detail: collects ? 'the site has forms or trackers, so it processes personal data' : '', fix: ru ? 'Политика обработки персональных данных (152-ФЗ), ссылка в подвале и у каждой формы' : 'A privacy policy linked from the footer and from every form: who you are, what you collect, why, how long, which services, the visitor\'s rights, a contact' });
else {
  if (legal.privacy.status >= 400) I.add('P0', 'Privacy policy link is broken', { where: short(legal.privacy.url), detail: legal.privacy.status });
  if (legal.privacy.words < 250) I.add('P1', 'Privacy policy is very short', { where: short(legal.privacy.url), detail: `${legal.privacy.words} words`, fix: 'It must name the controller, purposes, legal bases, recipients (each service), retention, rights and a contact' });
  const txt = (legal.privacy.text + ' ' + (legal.cookies?.text || '')).toLowerCase();
  for (const t of loaded) { const key = t.toLowerCase().split(/[\s/(]/)[0]; if (!txt.includes(key) && !(key === 'google' && txt.includes('google'))) I.add('P1', `Privacy policy does not name ${t}`, { where: short(legal.privacy.url), fix: `List ${t}: what it collects, why, and where the data goes` }); }
  if (!/@|e-?mail|контакт/i.test(legal.privacy.text)) I.add('P1', 'Privacy policy has no contact', { where: short(legal.privacy.url), fix: 'An email for privacy requests' });
  if (B.company && !legal.privacy.text.toLowerCase().includes(B.company.toLowerCase().split(' ')[0])) I.add('P1', 'Privacy policy does not name the company', { where: short(legal.privacy.url), detail: B.company });
  if (!/\b(20\d\d)\b/.test(legal.privacy.text)) I.add('P2', 'Privacy policy has no date', { where: short(legal.privacy.url), fix: '"Last updated: <date>"' });
}
if (needConsent && !legal.cookies && !(legal.privacy?.text || '').toLowerCase().includes('cookie')) I.add('P1', 'No cookie policy', { where: W, fix: 'A cookie policy (or a cookie section in the privacy policy) listing each cookie, its purpose and lifetime' });
if (de && !legal.imprint) I.add('P0', 'No Impressum', { where: W, fix: 'Sites aimed at Germany and Austria need an Impressum: name, address, contact, register number, VAT ID' });
if (ru) {
  if (!legal.consent && crawl.pages.some(p => p.forms?.length)) I.add('P0', 'No consent to personal data processing at the forms (152-FZ)', { where: W, fix: 'Отдельное согласие на обработку ПДн у каждой формы (чекбокс без галочки по умолчанию + ссылка на текст согласия)' });
  if (B.sells && !legal.offer) I.add('P1', 'No public offer (оферта)', { where: W });
}
if (us && collects && !find(/do not sell|your privacy choices|opt.?out/i)) I.add('P2', 'No "Do Not Sell or Share" link', { where: W, fix: 'Needed under CCPA only if the business meets its thresholds and shares data for ads: check with a lawyer' });
if (B.sells && !legal.terms) I.add('P1', 'No terms of service', { where: W, fix: 'Terms for what you sell: payment, refunds, liability' });
if (!crawl.pages.some(p => (p.links || []).some(l => /^(mailto|tel):/i.test(l.raw || ''))) && !crawl.pages.some(p => p.forms?.length)) I.add('P1', 'No way to contact the company', { where: W, fix: 'An email, a phone or a contact form' });
const yr = new Date().getFullYear(), cy = none.copyright.filter(Boolean).map(Number).filter(n => n > 1990);
if (cy.length && Math.max(...cy) < yr) I.add('P2', 'Copyright year is out of date', { where: W, detail: `© ${cy.join('–')}`, fix: `Update to ${yr} or set it from the current date` });

// 5. security basics
const sec = {};
try {
  const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
  const h = Object.fromEntries(r.headers);
  sec.headers = Object.fromEntries(['strict-transport-security', 'content-security-policy', 'x-content-type-options', 'referrer-policy', 'permissions-policy', 'x-frame-options'].map(k => [k, h[k] || null]));
  if (url.startsWith('https:')) {
    const hr = await fetch(url.replace('https:', 'http:'), { redirect: 'manual', signal: AbortSignal.timeout(15000) }).catch(() => null);
    sec.httpRedirect = hr ? `${hr.status} → ${hr.headers.get('location')}` : 'no answer';
    if (hr && !(hr.status >= 300 && hr.status < 400 && (hr.headers.get('location') || '').startsWith('https:'))) I.add('P1', 'http:// does not redirect to https://', { where: W, detail: sec.httpRedirect, fix: 'A 301 from http to https for every URL' });
  } else I.add('P0', 'Site is not on HTTPS', { where: W, fix: 'Browsers mark it "Not secure" and forms leak data: get a certificate (free with Let\'s Encrypt or the host)' });
  if (!sec.headers['strict-transport-security']) I.add('P2', 'No HSTS header', { where: W, fix: 'Strict-Transport-Security: max-age=31536000; includeSubDomains' });
  if (!sec.headers['x-content-type-options']) I.add('P2', 'No X-Content-Type-Options header', { where: W, fix: 'X-Content-Type-Options: nosniff' });
  if (!sec.headers['content-security-policy'] && !sec.headers['x-frame-options']) I.add('P2', 'Page can be framed by any site', { where: W, fix: "Content-Security-Policy: frame-ancestors 'self' (or X-Frame-Options: SAMEORIGIN) against clickjacking" });
  if (!sec.headers['referrer-policy']) I.add('P2', 'No Referrer-Policy header', { where: W, fix: 'Referrer-Policy: strict-origin-when-cross-origin' });
} catch (e) { sec.error = e.message; }
if (none.mixed.length) I.add('P1', 'Mixed content: http:// resources on an https page', { where: W, detail: none.mixed.join(', '), fix: 'Load every resource over https' });

I.save(R, { law, countries: C, visits: { none, reject: rej, accept: acc }, legal: Object.fromEntries(Object.entries(legal).map(([k, v]) => [k, { url: v.url, status: v.status, words: v.words }])), security: sec, note: 'A checklist of common requirements, not legal advice. For anything that matters, ask a lawyer in the countries you serve.' });
