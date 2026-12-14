// Outside audits. Only the URL leaves this machine.
//   Google PageSpeed Insights: lab scores for mobile and desktop, plus real-visitor data (CrUX) when Google
//     has enough traffic for the site. Set PSI_KEY in the environment for a higher quota (optional).
//   W3C Nu HTML validator: markup errors.
//   Mozilla Observatory: security headers grade.
//   SSL Labs: certificate and TLS grade (takes a few minutes for a fresh scan).
// node scripts/audits.mjs <run-dir> [--pages 3] [--no-ssl]
import { runDir, Issues, pages, short } from './lib/browser.mjs';

const R = runDir(process.argv[2]);
const arg = k => { const i = process.argv.indexOf('--' + k); return i < 0 ? null : process.argv[i + 1]; };
const I = new Issues('audits');
const list = pages(R, +(arg('pages') || 3));
const host = new URL(R.cfg.url).hostname;
const J = async (u, o = {}) => { const r = await fetch(u, { signal: AbortSignal.timeout(o.timeout || 120000), ...o }); if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`); return r.json(); };
const out = { psi: [], w3c: [], observatory: null, ssl: null };

for (const url of list) for (const strategy of ['mobile', 'desktop']) {
  const q = new URLSearchParams({ url, strategy }); ['performance', 'accessibility', 'best-practices', 'seo'].forEach(c => q.append('category', c));
  if (process.env.PSI_KEY) q.set('key', process.env.PSI_KEY);
  try {
    const d = await J('https://www.googleapis.com/pagespeedonline/v5/runPagespeed?' + q, { timeout: 180000 });
    const c = d.lighthouseResult.categories, s = k => Math.round((c[k]?.score || 0) * 100);
    const field = d.loadingExperience?.metrics ? Object.fromEntries(Object.entries(d.loadingExperience.metrics).map(([k, v]) => [k, { p75: v.percentile, cat: v.category }])) : null;
    const a = d.lighthouseResult.audits;
    const row = { url, strategy, performance: s('performance'), accessibility: s('accessibility'), bestPractices: s('best-practices'), seo: s('seo'), lcp: a['largest-contentful-paint']?.displayValue, cls: a['cumulative-layout-shift']?.displayValue, tbt: a['total-blocking-time']?.displayValue, field, overall: d.loadingExperience?.overall_category || null,
      opportunities: Object.values(a).filter(x => x.details?.type === 'opportunity' && (x.details.overallSavingsMs > 300)).sort((x, y) => y.details.overallSavingsMs - x.details.overallSavingsMs).slice(0, 5).map(x => `${x.title} (−${(x.details.overallSavingsMs / 1000).toFixed(1)} s)`) };
    out.psi.push(row);
    const where = `${short(url)} · PageSpeed ${strategy}`;
    if (row.performance < 50) I.add('P1', 'PageSpeed performance score under 50', { where, detail: `${row.performance}/100 · LCP ${row.lcp}, TBT ${row.tbt}, CLS ${row.cls}. ${row.opportunities.join('; ')}`, fix: 'Start with the biggest savings PageSpeed lists' });
    else if (row.performance < 80) I.add('P2', 'PageSpeed performance score under 80', { where, detail: `${row.performance}/100 · ${row.opportunities.join('; ')}` });
    if (row.seo < 90) I.add('P2', 'PageSpeed SEO score under 90', { where, detail: `${row.seo}/100` });
    if (row.bestPractices < 90) I.add('P2', 'PageSpeed best-practices score under 90', { where, detail: `${row.bestPractices}/100` });
    if (row.overall === 'SLOW') I.add('P1', 'Real visitors find the site slow (Chrome UX Report)', { where, detail: JSON.stringify(row.field), fix: 'Field data is what Google ranks by: fix LCP and INP first' });
    process.stdout.write(`  PageSpeed ${strategy} ${short(url)}: perf ${row.performance} a11y ${row.accessibility} bp ${row.bestPractices} seo ${row.seo}${row.overall ? ' field ' + row.overall : ''}\n`);
  } catch (e) { out.psi.push({ url, strategy, error: e.message }); I.add('P2', 'PageSpeed Insights did not answer', { where: `${short(url)} · ${strategy}`, detail: /429|quota/i.test(e.message) ? 'daily quota of the shared key is used up' : e.message.slice(0, 160), fix: 'Retry later or set PSI_KEY (free key from Google Cloud); perf.mjs measures speed locally anyway' }); }
}
for (const url of list) {
  try {
    const d = await J(`https://validator.w3.org/nu/?doc=${encodeURIComponent(url)}&out=json`, { headers: { 'user-agent': 'site-qa (https://github.com/Egaliy/site-qa)' }, timeout: 60000 });
    const errs = d.messages.filter(m => m.type === 'error');
    out.w3c.push({ url, errors: errs.length, warnings: d.messages.filter(m => m.type !== 'error').length, sample: errs.slice(0, 8).map(m => `${m.lastLine}: ${m.message}`) });
    if (errs.length) I.add(errs.length > 20 ? 'P2' : 'P2', 'HTML validation errors', { where: short(url), detail: `${errs.length}: ${errs.slice(0, 4).map(m => m.message).join(' | ')}`.slice(0, 500), fix: 'Most are harmless; fix duplicate ids, unclosed elements and invalid nesting first' });
    process.stdout.write(`  W3C ${short(url)}: ${errs.length} errors\n`);
  } catch (e) { out.w3c.push({ url, error: e.message }); }
}
try {
  const d = await J(`https://observatory-api.mdn.mozilla.net/api/v2/scan?host=${host}`, { method: 'POST', timeout: 90000 });
  out.observatory = { grade: d.grade, score: d.score, failed: d.tests_failed, url: d.details_url };
  if (/^[DEF]/.test(d.grade || '')) I.add('P2', `Security headers grade ${d.grade} (Mozilla Observatory)`, { where: host, detail: `${d.tests_failed} tests failed · ${d.details_url}`, fix: 'Add the missing headers listed in the report' });
  process.stdout.write(`  Observatory: ${d.grade} (${d.score})\n`);
} catch (e) { out.observatory = { error: e.message }; }
if (!process.argv.includes('--no-ssl') && R.cfg.url.startsWith('https:')) {
  try {
    let d, t0 = Date.now();
    do { d = await J(`https://api.ssllabs.com/api/v3/analyze?host=${host}&fromCache=on&maxAge=72&all=done`); if (d.status === 'READY' || d.status === 'ERROR') break; await new Promise(r => setTimeout(r, 15000)); } while (Date.now() - t0 < 300000);
    const grades = (d.endpoints || []).map(e => e.grade).filter(Boolean);
    out.ssl = { status: d.status, grades, expires: d.certs?.[0]?.notAfter ? new Date(d.certs[0].notAfter).toISOString().slice(0, 10) : null };
    if (grades.some(g => /^[BCDEFT]/.test(g))) I.add(grades.some(g => /^[DEFT]/.test(g)) ? 'P1' : 'P2', `TLS grade ${grades.join(', ')} (SSL Labs)`, { where: host, fix: 'Turn off old protocols and weak ciphers; most hosts have a one-click modern setting' });
    if (out.ssl.expires && new Date(out.ssl.expires) - Date.now() < 21 * 864e5) I.add('P0', 'Certificate expires within 3 weeks', { where: host, detail: out.ssl.expires, fix: 'Check that auto-renewal works' });
    process.stdout.write(`  SSL Labs: ${d.status} ${grades.join(', ')}${out.ssl.expires ? ', cert until ' + out.ssl.expires : ''}\n`);
  } catch (e) { out.ssl = { error: e.message }; }
}
I.pass('outside audits', ['PageSpeed', 'W3C', 'Observatory', 'SSL Labs'].join(', '));
I.save(R, out);
