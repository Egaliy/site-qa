// Click everything. On a desktop and on a phone (with taps), every visible link and button on each page is
// clicked and what happened is written down: it went to a page (and that page works), opened a new tab,
// scrolled to a section, opened a menu or a dialog (whose own items are then clicked too, and which must
// close on Escape), sent a request, threw an error, or did nothing at all. mailto: and tel: links are
// checked for a valid address. Forms are never sent: the network guard answers them locally.
// node scripts/clicks.mjs <run-dir> [--pages 8] [--max 60]
import { launch, newContext, newPage, open, runDir, Issues, pages, VIEWPORTS, short, sameSite, acceptCookies } from './lib/browser.mjs';

const R = runDir(process.argv[2]);
const arg = k => { const i = process.argv.indexOf('--' + k); return i < 0 ? null : process.argv[i + 1]; };
const I = new Issues('clicks');
const list = pages(R, +(arg('pages') || R.cfg.clickPages || 8));
const MAX = +(arg('max') || 60);
const DEVICES = [VIEWPORTS.find(v => v.name === 'desktop'), VIEWPORTS.find(v => v.name === 'iphone-15')];
const SEL = 'a[href], button, [role=button], [role=tab], [role=menuitem], summary, input[type=submit], input[type=button], [onclick], label[for]';

// mark every visible clickable with data-qa-id (inside `root` if given) and describe it
const ENUM = ([sel, root, start]) => {
  const vis = e => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; let o = 1; for (let x = e; x && x !== document.documentElement; x = x.parentElement) { const s = getComputedStyle(x); if (s.display === 'none' || s.visibility === 'hidden') return false; o *= +s.opacity; if (o < 0.05) return false; } return true; };
  const scope = root ? document.querySelector(`[data-qa-id="${root}"]`)?.closest('[role=dialog],dialog,nav,[aria-modal],header,aside,ul,div') || document : document;
  let k = start; const out = [];
  for (const e of scope.querySelectorAll(sel)) {
    // Native form actions belong to the guarded forms pass, including GET forms.
    if (e.form && ['submit', 'image'].includes(e.type)) continue;
    if (e.dataset.qaId || !vis(e) || e.disabled || e.closest('[data-qa-id]:not(body)') && e.closest('[data-qa-id]') !== e && e.closest('[data-qa-id]').matches('a,button')) continue;
    e.dataset.qaId = String(k++);
    const r = e.getBoundingClientRect();
    out.push({ id: e.dataset.qaId, tag: e.tagName.toLowerCase(), text: (e.innerText || e.getAttribute('aria-label') || e.title || e.value || e.querySelector('img')?.alt || '').trim().replace(/\s+/g, ' ').slice(0, 60), href: e.getAttribute('href'), abs: e.href || null, target: e.target || '', expanded: e.getAttribute('aria-expanded'), y: Math.round(r.top + scrollY), fixed: !!e.closest('header,nav,[style*=fixed]') });
  }
  return out;
};
const STATE = () => {
  const vis = e => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; let o = 1; for (let x = e; x && x !== document.documentElement; x = x.parentElement) { const s = getComputedStyle(x); if (s.display === 'none' || s.visibility === 'hidden') return false; o *= +s.opacity; if (o < 0.05) return false; } return true; };
  const dialogs = [...document.querySelectorAll('[role=dialog],dialog[open],[aria-modal=true]')].filter(vis).length;
  const expanded = [...document.querySelectorAll('[aria-expanded=true]')].length;
  const fixedVisible = [...document.querySelectorAll('body *')].filter(e => { const s = getComputedStyle(e); return (s.position === 'fixed') && vis(e) && e.getBoundingClientRect().width * e.getBoundingClientRect().height > innerWidth * innerHeight * 0.2; }).length;
  return { url: location.href, y: Math.round(scrollY), dialogs, expanded, fixedVisible, visibleLinks: [...document.querySelectorAll('a[href],button')].filter(vis).length, overflow: getComputedStyle(document.body).overflow + getComputedStyle(document.documentElement).overflow, text: (document.body.innerText || '').length };
};
const changed = (a, b) => a.dialogs !== b.dialogs || a.expanded !== b.expanded || a.fixedVisible !== b.fixedVisible || Math.abs(a.visibleLinks - b.visibleLinks) > 2 || a.overflow !== b.overflow || Math.abs(a.text - b.text) > 40;

