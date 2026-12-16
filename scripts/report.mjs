// The report. Reads every <area>.json the checks wrote plus findings.json (Claude's own work: summary,
// fix plan, its own issues, false positives to drop, wording fixes and translations) and writes
// report.html: verdict, scores, the issue register with screenshots, what passed, what was not checked
// and how it was checked.
// node scripts/report.mjs <run-dir> --list   → issues.json with an id per issue group, for findings.json
// node scripts/report.mjs <run-dir>          → report.html
import fs from 'fs';
import path from 'node:path';
import { runDir, readJSON, writeJSON, exists } from './lib/browser.mjs';

const R = runDir(process.argv[2]);
const AREAS = ['layout', 'clicks', 'forms', 'privacy', 'seo', 'a11y', 'text', 'facts', 'perf', 'audits', 'crawl'];
const WEIGHT = { layout: 3, clicks: 3, forms: 3, privacy: 3, seo: 2, a11y: 2, text: 2, facts: 2, perf: 2, audits: 1, crawl: 1 };
const F = exists(R.out('findings.json')) ? readJSON(R.out('findings.json')) : {};
const lang = (F.language || R.cfg.reportLanguage || 'en').slice(0, 2);
const TABLE = {
  en: { title: 'Site check', verdict: 'Verdict', ready: 'Ready to show', fix: 'Ready after the fixes below', not: 'Not ready: fix the blockers first', score: 'Score', summary: 'Summary', plan: 'What to fix, in order', register: 'Problems', passed: 'What passed', screens: 'Screens', notChecked: 'Not checked', how: 'How it was checked', where: 'Where', detail: 'What', todo: 'Fix', P0: 'Blocker', P1: 'Important', P2: 'Minor', more: 'more', none: 'Nothing found.', legal: 'Cookie and legal checks are a checklist of common requirements, not legal advice. For anything that matters, ask a lawyer in the countries you serve.',
    areas: { layout: 'Layout on devices and browsers', clicks: 'Buttons and links', forms: 'Forms and leads', privacy: 'Cookies, legal, security', seo: 'SEO', a11y: 'Accessibility', text: 'Spelling and text', facts: 'Facts and consistency', perf: 'Speed', audits: 'Outside audits', crawl: 'Pages and links', review: 'Read by hand' } },
  ru: { title: 'Проверка сайта', verdict: 'Итог', ready: 'Можно показывать', fix: 'Можно показывать после правок ниже', not: 'Пока нельзя: сначала блокеры', score: 'Оценка', summary: 'Коротко', plan: 'Что исправить, по порядку', register: 'Проблемы', passed: 'Что в порядке', screens: 'Скриншоты', notChecked: 'Не проверялось', how: 'Как проверяли', where: 'Где', detail: 'Что', todo: 'Как исправить', P0: 'Блокер', P1: 'Важно', P2: 'Мелочь', more: 'ещё', none: 'Ничего не найдено.', legal: 'Проверка cookie и юридических страниц это список частых требований, а не юридическая консультация. Для важных решений спросите юриста в странах, где работает сайт.',
    areas: { layout: 'Вёрстка на устройствах и в браузерах', clicks: 'Кнопки и ссылки', forms: 'Формы и заявки', privacy: 'Cookie, юридическое, безопасность', seo: 'SEO', a11y: 'Доступность', text: 'Орфография и тексты', facts: 'Факты и согласованность', perf: 'Скорость', audits: 'Внешние аудиты', crawl: 'Страницы и ссылки', review: 'Проверено вручную' } },
};
// other languages: English labels, which Claude can override with findings.json → labels

