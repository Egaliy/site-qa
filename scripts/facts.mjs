// Facts: the same fact told differently on different pages, the kind of thing an owner forgets to update
// everywhere. Compares years of experience, the founding year, prices with the same label, phones and
// emails, company names and registration numbers, opening hours, counts ("120 clients"), awards and
// ratings, profile links per network, and structured data against the visible text. Titles and meta
// descriptions count as sources too. Also writes facts/claims.md: every sentence with a number, a
// superlative, a guarantee, an award, a client or a deadline, grouped and de-duplicated, for Claude to
// check the logic and the facts by reading. Needs text.mjs (text/*.txt) and crawl.json.
// node scripts/facts.mjs <run-dir>
import fs from 'fs';
import path from 'path';
import { runDir, Issues, readJSON, exists, short } from './lib/browser.mjs';

const R = runDir(process.argv[2]);
if (!exists(R.out('text'))) { console.log('run text.mjs first'); process.exit(1); }
const I = new Issues('facts');
fs.mkdirSync(R.out('facts'), { recursive: true });

// ── sources: the page text, and title + description as their own source
const sources = [];
for (const f of fs.readdirSync(R.out('text')).filter(f => f.endsWith('.txt'))) {
  const raw = fs.readFileSync(R.out('text/' + f), 'utf8');
  const url = raw.split('\n')[0].trim();
  if (!/^https?:/.test(url)) continue;
  const sec = name => (raw.split(new RegExp(`^# ${name}\\n`, 'm'))[1] || '').split(/^# /m)[0];
  const where = short(url);
  sources.push({ where, kind: 'page', text: sec('page') });
  sources.push({ where: `${where} (title, description)`, kind: 'meta', text: sec('title / description') });
}
const pageCount = sources.filter(s => s.kind === 'page').length;
const looksLikeCode = l => (l.match(/[{};=<>()[\]]|=>|\bconst\b|\bfunction\b/g) || []).length >= 4;
const sentences = s => s.text.split(/\n+/).filter(l => !looksLikeCode(l)).flatMap(l => l.split(/(?<=[.!?])\s+(?=[A-ZА-ЯЁ0-9«"])/)).map(x => x.trim()).filter(x => x.length > 2);
const clip = (t, n = 140) => t.length > n ? t.slice(0, n - 1) + '…' : t;

// ── numbers written as words
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100,
  'один': 1, 'одна': 1, 'два': 2, 'две': 2, 'двух': 2, 'три': 3, 'трёх': 3, 'трех': 3, 'четыре': 4, 'четырёх': 4, 'пять': 5, 'пяти': 5, 'шесть': 6, 'шести': 6, 'семь': 7, 'семи': 7, 'восемь': 8, 'восьми': 8, 'девять': 9, 'девяти': 9, 'десять': 10, 'десяти': 10, 'пятнадцать': 15, 'двадцать': 20, 'двадцати': 20, 'тридцать': 30, 'сто': 100 };
const NUM = `(\\d[\\d\\s,.]*\\d|\\d|${Object.keys(WORDS).join('|')})`;
const num = s => { s = String(s).toLowerCase().trim(); if (WORDS[s] != null) return WORDS[s]; const n = +s.replace(/[\s,]/g, '').replace(/\.(?=\d{3}\b)/g, ''); return Number.isFinite(n) ? n : null; };

// facts[kind][key] = Map(value → [{ where, text }])
const facts = {};
const note = (kind, key, value, where, text) => {
  if (value == null || value === '') return;
  const m = ((facts[kind] ||= {})[key] ||= new Map());
  if (!m.has(value)) m.set(value, []);
  if (!m.get(value).some(x => x.where === where)) m.get(value).push({ where, text: clip(text) });
};

const EXP = [new RegExp(`${NUM}\\s*\\+?\\s*(?:years?|yrs?)\\s+(?:of\\s+(?:\\w+\\s+)?experience|in\\s+(?:the\\s+)?(?:business|industry|web|design|development|marketing|\\w+\\s+design)|on the market|of work)`, 'giu'),
  new RegExp(`(?:experience|опыт\\p{L}*)\\D{0,25}?${NUM}\\s*\\+?\\s*(?:years?|лет|года?)`, 'giu'),
  new RegExp(`${NUM}\\s*\\+?\\s*(?:лет|года?)\\s+(?:опыта|в\\s+\\p{L}+|на рынке|работы|работаю|работаем|занимаюсь|занимаемся)`, 'giu')];
const FOUNDED = /(?:since|founded(?: in)?|established(?: in)?|est\.|in business since|основан\p{L}*(?: в)?|работаем с|работаю с|на рынке с|с)\s+((?:19|20)\d\d)(?!\s*[-–—]\s*(?:19|20)\d\d)/giu;
const PRICE = /(?:[$€£₽]\s?\d[\d\s,.]*\d|[$€£₽]\s?\d|\d[\d\s,.]*\d?\s?(?:₽|руб\.?|рублей|€|eur\b|usd\b|\$|£|rsd\b|дин\.?))/giu;
const PRICE1 = new RegExp(PRICE.source, 'iu');
const COUNT = new RegExp(`(?:over|more than|about|около|более|больше|свыше)?\\s*${NUM}\\s*(\\+)?\\s*(clients?|customers?|projects?|websites?|brands?|companies|countries|cities|employees|people|specialists|experts|engineers|designers|awards?|reviews?|students?|users?|installs?|downloads?|stars|клиент\\p{L}*|заказчик\\p{L}*|проект\\p{L}*|сайт\\p{L}*|бренд\\p{L}*|компани\\p{L}*|стран\\p{L}*|город\\p{L}*|сотрудник\\p{L}*|специалист\\p{L}*|эксперт\\p{L}*|наград\\p{L}*|отзыв\\p{L}*|ученик\\p{L}*|студент\\p{L}*|пользовател\\p{L}*)`, 'giu');
const SELF = /\b(we|our|us|i|i've|i'm|my|mine)\b|(^|[^\p{L}])(мы|нас|наш\p{L}*|я|мой|мои\p{L}*|мне)(?=[^\p{L}]|$)|\+|over|more than|более|больше|свыше/iu;
const AWARD = new RegExp(`${NUM}\\s*[×x]?\\s*(Awwwards|CSS Design Awards|CSSDA|FWA|Webby|Red Dot|Honou?rable Mentions?|Sites? of the Day|SOTD|Developer Awards?)`, 'giu');
const RATING = /(\d[.,]\d)\s*(?:\/\s*5|out of 5|stars?|★|звезд\p{L}*|из 5)/giu;
const HOURS = /(\d{1,2}[:.]\d{2})\s*[–—-]\s*(\d{1,2}[:.]\d{2})/g;
const ALWAYS = /\b24\/7\b|\b24 hours a day\b|круглосуточно/i;
const ENTITY = /(?:\b(?:ООО|ОАО|ЗАО|ПАО|АО|ИП)\s+[«"“]?[\p{L}\d][\p{L}\d .&'-]{1,40}?[»"”]?(?=[,.;)\n]|\s{2}|$)|[\p{Lu}][\p{L}\d&'-]+(?:\s+[\p{Lu}][\p{L}\d&'-]+){0,3},?\s+(?:LLC|Ltd\.?|Limited|Inc\.?|GmbH|UG|S\.L\.|SL|B\.V\.|BV|d\.o\.o\.|doo|SIA|OÜ|s\.r\.o\.|Sp\. z o\.o\.)(?=[\s,.;)]|$))/gu;
const REG = /\b(ИНН|ОГРНИП|ОГРН|КПП|VAT(?: ID| number| no\.?)?|USt-IdNr\.?|PIB|MB|Company (?:no\.?|number)|Reg(?:istration)?\.? (?:no\.?|number))\s*:?\s*([A-Z]{0,3}[\s-]?\d[\d\s-]{5,}\d)/gi;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/gi;
const PHONE = /(?:\+|\b00)?\d[\d\s().-]{8,}\d/g;
const phoneNorm = p => { let d = p.replace(/[^\d+]/g, '').replace(/^00/, '+'); const n = d.replace('+', ''); return n.length >= 10 && n.length <= 13 && !/^(19|20)\d\d(19|20)?\d\d/.test(n) ? d : null; };

for (const s of sources) for (const t of sentences(s)) {
  for (const re of EXP) for (const m of t.matchAll(re)) note('experience', 'years of experience', num(m[1]), s.where, t);
  for (const m of t.matchAll(FOUNDED)) { const w0 = m[0].split(/\s/)[0].toLowerCase(); if (/^(since|с)$/.test(w0) && !SELF.test(t)) continue; if (w0 === 'с' && !/(года|г\.)/.test(t.slice(m.index, m.index + m[0].length + 6))) continue; note('founded', 'founding year', +m[1], s.where, t); }
  for (const m of t.matchAll(COUNT)) {
    if (!SELF.test(t)) continue;
    const at = m.index + m[0].search(/\d|\p{L}/u); if (/[$€£₽]\s?$/.test(t.slice(Math.max(0, at - 2), at))) continue;
    const noun = m[3].toLowerCase(), cyr = /[а-яё]/.test(noun);
    const key = cyr ? noun.slice(0, 5) : noun.replace(/ies$/, 'y').replace(/(?<=s)es$|s$/, '').slice(0, 9);
    const v = num(m[1]); if (v == null || v > 1e6 || (v >= 1900 && v <= 2100)) continue;
    note('count', key + (m[2] || /over|more than|более|больше|свыше/i.test(m[0]) ? '+' : ''), v, s.where, t);
  }
  for (const m of t.matchAll(AWARD)) note('award', m[2].toLowerCase().replace(/s$/, ''), num(m[1]), s.where, t);
  for (const m of t.matchAll(RATING)) note('rating', 'rating', m[1].replace(',', '.'), s.where, t);
  for (const m of t.matchAll(ENTITY)) note('entity', 'company name', m[0].replace(/\s+/g, ' ').replace(/[,.]$/, '').trim(), s.where, t);
  for (const m of t.matchAll(REG)) note('reg', m[1].replace(/\s.*/, '').toUpperCase(), m[2].replace(/[\s-]/g, ''), s.where, t);
  for (const m of t.matchAll(HOURS)) note('hours', 'opening hours', `${m[1].replace('.', ':')}–${m[2].replace('.', ':')}`, s.where, t);
  if (ALWAYS.test(t)) note('hours', 'opening hours', '24/7', s.where, t);
  for (const m of t.matchAll(EMAIL)) if (!/\.(png|jpe?g|webp|svg|gif)$/i.test(m[0])) note('email', 'email', m[0].toLowerCase(), s.where, t);
  for (const m of t.matchAll(PHONE)) { const p = phoneNorm(m[0]); if (p) note('phone', 'phone', p, s.where, t); }
}
// prices: the label is the words before the price on the same line, or the line above (pricing cards)
for (const s of sources) {
  const lines = s.text.split('\n').map(l => l.trim());
  lines.forEach((l, i) => {
    if (looksLikeCode(l)) return;
    for (const m of l.matchAll(PRICE)) {
      const before = l.slice(0, m.index).split(/[.!?]\s+/).pop().replace(/[\d$€£₽:·•|—–-]+/g, ' ').trim().split(/\s+/).slice(-4).join(' ');
      let label = before.length >= 3 ? before : '';
      if (!label) for (let j = i - 1; j >= Math.max(0, i - 3); j--) if (lines[j] && lines[j].length <= 40 && !PRICE1.test(lines[j])) { label = lines[j]; break; }
      label = label.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').trim();
      if (label.length >= 3) note('price', label, m[0].replace(/\s+/g, '').toLowerCase(), s.where, l);
    }
  });
}
// structured data and profile links from the crawl
const crawl = exists(R.out('crawl.json')) ? readJSON(R.out('crawl.json')) : { pages: [] };
const ld = [];
for (const p of crawl.pages || []) for (const j of p.jsonld || []) {
  try {
    const walk = o => { if (!o || typeof o !== 'object') return; if (Array.isArray(o)) return o.forEach(walk); ld.push({ o, where: short(p.url) }); Object.values(o).forEach(walk); };
    walk(JSON.parse(j));
  } catch { }
}
const PROFILE = { 't.me': 'Telegram', 'telegram.me': 'Telegram', 'instagram.com': 'Instagram', 'linkedin.com': 'LinkedIn', 'github.com': 'GitHub', 'x.com': 'X', 'twitter.com': 'X', 'behance.net': 'Behance', 'dribbble.com': 'Dribbble', 'facebook.com': 'Facebook', 'youtube.com': 'YouTube', 'vk.com': 'VK', 'tiktok.com': 'TikTok', 'wa.me': 'WhatsApp' };
for (const p of crawl.pages || []) for (const l of p.links || []) {
  let u; try { u = new URL(l.href || l.raw); } catch { continue; }
  const host = u.hostname.replace(/^www\./, ''), net = PROFILE[host]; if (!net) continue;
  const seg = u.pathname.split('/').filter(Boolean);
  const handle = (host === 'linkedin.com' ? seg.slice(0, 2).join('/') : host === 'youtube.com' ? (seg[0]?.startsWith('@') ? seg[0] : seg.slice(0, 2).join('/')) : seg[0] || '').toLowerCase();
  if (!handle || /^(share|sharer|intent|joinchat|\+|s|p|reel|watch|status|hashtag|company\/?$)/.test(handle)) continue;
  if (net === 'WhatsApp') note('phone', 'phone', '+' + handle.replace(/\D/g, ''), `${short(p.url)} (WhatsApp link)`, l.href);
  // only the site's own profiles: icon links, links named after the network, or listed in sameAs
  else if (!l.text?.trim() || new RegExp(net + '|follow|my |мой|мы в|write|напиш', 'i').test(l.text)) note('profile', net, handle, short(p.url), `${l.text || ''} ${l.href}`.trim());
}
for (const { o, where } of ld) {
  const w = `${where} (structured data)`;
  if (o.telephone) for (const t of [].concat(o.telephone)) { const p = phoneNorm(String(t)); if (p) note('phone', 'phone', p, w, `telephone: ${t}`); }
  if (o.email) for (const e of [].concat(o.email)) note('email', 'email', String(e).replace(/^mailto:/, '').toLowerCase(), w, `email: ${e}`);
  for (const u of [].concat(o.sameAs || [])) { try { const x = new URL(u), net = PROFILE[x.hostname.replace(/^www\./, '')]; const seg = x.pathname.split('/').filter(Boolean); if (net && net !== 'WhatsApp' && seg[0]) note('profile', net, (x.hostname.includes('linkedin') ? seg.slice(0, 2).join('/') : seg[0]).toLowerCase(), w, `sameAs: ${u}`); } catch { } }
  if (o.foundingDate) note('founded', 'founding year', +String(o.foundingDate).slice(0, 4), w, `foundingDate: ${o.foundingDate}`);
  if (o.legalName) note('entity', 'company name', String(o.legalName), w, `legalName: ${o.legalName}`);
  if (o.aggregateRating?.ratingValue) note('rating', 'rating', String(o.aggregateRating.ratingValue), w, `ratingValue: ${o.aggregateRating.ratingValue}`);
  if (o.priceRange) note('price', 'price range', String(o.priceRange).replace(/\s+/g, '').toLowerCase(), w, `priceRange: ${o.priceRange}`);
}

// ── conflicts
const show = m => [...m.entries()].map(([v, at]) => `${v} (${at.slice(0, 3).map(a => a.where).join(', ')}${at.length > 3 ? ` +${at.length - 3}` : ''}): "${at[0].text}"`).join(' · vs · ');
const RULE = {
  experience: ['P1', 'Years of experience differ between pages', 'Use one number everywhere, and update it once a year (or write "since 2017")'],
  founded: ['P1', 'Founding year differs between pages', 'One founding year everywhere, structured data included'],
  price: ['P1', 'Different price for the same thing', 'Check which price is current and change it on every page, the checkout and the structured data'],
  phone: ['P1', 'Different phone numbers on different pages', 'One number everywhere, unless they are meant for different things; then label them'],
  entity: ['P1', 'Company name written differently', 'Use the exact legal name from the registration in the footer, the policies and the offer'],
  reg: ['P1', 'Registration or tax number differs', 'Copy it once from the registration documents and use it everywhere'],
  hours: ['P2', 'Opening hours differ between pages', 'One schedule everywhere, or say which one is for what'],
  count: ['P2', 'The same count told differently', 'Check which number is current; old figures stay on pages nobody updated'],
  award: ['P2', 'Award count told differently', 'Count the awards once and use the same number everywhere'],
  rating: ['P2', 'Rating differs between pages', 'Show one current rating with its source'],
  profile: ['P1', 'Different profiles linked for the same network', 'Link one official profile per network'],
};
for (const [kind, keys] of Object.entries(facts)) for (const [key, m] of Object.entries(keys)) {
  if (m.size < 2 || !RULE[kind]) continue;
  const [sev, title, fix] = RULE[kind];
  I.add(sev, title, { where: kind === 'price' || kind === 'count' || kind === 'award' ? `"${key}"` : '', detail: show(m), fix });
}
// emails: two addresses that look like one with a typo
const mails = [...(facts.email?.email?.keys() || [])];
const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
for (let i = 0; i < mails.length; i++) for (let j = i + 1; j < mails.length; j++) {
  const [a, b] = [mails[i], mails[j]], [la, da] = a.split('@'), [lb, db] = b.split('@');
  if (lev(a, b) <= 2 || (la === lb && da !== db)) I.add('P1', 'Two email addresses that look like one with a typo', { detail: show(new Map([[a, facts.email.email.get(a)], [b, facts.email.email.get(b)]])), fix: 'Keep the right one everywhere; a typo here loses every lead sent to it' });
}
if (mails.length > 2) I.add('P2', 'Several contact emails across the site', { detail: show(facts.email.email), fix: 'Check each is meant to be there and someone reads it' });
// founding year against years of experience
const yearNow = new Date().getFullYear();
const fy = [...(facts.founded?.['founding year']?.keys() || [])], ex = [...(facts.experience?.['years of experience']?.keys() || [])];
if (fy.length === 1 && ex.length === 1 && Math.abs(yearNow - fy[0] - ex[0]) > 1)
  I.add('P2', 'Founding year and years of experience do not add up', { detail: `since ${fy[0]} is ${yearNow - fy[0]} years in ${yearNow}, the site says ${ex[0]}`, fix: 'Check both; if one is the person and the other the company, say so' });
// what the visible text does not back up
const pagePhones = new Set([...(facts.phone?.phone?.entries() || [])].filter(([, at]) => at.some(a => !/\(/.test(a.where))).map(([v]) => v));
for (const [v, at] of facts.phone?.phone || []) if (!pagePhones.has(v) && pagePhones.size) I.add('P1', 'A phone in a link or structured data is not the one on the page', { where: at[0].where, detail: `${v} vs ${[...pagePhones].join(', ')}`, fix: 'Update the link or the structured data to the current number' });

// ── claims worksheet for Claude: logic and fact-check by reading
const TOPICS = [
  ['Superlatives, guarantees and absolutes', /\b(best|leading|#\s?1|number one|first|only|unique|fastest|cheapest|guarantee[ds]?|100\s?%|always|never|every|award-winning|world-class|trusted by|top)\b|лучш|лидер|№\s?1|перв(ый|ая|ые)|единствен|уникальн|гарант|100\s?%|всегда|никогда|самы[йхе]|топ-?\d/iu],
  ['Awards, press, clients and partners', /award|awwwards|honou?rable|site of the day|featured|winner|nominee|clients?|partners?|worked with|trusted|press|премия|наград|номинант|клиент|партн[её]р|работали с|работал с/iu],
  ['Deadlines, response times and promises', /within|in \d+ (days?|hours?|minutes?|weeks?)|same day|next day|за \d+ (дн|час|мин|недел)|в течение|в день обращения|ответ(им|ю)|reply|respond|deliver|launch in/iu],
  ['Numbers and dates', /\d/],
];
const seen = new Map();
for (const s of sources) for (const t of sentences(s)) {
  const topic = TOPICS.find(([, re]) => re.test(t)); if (!topic || t.length < 12) continue;
  const k = topic[0] + '|' + t;
  if (!seen.has(k)) seen.set(k, { topic: topic[0], text: t, where: [] });
  seen.get(k).where.push(s.where);
}
let md = `# Claims to check\n\n${R.cfg.url} · ${pageCount} pages · ${new Date().toISOString().slice(0, 10)}\n\nRead each line. Is it true, current, provable, and the same everywhere? Does it follow from the rest of the page? See RULES.md → Copy.\n`;
let total = 0;
for (const [topic] of TOPICS) {
  const rows = [...seen.values()].filter(r => r.topic === topic);
  if (!rows.length) continue;
  md += `\n## ${topic} (${rows.length})\n\n`;
  for (const r of rows.slice(0, 250)) { md += `- ${clip(r.text, 300)}  \n  _${r.where.slice(0, 4).join(', ')}${r.where.length > 4 ? ` +${r.where.length - 4}` : ''}_\n`; total++; }
}
md += `\n## Facts the script compared\n\n`;
for (const [kind, keys] of Object.entries(facts)) for (const [key, m] of Object.entries(keys)) md += `- **${kind} · ${key}**: ${[...m.keys()].join(' | ')}\n`;
fs.writeFileSync(R.out('facts/claims.md'), md);

const compared = Object.values(facts).reduce((n, k) => n + Object.keys(k).length, 0);
I.pass('pages compared', `${pageCount} pages, titles and descriptions included`);
I.pass('facts compared', `${compared} facts across pages: ${Object.keys(facts).join(', ') || 'none found'}`);
I.pass('claims for reading', `${total} sentences in facts/claims.md`);
I.save(R, { facts: Object.fromEntries(Object.entries(facts).map(([k, keys]) => [k, Object.fromEntries(Object.entries(keys).map(([key, m]) => [key, Object.fromEntries([...m.entries()].map(([v, at]) => [v, at]))]))])), claims: 'facts/claims.md' });
console.log('Claude: read facts/claims.md and every text/*.txt for logic and facts; check public claims against their source; add findings to findings.json (area "facts")');
