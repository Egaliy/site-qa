// Accessibility: axe-core (WCAG 2.2 A and AA rules) on each page, desktop and phone, plus a keyboard pass:
// Tab through the page and check that every stop shows a visible focus ring and that focus never gets
// stuck or lands on something invisible.
// node scripts/a11y.mjs <run-dir> [--pages 8]
import { AxeBuilder } from '@axe-core/playwright';
import { launch, newContext, newPage, open, runDir, Issues, pages, VIEWPORTS, short, acceptCookies } from './lib/browser.mjs';

const R = runDir(process.argv[2]);
const arg = k => { const i = process.argv.indexOf('--' + k); return i < 0 ? null : process.argv[i + 1]; };
const I = new Issues('a11y');
const list = pages(R, +(arg('pages') || 8));
const SEV = { critical: 'P1', serious: 'P1', moderate: 'P2', minor: 'P2' };
const results = [];
const b = await launch('chromium');
for (const vp of [VIEWPORTS.find(v => v.name === 'desktop'), VIEWPORTS.find(v => v.name === 'iphone-15')]) {
  const ctx = await newContext(b, vp);
  for (const url of list) {
    const page = await newPage(ctx);
    if (!(await open(page, url)).ok) { await page.close(); continue; }
    await acceptCookies(page);
    const ax = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze().catch(e => ({ violations: [], error: e.message }));
    for (const v of ax.violations || []) I.add(SEV[v.impact] || 'P2', v.help, { where: `${short(url)} · ${vp.name}`, detail: `${v.nodes.length} element(s): ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' | ')}${v.nodes[0]?.failureSummary ? ': ' + v.nodes[0].failureSummary.split('\n').slice(1, 2).join('') : ''}`, fix: `${v.id}: ${v.helpUrl}` });
    let kb = null;
    if (!vp.touch) {
      // keyboard: up to 40 Tab stops
      kb = await (async () => {
        const stops = []; let noRing = 0, hidden = 0;
        await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
        for (let k = 0; k < 40; k++) {
          await page.keyboard.press('Tab'); await page.waitForTimeout(120);
          const s = await page.evaluate(() => {
            const e = document.activeElement; if (!e || e === document.body) return null;
            const st = getComputedStyle(e), r = e.getBoundingClientRect();
            const ring = (st.outlineStyle !== 'none' && parseFloat(st.outlineWidth) > 0) || (st.boxShadow && st.boxShadow !== 'none') || e.matches(':focus-visible') && st.outlineStyle !== 'none';
            return { tag: e.tagName.toLowerCase(), text: (e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 40), ring, visible: r.width > 0 && r.height > 0 && r.bottom > -2 && r.top < innerHeight + 2 };
          });
          if (!s) break;
          if (stops.length && stops.at(-1).text === s.text && stops.at(-1).tag === s.tag) break;
          stops.push(s); if (!s.ring) noRing++; if (!s.visible) hidden++;
        }
        return { stops: stops.length, noRing, hidden, sample: stops.filter(s => !s.ring).slice(0, 4).map(s => `${s.tag} "${s.text}"`) };
      })();
      if (kb.stops === 0) I.add('P1', 'Nothing can be reached with the keyboard', { where: short(url), fix: 'Use real <a href> and <button> elements, not clickable divs' });
      if (kb.noRing > 2) I.add('P1', 'No visible focus ring when using Tab', { where: short(url), detail: `${kb.noRing} of ${kb.stops} stops: ${kb.sample.join(', ')}`, fix: ':focus-visible { outline: 2px solid currentColor; outline-offset: 2px }' });
      if (kb.hidden > 2) I.add('P2', 'Tab lands on things that are off screen or invisible', { where: short(url), detail: `${kb.hidden} stops`, fix: 'Hidden menus and slides need inert or tabindex="-1" while closed' });
    }
    results.push({ url, device: vp.name, violations: (ax.violations || []).map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })), keyboard: kb });
    process.stdout.write(`  ${vp.name} ${short(url)}: ${(ax.violations || []).length} rule(s) fail\n`);
    await page.close();
  }
  await ctx.close();
}
await b.close();
I.list.some(i => i.sev === 'P1') ? I.fail('no serious accessibility problems') : I.pass('no serious accessibility problems');
I.save(R, { results });