const rows = [];
const b = await launch('chromium');
for (const vp of DEVICES) {
  const ctx = await newContext(b, vp);
  for (const url of list) {
    const page = await newPage(ctx);
    let res = await open(page, url); if (!res.ok) { await page.close(); continue; }
    await acceptCookies(page);
    const sign = arr => { const n = {}; return arr.map(x => { const k = `${x.tag}|${x.text}|${x.href}`; n[k] = (n[k] || 0) + 1; return { ...x, sig: `${k}|${n[k]}` }; }); };
    let items = sign(await page.evaluate(ENUM, [SEL, null, 0]));
    const queue = items.slice(0, MAX).map(x => ({ ...x, via: null }));
    let next = 10000, tested = 0, map = null;   // map: sig → data-qa-id on the current load, null while the first load is current
    const reload = async () => { await open(page, url, { wait: 2500 }); await acceptCookies(page); map = Object.fromEntries(sign(await page.evaluate(ENUM, [SEL, null, 0])).map(x => [x.sig, x.id])); };
    for (let qi = 0; qi < queue.length; qi++) {
      const it = queue[qi];
      const where = `${short(url)} · ${vp.name} · "${it.text || it.href || it.tag}"`;
      // contact links: check the address, do not click
      if (it.href && /^(mailto|tel|sms|whatsapp):/i.test(it.href)) {
        const ok = /^mailto:[^@\s]+@[^@\s]+\.[a-z]{2,}/i.test(it.href) || /^tel:\+?[\d\s()-]{6,}$/i.test(it.href) || /^(sms|whatsapp):/i.test(it.href);
        rows.push({ page: short(url), device: vp.name, ...it, outcome: ok ? 'contact link' : 'bad contact link' });
        if (!ok) I.add('P1', 'Contact link is malformed', { where, detail: it.href, fix: 'mailto:name@domain.com or tel:+<country><number> without letters' });
        continue;
      }
      if (it.href && /^javascript:\s*(void|;|$)/i.test(it.href) && !it.text) continue;
      // the element may be gone after earlier clicks: reload and find it again by text and kind
      const idNow = () => (it.via || !map) ? it.id : map[it.sig];
      let h = page.locator(`[data-qa-id="${idNow()}"]`);
      if (!idNow() || !(await h.count()) || !(await h.first().isVisible().catch(() => false))) {
        if (it.via) continue;
        await reload();
        if (!map[it.sig]) { rows.push({ page: short(url), device: vp.name, ...it, outcome: 'not found again', detail: 'gone after a reload (animated or random content): check by hand' }); continue; }
        h = page.locator(`[data-qa-id="${map[it.sig]}"]`);
      }
      const before = await page.evaluate(STATE).catch(() => null);
      const errs = page.errors.length, stopped = ctx.log.stopped.length, reqs = ctx.log.requests.length;
      let popup = null; const onPop = p => { popup = p; }; ctx.on('page', onPop);
      let navStatus = null; const onResp = r => { if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) navStatus = r.status(); }; page.on('response', onResp);
      let outcome = '', detail = '';
      try {
        await h.first().scrollIntoViewIfNeeded({ timeout: 3000 });
        if (vp.touch) await h.first().tap({ timeout: 4000 }); else await h.first().click({ timeout: 4000 });
      } catch (e) {
        const msg = e.message.split('\n')[0];
        outcome = /intercepts pointer events|not receive pointer/i.test(msg) ? 'covered' : 'not clickable';
        detail = (e.message.match(/<[^>]+> (from .*? )?subtree intercepts pointer events/) || [msg])[0].slice(0, 200);
      }
      await page.waitForTimeout(1300);
      if (!outcome && it.href && !/^#/.test(it.href) && !popup) {
        if (it.target === '_blank') { for (let w = 0; w < 15 && !popup; w++) await page.waitForTimeout(200); }
        else if (before && page.url() === before.url) await page.waitForURL(u => String(u) !== before.url, { timeout: 3000 }).catch(() => {});
      }
      ctx.off('page', onPop);
      page.off('response', onResp);
      if (!outcome) {
        const after = await page.evaluate(STATE).catch(() => null);
        if (popup) { outcome = 'new tab'; detail = popup.url(); await popup.close().catch(() => {}); }
        else if (after && before && after.url.split('#')[0] !== before.url.split('#')[0]) { outcome = 'went to page'; detail = after.url; }
        else if (after && before && changed(before, after)) { outcome = 'opened something'; detail = `dialogs ${before.dialogs}→${after.dialogs}, expanded ${before.expanded}→${after.expanded}`; }
        else if (after && before && Math.abs(after.y - before.y) > 40) { outcome = 'scrolled'; detail = `${before.y}→${after.y}`; }
        else if (ctx.log.stopped.length > stopped) { outcome = 'sent a request (stopped)'; detail = ctx.log.stopped.at(-1).url; }
        else if (ctx.log.requests.length > reqs + 1) { outcome = 'loaded something'; }
        else outcome = 'nothing';
        const jsErr = page.errors.slice(errs).filter(e => e.type === 'exception' || (e.type === 'console' && !/Failed to load resource/i.test(e.text)));
        if (jsErr.length) I.add('P1', 'Click throws a JavaScript error', { where, detail: jsErr.map(e => e.text).join(' | '), fix: 'Fix the click handler (see the browser console)' });
        if (outcome === 'went to page') {
          if (navStatus >= 400) I.add('P0', 'Button or link leads to an error page', { where, detail: `${navStatus} ${detail}`, fix: 'Point it to a page that exists' });
          if (it.abs && sameSite(it.abs, url) && it.abs.split('#')[0] !== detail.split('#')[0] && !/\/$/.test(it.abs) === /\/$/.test(detail)) I.add('P2', 'Link lands somewhere else than its href', { where, detail: `href ${it.abs} → ${detail}`, fix: 'Link to the final URL directly (saves a redirect)' });
          if (it.abs && !sameSite(it.abs, url) && !it.target) I.add('P2', 'External link opens in the same tab', { where, detail: it.abs, fix: 'Usually fine; for links away from a landing page target="_blank" rel="noopener" keeps the visitor' });
        }
        if (outcome === 'nothing') {
          const hashOnly = it.href && /^#/.test(it.href);
          I.add(hashOnly ? 'P2' : 'P1', 'Click does nothing', { where, detail: `${it.tag}${it.href ? ' href=' + it.href : ''}`, fix: hashOnly ? 'Anchor to a missing id, or a section already in view' : 'Wire it up, or make it look like plain text' });
        }
        if (outcome === 'opened something') {
          // test what opened: its own clickables, then Escape must close it
          const inside = (await page.evaluate(ENUM, [SEL, it.id, next]).catch(() => [])).filter(x => x.id !== it.id).slice(0, 25);
          next += inside.length + 1;
          if (!it.via) for (const x of inside) queue.splice(qi + 1, 0, { ...x, via: it.text || it.tag });
          await page.keyboard.press('Escape'); await page.waitForTimeout(600);
          const esc = await page.evaluate(STATE).catch(() => null);
          if (esc && after && esc.dialogs >= after.dialogs && after.dialogs > before.dialogs) I.add('P2', 'Dialog does not close on Escape', { where, fix: 'Close dialogs and menus on Escape' });
          if (esc && changed(before, esc) && !inside.length) { /* toggles (accordions) may stay open: fine */ }
        }
        if (outcome === 'went to page' || (outcome === 'opened something' && it.via === null && false)) await reload();
      } else if (outcome === 'covered') I.add('P1', 'Something covers the button', { where, detail, fix: 'An invisible layer sits on top (often an animated or fixed block): pointer-events:none on it, or fix its z-index' });
      rows.push({ page: short(url), device: vp.name, ...it, outcome, detail });
      tested++;
    }
    process.stdout.write(`  ${vp.name} ${short(url)}: ${tested} clicks\n`);
    await page.close();
  }
  await ctx.close();
}
await b.close();
const count = o => rows.filter(r => r.outcome === o).length;
I.pass('clicks made', `${rows.length}`);
count('nothing') ? I.fail('every click does something', `${count('nothing')} do nothing`) : I.pass('every click does something');
I.list.some(i => i.title.includes('error page')) ? I.fail('no click leads to an error page') : I.pass('no click leads to an error page');
I.save(R, { rows, summary: Object.fromEntries([...new Set(rows.map(r => r.outcome))].map(o => [o, count(o)])) });
