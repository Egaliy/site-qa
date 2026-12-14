// Forms and leads. Every form on the checked pages (and form-like blocks without a <form>): labels, input
// types and autocomplete; an empty submit must be refused; a wrong email must be refused; a filled submit
// must send a request with the visitor's data and show a clear success state; a conversion event should
// fire; a privacy link or consent should sit next to the form. Requests are answered locally by the guard,
// so nothing reaches the site's inbox or CRM.
// node scripts/forms.mjs <run-dir> [--submit]
//   --submit  really send ONE filled submission per form with the test data from qa.json. Only when the
//             author said yes (qa.json → brief.submitForReal true); then ask them whether it arrived.
import { launch, newContext, newPage, open, runDir, Issues, pages, VIEWPORTS, short, acceptCookies, readJSON, exists } from './lib/browser.mjs';

const R = runDir(process.argv[2]);
const I = new Issues('forms');
const real = process.argv.includes('--submit');
if (real && R.cfg.brief?.submitForReal !== true) { console.log('--submit needs qa.json → brief.submitForReal: true (the author agreed to real test submissions)'); process.exit(1); }
const T = { name: 'QA Test', email: 'qa-test@example.com', phone: '+10000000000', message: 'TEST from site-qa, please ignore', ...R.cfg.brief?.testData };
const list = exists(R.out('crawl.json')) ? readJSON(R.out('crawl.json')).pages.filter(p => p.ok && (p.forms?.length || p.buttons?.some(b => /send|submit|subscribe|contact|request|get|book|apply|отправ|заявк|записат|подпис/i.test(b)))).map(p => p.url) : pages(R);
const pagesToCheck = [...new Set([R.cfg.url, ...list, ...(R.cfg.brief?.forms || []).map(f => f.page).filter(Boolean)])].slice(0, 15);