// gather and group issues: one group per area + severity + title, with every place it showed up
const data = {}; for (const a of AREAS) if (exists(R.out(a + '.json'))) data[a] = readJSON(R.out(a + '.json'));
const groups = [];
for (const a of AREAS) for (const i of data[a]?.issues || []) {
  let g = groups.find(x => x.area === a && x.sev === i.sev && x.title === i.title);
  if (!g) groups.push(g = { area: a, sev: i.sev, title: i.title, fix: i.fix, items: [] });
  g.items.push({ where: i.where, detail: i.detail, shot: i.shot });
}
const count = {}; for (const g of groups) g.id = `${g.area}-${count[g.area] = (count[g.area] || 0) + 1}`;
if (process.argv.includes('--list')) {
  writeJSON(R.out('issues.json'), groups);
  for (const g of groups) console.log(`${g.id.padEnd(12)} ${g.sev} ${g.title}  ×${g.items.length}  · ${g.items[0].where} · ${String(g.items[0].detail).slice(0, 110)}`);
  console.log(`\n${groups.length} groups → ${R.out('issues.json')}. Look at each, then write findings.json (see RULES.md → findings.json).`);
  process.exit(0);
}
const W = { ...(TABLE[lang] || TABLE.en), ...(F.labels || {}) };
W.areas = { ...(TABLE[lang] || TABLE.en).areas, ...(F.labels?.areas || {}) };