// find forms, including blocks with inputs and a submit button but no <form> element
const FIND = () => {
  const vis = e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== 'hidden'; };
  const roots = new Set([...document.querySelectorAll('form')]);
  for (const i of document.querySelectorAll('input:not([type=hidden]):not([type=search]), textarea')) {
    if (i.closest('form')) continue;
    let x = i.parentElement; for (let d = 0; x && d < 6; d++, x = x.parentElement) if (x.querySelector('button, [type=submit], [role=button]')) { roots.add(x); break; }
  }
  let k = 0; const out = [];
  for (const f of roots) {
    const fields = [...f.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]), textarea, select')].filter(vis);
    if (!fields.length) continue;
    f.dataset.qaForm = String(k++);
    const labelOf = e => (e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`)?.innerText) || e.closest('label')?.innerText || e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby') && document.getElementById(e.getAttribute('aria-labelledby'))?.innerText) || '';
    const near = (f.innerText + ' ' + (f.parentElement?.innerText || '')).slice(0, 3000);
    out.push({
      id: f.dataset.qaForm, tag: f.tagName.toLowerCase(), action: f.action || '', method: (f.method || '').toUpperCase(),
      text: (f.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 120),
      fields: fields.map(e => ({ name: e.name || e.id || '', type: e.type || e.tagName.toLowerCase(), label: labelOf(e).trim().slice(0, 60), placeholder: e.placeholder || '', required: e.required || e.getAttribute('aria-required') === 'true', autocomplete: e.autocomplete || '' })),
      submit: !!f.querySelector('button, [type=submit], [role=button]'),
      privacyNear: /privacy|personal data|gdpr|consent|политик|персональн|согласи|datenschutz|confidentialit/i.test(near) || !!f.querySelector('a[href*=privacy], a[href*=policy], a[href*=konfid], input[type=checkbox]'),
      captcha: !!f.querySelector('.g-recaptcha, .h-captcha, .cf-turnstile, iframe[src*=captcha], iframe[src*=turnstile]') || !!document.querySelector('script[src*="recaptcha"], script[src*="hcaptcha"], script[src*="turnstile"]'),
    });
  }
  return out;
};
const STATE = id => { const f = document.querySelector(`[data-qa-form="${id}"]`); const inv = f ? [...f.querySelectorAll(':invalid, [aria-invalid=true]')].length : 0; return { text: (document.body.innerText || '').slice(0, 200000), invalid: inv, gone: !f || f.getBoundingClientRect().height < 2, url: location.href }; };
const fill = async (page, id, bad) => page.evaluate(([id, T, bad]) => {
  const f = document.querySelector(`[data-qa-form="${id}"]`); if (!f) return 0; let n = 0;
  const set = (e, v) => { const p = Object.getPrototypeOf(e); const d = Object.getOwnPropertyDescriptor(p, 'value'); d?.set ? d.set.call(e, v) : (e.value = v); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); n++; };
  for (const e of f.querySelectorAll('input, textarea, select')) {
    const k = `${e.name} ${e.id} ${e.placeholder} ${e.autocomplete} ${e.getAttribute('aria-label') || ''}`.toLowerCase(), t = (e.type || '').toLowerCase();
    if (['hidden', 'submit', 'button', 'file', 'image', 'reset'].includes(t)) continue;
    if (t === 'checkbox') { if (e.required || /consent|agree|privacy|policy|terms|соглас|gdpr/.test(k + ' ' + (e.closest('label')?.innerText || '').toLowerCase())) { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); n++; } continue; }
    if (t === 'radio') { if (!f.querySelector(`input[name="${e.name}"]:checked`)) { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); } continue; }
    if (e.tagName === 'SELECT') { if (e.options.length > 1) { e.selectedIndex = 1; e.dispatchEvent(new Event('change', { bubbles: true })); } continue; }
    if (t === 'email' || /mail/.test(k)) set(e, bad ? 'not-an-email' : T.email);
    else if (t === 'tel' || /phone|tel|телефон/.test(k)) set(e, T.phone);
    else if (t === 'url' || /website|site|url/.test(k)) set(e, 'https://example.com');
    else if (t === 'number') set(e, '1');
    else if (t === 'date') set(e, '2030-01-15');
    else if (e.tagName === 'TEXTAREA' || /message|comment|details|сообщ|комментар/.test(k)) set(e, T.message);
    else if (/company|компан/.test(k)) set(e, 'QA Test Co');
    else set(e, T.name);
  }
  return n;
}, [id, T, bad]);
const submit = async (page, id) => {
  const btn = page.locator(`[data-qa-form="${id}"] [type=submit], [data-qa-form="${id}"] button, [data-qa-form="${id}"] [role=button]`).last();
  if (await btn.count()) await btn.click({ timeout: 4000 }).catch(() => page.evaluate(id => document.querySelector(`[data-qa-form="${id}"]`)?.requestSubmit?.(), id));
  else await page.evaluate(id => document.querySelector(`[data-qa-form="${id}"]`)?.requestSubmit?.(), id);
  await page.waitForTimeout(2500);
};
const SUCCESS = /thank|thanks|success|received|sent|we('ll| will) (be in touch|get back|contact)|submitted|спасибо|отправлен|получили|заявка принята|свяжемся|danke|merci|gracias/i;

const forms = [], seen = new Set(), attempted = new Set();
const hasTestData = body => [T.email, T.phone, T.message, T.name].some(value =>
  typeof value === 'string' && value.trim() && [value, encodeURIComponent(value), new URLSearchParams({v:value}).toString().slice(2)].some(v => body.includes(v)));
const prepare = async (page, url) => {
  page.context().testingForm = false;
  const opened = await open(page, url, { wait: 1200 });
  if (!opened.ok) throw new Error('Could not reload form ' + url);
  await acceptCookies(page);
  const list = await page.evaluate(FIND);
  page.context().testingForm = true;
  return list;
};
const b = await launch('chromium');
for (const vp of [VIEWPORTS.find(v => v.name === 'desktop'), VIEWPORTS.find(v => v.name === 'iphone-15')]) {
  for (const url of pagesToCheck) {
    const ctx = await newContext(b, vp, { formTest: true });
    const page = await newPage(ctx);
    if (!(await open(page, url)).ok) { await ctx.close(); continue; }
    await acceptCookies(page);
    const found = await page.evaluate(FIND);
    for (const f of found) {
      const key = JSON.stringify([url, f.id, vp.name]);
      if (seen.has(key)) continue; seen.add(key);
      const where = `${short(url)} · ${vp.name} · form "${f.text.slice(0, 40)}"`;
      const rec = { page: short(url), device: vp.name, ...f, steps: {} };
      // fields (once, on the desktop pass)
      if (vp.name === 'desktop') for (const x of f.fields) {
        if (!x.label && x.type !== 'checkbox' && x.type !== 'radio') I.add(x.placeholder ? 'P2' : 'P1', x.placeholder ? 'Field has only a placeholder, no label' : 'Field has no label', { where, detail: `${x.name || x.type}${x.placeholder ? ' "' + x.placeholder + '"' : ''}`, fix: 'A visible <label> (or aria-label): placeholders vanish while typing and screen readers may skip them' });
        if (/mail/i.test(x.name + x.label + x.placeholder) && x.type !== 'email') I.add('P2', 'Email field is not type="email"', { where, detail: x.name, fix: 'type="email" brings the right phone keyboard and built-in checks' });
        if (/phone|tel/i.test(x.name + x.label + x.placeholder) && x.type !== 'tel') I.add('P2', 'Phone field is not type="tel"', { where, detail: x.name, fix: 'type="tel" opens the number pad on phones' });
        if (/mail|name|phone|tel/i.test(x.name + x.label) && !x.autocomplete) I.add('P2', 'No autocomplete on a personal field', { where, detail: x.name, fix: 'autocomplete="email" / "name" / "tel" lets browsers fill it in one tap' });
      }
      if (vp.name === 'desktop' && !f.privacyNear && f.fields.some(x => /mail|phone|tel|name/i.test(x.name + x.label + x.type))) I.add('P1', 'No privacy notice or consent next to the form', { where, fix: 'Link the privacy policy under the button ("By sending you agree to…"), and a consent checkbox where the law asks for one' });
      await prepare(page, url);
      // 1. empty submit
      let n0 = ctx.log.stopped.length;
      await submit(page, f.id);
      let st = await page.evaluate(STATE, f.id);
      const sentEmpty = ctx.log.stopped.length > n0;
      rec.steps.empty = { sent: sentEmpty, invalid: st.invalid };
      if (sentEmpty && f.fields.some(x => x.required)) I.add('P1', 'Form sends with required fields empty', { where, fix: 'Validate before sending: required fields, and a message next to each empty one' });
      if (!sentEmpty && !st.invalid && !/required|обязательн|fill|заполн|enter|введите|invalid|error|ошибк/i.test(st.text.slice(-4000))) I.add('P2', 'Empty submit gives no visible message', { where, fix: 'Show what is missing, next to the field' });
      // 2. wrong email
      if (f.fields.some(x => x.type === 'email' || /mail/i.test(x.name + x.label + x.placeholder))) {
        await prepare(page, url);
        await fill(page, f.id, true); n0 = ctx.log.stopped.length; await submit(page, f.id);
        const sentBad = ctx.log.stopped.slice(n0).some(r => r.body.includes('not-an-email'));
        rec.steps.badEmail = { sent: sentBad };
        if (sentBad) I.add('P1', 'Form accepts a broken email address', { where, detail: '"not-an-email" was sent', fix: 'type="email" or a check before sending: a lead with a broken email is a lost lead' });
      }
      // 3. filled submit
      await prepare(page, url);
      const before = await page.evaluate(STATE, f.id);
      const filled = await fill(page, f.id, false);
      n0 = ctx.log.stopped.length; const h0 = ctx.log.trackers.filter(t => t.hit).length, r0 = ctx.log.requests.length;
      await submit(page, f.id);
      const after = await page.evaluate(STATE, f.id).catch(() => before);
      const req = ctx.log.stopped.slice(n0).filter(r => r.method !== 'GET' || hasTestData(r.body));
      const simulatedNavigation = req.some(r => r.method === 'GET');
      const navigated = after.url !== before.url;
      const success = navigated || after.gone || (SUCCESS.test(after.text) && !SUCCESS.test(before.text));
      const carries = req.some(r => hasTestData(r.body));
      const conv = ctx.log.trackers.filter(t => t.hit).slice(h0);
      rec.steps.filled = { filled, requests: req.map(r => ({ url: r.url, method: r.method, body: r.body.slice(0, 600) })), carriesData: carries, success: simulatedNavigation ? null : success, navigated, conversion: conv.map(c => c.name) };
      if (!req.length && !navigated) I.add('P0', 'Filled form sends nothing', { where, detail: `${filled} fields filled, no request left the page`, fix: 'Leads are lost: check the submit handler and the endpoint' });
      else if (req.length && !carries) I.add('P1', 'Form request does not carry the visitor\'s data', { where, detail: req.map(r => `${r.method} ${r.url}`).join(', '), fix: 'Check that field names reach the endpoint (look at the body in forms.json)' });
      if (!simulatedNavigation && (req.length || navigated) && !success) I.add('P1', 'No clear success message after sending', { where, fix: 'Say it worked and what happens next ("Thanks, we reply within a day")' });
      if (!simulatedNavigation && (req.length || navigated) && !conv.length && ctx.log.trackers.length) I.add('P2', 'No analytics event on a sent form', { where, detail: `trackers on the page: ${[...new Set(ctx.log.trackers.map(t => t.name))].join(', ')}`, fix: 'Send a conversion event (generate_lead, Lead, reachGoal) so ads and reports see the lead' });
      rec.destination = [...new Set(req.map(r => { try { return new URL(r.url).hostname; } catch { return ''; } }))].join(', ');
      // Both viewports simulate the form. Authorize only one matching POST per form per run.
      const identity = JSON.stringify([f.action || url, f.fields.map(x => x.name).sort()]);
      const candidates = req.filter(r => r.method === 'POST' && hasTestData(r.body));
      if (real && !attempted.has(identity) && candidates.length === 1) {
        const target = candidates[0].url;
        const rctx = await newContext(b, vp, { formTest: true });
        try {
          const rp = await newPage(rctx);
          const again = (await prepare(rp, url)).find(x => x.id === f.id);
          if (!again || JSON.stringify(again) !== JSON.stringify(f)) throw new Error('Form changed before submission');
          await fill(rp, f.id, false);
          let sent;
          rctx.allowOnce = request => {
            if (sent || request.method() !== 'POST' || request.url() !== target || !hasTestData(request.postData() || '')) return false;
            sent = request;
            attempted.add(identity);
            return true;
          };
          const resp = rp.waitForResponse(r => r.request() === sent, { timeout: 15000 }).catch(() => null);
          await submit(rp, f.id);
          const r = sent ? await resp : null;
          if (sent) rec.realSent = { status: r?.status() || null, url: target, at: new Date().toISOString() };
          if (!r || r.status() >= 400) I.add('P1', 'Real test submission unconfirmed', { where, detail: String(r?.status() || 'no matching response'), fix: 'Check delivery before attempting another test' });
        } finally { await rctx.close(); }
      } else if (real && !attempted.has(identity)) {
        rec.realSkipped = 'No unique POST with marked test data';
      }
      forms.push(rec);
      process.stdout.write(`  ${vp.name} ${short(url)}: form "${f.text.slice(0, 30)}" → ${req.length ? 'request' : navigated ? 'navigates' : 'nothing'}${success ? ', success shown' : ''}${rec.realSent ? ', real POST attempted' : ''}\n`);
    }
    await ctx.close();
  }
}
await b.close();
if (!forms.length) { I.pass('forms found', '0: no forms on the checked pages'); if ((R.cfg.brief?.forms || []).length) I.add('P0', 'Expected forms were not found', { detail: JSON.stringify(R.cfg.brief.forms), fix: 'Point qa.json → brief.forms[].page to the page with the form' }); }
else {
  I.pass('forms found', String(forms.length));
  forms.every(f => f.steps.filled?.requests?.length || f.steps.filled?.navigated) ? I.pass('every form sends') : I.fail('every form sends');
  const observable = forms.filter(f => f.steps.filled.success !== null);
  if (observable.length) {
    if (observable.every(f => f.steps.filled.success)) I.pass('success message on simulated submissions', String(observable.length));
    else I.fail('success message on simulated submissions');
  }
}
if (attempted.size) console.log('\nReal POST attempts:', attempted.size, '\nAsk the author whether each arrived (inbox, CRM, Telegram, spreadsheet) and record the answer in qa.json → brief.leadsArrived.');
I.save(R, { forms, real: attempted.size > 0, realAttempts: attempted.size });