// apply findings.json
for (const g of groups) { const e = F.edit?.[g.id]; if (e) Object.assign(g, e); if (F.dismiss?.[g.id]) g.dismissed = F.dismiss[g.id]; }
for (const [k, i] of (F.issues || []).entries()) groups.push({ id: `review-${k + 1}`, area: i.area || 'review', sev: i.sev || 'P2', title: i.title, fix: i.fix || '', items: [{ where: i.where || '', detail: i.detail || '', shot: i.shot || '' }] });
const live = groups.filter(g => !g.dismissed).sort((a, b) => a.sev.localeCompare(b.sev) || WEIGHT[b.area] - WEIGHT[a.area]);
const sevCount = s => live.filter(g => g.sev === s).length;
const areaScore = a => Math.max(0, 100 - live.filter(g => g.area === a).reduce((n, g) => n + ({ P0: 30, P1: 10, P2: 3 })[g.sev], 0));
const present = AREAS.filter(a => data[a]);
const overall = Math.round(present.reduce((n, a) => n + areaScore(a) * WEIGHT[a], 0) / Math.max(1, present.reduce((n, a) => n + WEIGHT[a], 0)));
const layout = data.layout;
if (layout) {
  layout.engines ??= [...new Set((layout.results || []).map(r => r.engine))];
  layout.viewports ??= [...new Set((layout.results || []).map(r => r.viewport))];
}
const partial = present.length < AREAS.length || layout?.quick || layout?.results?.length < layout?.expected;
const incomplete = lang === 'ru' ? 'Проверка неполная' : 'Partial check';
const verdict = F.verdict || (sevCount('P0') ? W.not : sevCount('P1') ? W.fix : partial ? incomplete : W.ready);
const tone = sevCount('P0') ? 'bad' : sevCount('P1') ? 'warn' : partial ? 'warn' : 'good';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const shotsOf = g => [...new Set(g.items.map(i => i.shot).filter(Boolean))].slice(0, 3);
const row = g => `<article class="iss ${g.sev}" id="${g.id}">
  <header><span class="sev">${W[g.sev]}</span><span class="area">${esc(W.areas[g.area] || g.area)}</span><code>${g.id}</code></header>
  <h3>${esc(g.title)}${g.items.length > 1 ? ` <small>×${g.items.length}</small>` : ''}</h3>
  <ul>${g.items.slice(0, 6).map(i => `<li><b>${esc(i.where)}</b>${i.detail ? ` · ${esc(i.detail)}` : ''}</li>`).join('')}${g.items.length > 6 ? `<li>+${g.items.length - 6} ${W.more}</li>` : ''}</ul>
  ${g.fix ? `<p class="fix"><b>${W.todo}:</b> ${esc(g.fix)}</p>` : ''}
  ${shotsOf(g).length ? `<div class="shots">${shotsOf(g).map(s => `<a href="${esc(s)}" target="_blank"><img loading="lazy" src="${esc(s)}"></a>`).join('')}</div>` : ''}
</article>`;
const sheets = exists(R.out('shots')) ? fs.readdirSync(R.out('shots')).filter(f => /^sheet-.*\.jpg$/.test(f)).sort() : [];
const passed = present.flatMap(a => (data[a].checks || []).filter(c => c.ok).map(c => ({ a, ...c })));
const notChecked = [
  ...(lang === 'ru' ? ['Реальные устройства iPhone и Android', 'Закрытые разделы, оплата и личные кабинеты'] : ['Physical iPhones and Android phones', 'Pages behind a login, payments and accounts']),
  ...(layout?.expected > layout?.results?.length ? [`${lang === 'ru' ? 'Получено экранов' : 'Layout results'}: ${layout.results.length}/${layout.expected}`] : []),
  ...(data.forms?.forms?.some(f => f.steps?.filled?.success === null) ? [lang === 'ru' ? 'Экран после перехваченного GET-запроса формы' : 'Confirmation page after an intercepted GET form'] : []),
  ...(data.forms?.forms?.some(f => f.realSkipped) ? [lang === 'ru' ? 'Некоторые реальные отправки пропущены. Подробности в forms.json' : 'Some live form checks skipped. See forms.json'] : []),
  ...(data.forms?.real ? [lang === 'ru' ? 'Доставку тестовых заявок должен подтвердить получатель' : 'Recipient confirmation of delivery is pending'] : []),
  ...(!data.forms?.real ? [lang === 'ru' ? 'Доходят ли заявки до почты или CRM: формы перехвачены, реальные заявки не отправлялись' : 'Whether leads reach the inbox or CRM: forms were intercepted, no real submission was sent'] : []),
  ...(data.audits?.psi?.some(p => p.error) ? [lang === 'ru' ? 'PageSpeed Insights вернул неполные данные' : 'PageSpeed Insights did not return all results'] : []),
  ...(data.layout?.engines?.length < 3 ? [`${lang === 'ru' ? 'Нет результатов для движков' : 'No results for engines'}: ${['chromium', 'webkit', 'firefox'].filter(e => !data.layout.engines.includes(e)).join(', ')}`] : []),
  ...present.length < AREAS.length ? [`${lang === 'ru' ? 'Не запускались проверки' : 'Checks not run'}: ${AREAS.filter(a => !data[a]).map(a => W.areas[a]).join(', ')}`] : [],
  ...(data.audits ? [!data.audits.ssl?.grades?.length && 'SSL Labs', !data.audits.observatory?.grade && 'Mozilla Observatory', data.audits.w3c?.some(p => p.error) && 'W3C Nu validator'].filter(Boolean) : []),
  ...(F.notChecked || []),
];
const how = [
  data.crawl && `${data.crawl.pages?.length || 0} ${lang === 'ru' ? 'страниц обойдено, все ссылки проверены' : 'pages crawled, every link checked'}`,
  data.layout && `${lang === 'ru' ? 'Вёрстка' : 'Layout'}: ${(data.layout.engines || []).join(', ')} · ${(data.layout.viewports || []).length} ${lang === 'ru' ? 'размеров экрана' : 'screen sizes'}`,
  data.clicks && `${lang === 'ru' ? 'Нажато кнопок и ссылок' : 'Buttons and links clicked'}: ${data.clicks.rows?.length || 0} (${lang === 'ru' ? 'десктоп и телефон' : 'desktop and phone'})`,
  data.forms && `${lang === 'ru' ? 'Форм проверено' : 'Forms tested'}: ${data.forms.forms?.length || 0}${data.forms.real ? '' : lang === 'ru' ? ', отправка перехвачена' : ', sending intercepted'}`,
  data.privacy && `${lang === 'ru' ? 'Cookie и трекеры: до согласия, после отказа, после согласия' : 'Cookies and trackers: before consent, after reject, after accept'} · ${data.privacy.law}`,
  data.perf && `${lang === 'ru' ? 'Скорость' : 'Speed'}: ${data.perf.setting}`,
  data.audits && [data.audits.psi?.some(p => !p.error) && 'PageSpeed Insights', data.audits.w3c?.some(p => !p.error) && 'W3C Nu validator', data.audits.observatory?.grade && 'Mozilla Observatory', data.audits.ssl?.grades?.length && 'SSL Labs'].filter(Boolean).join(', '),
  data.a11y && 'axe-core (WCAG 2.2 AA) + Tab',
  data.text && `${lang === 'ru' ? 'Орфография' : 'Spelling'}: cspell (en, ru) + ${lang === 'ru' ? 'чтение каждой страницы' : 'reading every page'}`,
  data.facts && (lang === 'ru' ? 'Факты: сверка стажа, цен, контактов, названий, цифр и профилей между страницами + чтение утверждений и проверка по источникам' : 'Facts: experience, prices, contacts, names, numbers and profiles compared across pages + claims read and checked against sources'),
].filter(Boolean);

const html = `<!doctype html><html lang="${lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(W.title)}: ${esc((R.cfg.name || new URL(R.cfg.url).hostname))}</title>
<style>
:root{--ink:#16181c;--mute:#6b7079;--line:#e6e7ea;--bg:#fafafa;--P0:#d4351c;--P1:#e08a00;--P2:#6b7079;--good:#1a7f4b}
*{box-sizing:border-box}body{margin:0;font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,sans-serif;color:var(--ink);background:var(--bg)}
main{max-width:1040px;margin:0 auto;padding:48px 24px 96px}h1{font-size:34px;line-height:1.15;margin:0 0 6px;letter-spacing:-.02em}h2{font-size:21px;margin:56px 0 16px;letter-spacing:-.01em}
.meta{color:var(--mute)}.verdict{margin:28px 0 0;padding:22px 24px;border-radius:14px;background:#fff;border:1px solid var(--line);display:flex;gap:24px;align-items:center;flex-wrap:wrap}
.verdict .big{font-size:44px;font-weight:700;letter-spacing:-.03em}.verdict .big small{font-size:16px;color:var(--mute);font-weight:500}.verdict.bad{border-left:6px solid var(--P0)}.verdict.warn{border-left:6px solid var(--P1)}.verdict.good{border-left:6px solid var(--good)}
.verdict p{margin:0;font-size:18px;font-weight:600;flex:1;min-width:240px}.counts span{display:inline-block;margin-right:14px;font-weight:600}.counts .P0{color:var(--P0)}.counts .P1{color:var(--P1)}.counts .P2{color:var(--P2)}
.scores{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;margin-top:16px}.scores div{background:#fff;border:1px solid var(--line);border-radius:10px;padding:12px 14px}
.scores b{font-size:22px}.scores i{display:block;height:4px;border-radius:2px;background:var(--line);margin-top:8px;overflow:hidden}.scores i::after{content:"";display:block;height:100%;width:var(--v);background:var(--c)}
.summary{background:#fff;border:1px solid var(--line);border-radius:12px;padding:18px 22px;white-space:pre-line}ol.plan{padding-left:22px}ol.plan li{margin:6px 0}
.iss{background:#fff;border:1px solid var(--line);border-left:5px solid var(--c);border-radius:10px;padding:14px 18px;margin:10px 0}.iss.P0{--c:var(--P0)}.iss.P1{--c:var(--P1)}.iss.P2{--c:var(--P2)}
.iss header{display:flex;gap:10px;align-items:center;font-size:12px;color:var(--mute)}.iss .sev{color:var(--c);font-weight:700;text-transform:uppercase;letter-spacing:.04em}.iss code{margin-left:auto;font-size:11px}
.iss h3{margin:4px 0 6px;font-size:16px}.iss h3 small{color:var(--mute);font-weight:500}.iss ul{margin:0;padding-left:18px;font-size:13.5px;color:#30343b;word-break:break-word}.iss .fix{margin:8px 0 0;font-size:14px}
.shots{display:flex;gap:8px;margin-top:10px;overflow-x:auto}.shots img{height:150px;border-radius:6px;border:1px solid var(--line);display:block}
.pass{columns:2 300px;padding:0;list-style:none}.pass li{break-inside:avoid;padding:3px 0}.pass li::before{content:"✓ ";color:var(--good);font-weight:700}.pass small{color:var(--mute)}
.sheets a{display:block;margin:0 0 14px}.sheets img{width:100%;border-radius:8px;border:1px solid var(--line)}.sheets span{font-size:12px;color:var(--mute)}
details summary{cursor:pointer;color:var(--mute)}.note{color:var(--mute);font-size:13px;margin-top:40px}ul.plain{padding-left:20px}
</style><main>
<h1>${esc(W.title)}: ${esc((R.cfg.name || new URL(R.cfg.url).hostname))}</h1>
<div class="meta">${R.cfg.name ? '' : esc(R.cfg.url) + ' · '}${new Date().toISOString().slice(0, 10)}${R.cfg.brief?.what ? ' · ' + esc(R.cfg.brief.what) : ''}</div>
<section class="verdict ${tone}"><div class="big">${present.length ? overall + '<small>/100</small>' : 'N/A'}</div><p>${esc(verdict)}</p>
<div class="counts"><span class="P0">${W.P0}: ${sevCount('P0')}</span><span class="P1">${W.P1}: ${sevCount('P1')}</span><span class="P2">${W.P2}: ${sevCount('P2')}</span></div></section>
${partial ? `<p>${incomplete} · ${present.length}/${AREAS.length} ${lang === 'ru' ? 'разделов. Оценка только по имеющимся данным.' : 'areas. Score covers available results only.'}</p>` : ''}
<div class="scores">${present.map(a => { const v = areaScore(a); return `<div>${esc(W.areas[a])}<br><b>${v}</b><i style="--v:${v}%;--c:${v >= 85 ? 'var(--good)' : v >= 60 ? 'var(--P1)' : 'var(--P0)'}"></i></div>`; }).join('')}</div>
${F.summary ? `<h2>${W.summary}</h2><div class="summary">${esc(F.summary)}</div>` : ''}
${F.plan?.length ? `<h2>${W.plan}</h2><ol class="plan">${F.plan.map(p => `<li>${esc(p)}</li>`).join('')}</ol>` : ''}
<h2>${W.register} (${live.length})</h2>${live.length ? live.map(row).join('') : `<p>${W.none}</p>`}
<h2>${W.passed}</h2><ul class="pass">${passed.map(c => `<li>${esc(c.name)}${c.detail ? ` <small>${esc(c.detail)}</small>` : ''}</li>`).join('')}${(F.passed || []).map(p => `<li>${esc(p)}</li>`).join('')}</ul>
${sheets.length ? `<h2>${W.screens}</h2><div class="sheets">${sheets.map(s => `<a href="shots/${s}" target="_blank"><span>${esc(s.replace(/^sheet-|\.jpg$/g, ''))}</span><img loading="lazy" src="shots/${s}"></a>`).join('')}</div>` : ''}
<h2>${W.notChecked}</h2><ul class="plain">${notChecked.map(n => `<li>${esc(n)}</li>`).join('')}</ul>
<h2>${W.how}</h2><ul class="plain">${how.map(n => `<li>${esc(n)}</li>`).join('')}</ul>
${groups.some(g => g.dismissed) ? `<details><summary>${lang === 'ru' ? 'Отброшено как ложные срабатывания' : 'Dropped as false positives'} (${groups.filter(g => g.dismissed).length})</summary><ul class="plain">${groups.filter(g => g.dismissed).map(g => `<li><code>${g.id}</code> ${esc(g.title)}: ${esc(g.dismissed)}</li>`).join('')}</ul></details>` : ''}
<p class="note">${esc(W.legal)}<br>site-qa · github.com/Egaliy/site-qa</p>
</main></html>`;
fs.writeFileSync(R.out('report.html'), html);
console.log(`${verdict} · ${overall}/100 · P0 ${sevCount('P0')} · P1 ${sevCount('P1')} · P2 ${sevCount('P2')}\n→ ${R.out('report.html')}`);

if (process.argv.includes('--standalone')) {
  const folder = fs.realpathSync(R.out('.')) + path.sep;
  const portable = html.replace(/(src|href)="(shots\/[^"]+\.(?:jpe?g|png|webp))"/gi, (_, attr, file) => {
    const target = fs.realpathSync(R.out(file.replaceAll('&amp;', '&')));
    if (!target.startsWith(folder + 'shots' + path.sep)) throw new Error('Expected a local screenshot');
    const format = path.extname(target).slice(1).toLowerCase().replace(/^jpg$/, 'jpeg');
    return `${attr}="data:image/${format};base64,${fs.readFileSync(target).toString('base64')}"`;
  });
  fs.writeFileSync(R.out('report-standalone.html'), portable);
  console.log(R.out('report-standalone.html'));
}
