# site-qa

**Website QA for design engineers.** Check a site in real browser engines before launch. Playwright captures evidence, then a reviewer decides which findings matter. The report puts launch blockers first and lists gaps in coverage.

Built by [Egor Galiy](https://egor.digital), a design engineer working on interactive websites and AI tools. Works with Claude Code, or run the Node scripts directly.

```
check my site https://example.com
```

![Report example](examples/report.png)

## Try it on a local example

After installing, run `npm test` and open `work/test-run/report.html`. The sample shop has a broken Prices link, overlapping headlines, a dead button and a form that accepts an invalid email. The tests use a temporary server on 127.0.0.1. They exercise selected checks, including a single opt-in POST to that server.

## What it checks

| Area | How |
|---|---|
| **Layout** | By default, up to six pages at ten Chromium viewport sizes (320–2560 px), four WebKit sizes and three Firefox sizes. Quick mode uses four Chromium sizes. Finds sideways scroll and the element causing it, overlapping or cut-off text, tiny text and tap targets, broken and blurry images. Contact sheets put every device side by side for Claude to look at. |
| **Buttons and links** | Samples visible controls on desktop and phone (up to eight pages and 60 initial controls per page by default), and records what happened: went to a page (and whether it exists), opened a tab, a menu or a dialog (then clicks inside it and checks Escape), scrolled, sent a request, threw an error, or did nothing. Finds invisible layers covering buttons. |
| **Forms and leads** | Empty submit, a broken email, then a filled submit with test data. Checks that a request leaves with the visitor's data, that a success message shows and that analytics count the conversion. Simulates submissions by default. See the limits below before enabling live tests. |
| **Cookies and legal** | Three fresh visits: before any click, after "Reject", after "Accept". Which trackers load and which send data at each step. Whether Reject is as easy as Accept. Finds and reads the privacy policy, cookie policy, terms and Impressum, and checks that they name the services actually running. Rules depend on the countries the site serves (EU, UK, US, Russia). A checklist, not legal advice. |
| **Security basics** | HTTPS and the redirect to it, HSTS and other headers, mixed content, the TLS grade and certificate expiry from SSL Labs, the Mozilla Observatory grade. |
| **SEO** | Titles and descriptions (missing, long, duplicated), H1, canonical, lang, Open Graph and Twitter cards, structured data, alt texts, robots.txt, sitemap.xml, a real 404, redirects, www, favicon, llms.txt. |
| **Spelling** | Every page's text saved and read in full. Spelling with local English and Russian dictionaries, then grammar and tone by reading. Lorem ipsum, TODO, "undefined", template tags, doubled words, a brand written several ways. |
| **Facts and logic** | The same fact compared across every page, title, description and structured data: years of experience, founding year, prices with the same label, phones and emails, company name and registration numbers, opening hours, counts ("120 clients"), awards, ratings, social profiles. Then a worksheet of every claim (superlatives, guarantees, awards, clients, deadlines, numbers) that Claude reads for logic and checks against public sources. Catches the page nobody updated. |
| **Speed** | Up to five pages by default on a phone over slow 4G with a 4× slower CPU, and on a desktop: LCP, CLS, blocking time, page weight by type, heavy and old-format images, missing compression and caching, the page with web fonts blocked. PageSpeed Insights for lab scores and real-visitor data. |
| **Accessibility** | axe-core against WCAG 2.2 AA on desktop and phone, plus a keyboard pass checking that every Tab stop has a visible focus ring. |
| **Markup** | The W3C Nu validator. |

Claude then looks at every contact sheet, reads every page, walks the owner's main scenarios by hand ("find the price and book a call"), drops false positives, adds what the scripts cannot see and writes the summary and the fix plan in the owner's language.

## Install

```bash
git clone https://github.com/Egaliy/site-qa ~/.claude/skills/site-qa
cd ~/.claude/skills/site-qa && npm run setup
```

Needs Node 20 or newer. Setup installs Playwright with WebKit and Firefox. Google Chrome is used for Chromium when it is installed.

Then in Claude Code: `check my site https://…`. Codex, Cursor and other agents: see [AGENTS.md](AGENTS.md).

## Run the scripts yourself

```bash
node scripts/new.mjs https://example.com            # qa/example.com/qa.json: fill the brief
node scripts/run-all.mjs qa/example.com             # every check, 15–40 minutes
node scripts/report.mjs qa/example.com --list       # problem ids for findings.json
node scripts/report.mjs qa/example.com              # qa/example.com/report.html
```

Each check also runs alone: `crawl`, `layout`, `clicks`, `forms`, `privacy`, `seo`, `a11y`, `text`, `facts`, `perf`, `audits`. They write JSON next to `qa.json`, screenshots to `shots/`, page text to `text/`, claims to `facts/claims.md`.

The crawl defaults to 30 pages. Individual checks sample that list. Use a fresh directory for a new review. Use `--quick --skip audits` for a smaller run without third-party audit services. The browser still visits the site and its dependencies. A partial score only represents available results.

## Privacy and safety

- Use an authorized test environment, synthetic data and a test inbox. Network interception is a precaution. Custom transports, redirects, background requests and buttons with side effects need manual review.
- For form checks the browser blocks service workers and WebSockets. During input and submission it intercepts GET navigations and query requests as well as ordinary POSTs. A simulated success cannot prove delivery.
- Live testing requires permission for this site, the boolean `brief.submitForReal: true` and `node scripts/forms.mjs qa/example.com --submit`. It only attempts a single matching POST for each distinct action and set of field names per invocation. Ambiguous submissions are skipped. Rerunning with that flag can send another lead. Confirm delivery with the recipient.
- The audits step submits page URLs or hostnames to Google PageSpeed Insights, the W3C validator, Mozilla Observatory and SSL Labs. Avoid private URLs and query tokens. Keep reports, screenshots and captured data private.
- Known tracker hits are intercepted. Check your analytics filters for custom events.
- No load testing, no getting around bot protection or logins.
- Set `PSI_KEY` to your own free Google API key if PageSpeed's shared quota runs out.

## What it cannot do

It drives browser engines, not phones: real iPhones and Android devices can still differ. It cannot see whether a lead reached your inbox unless you send a test and check. Pages behind a login need a test account. Legal requirements depend on your business, and the report points at likely gaps rather than giving legal advice.

## Share the report

The default HTML links to the adjacent `shots/` folder. To embed local images in one portable file, use `node scripts/report.mjs qa/example.com --standalone`. Inspect screenshots and text before sharing. The self-contained copy is `report-standalone.html`.

## Files

| | |
|---|---|
| [SKILL.md](SKILL.md) | The steps Claude follows |
| [INTAKE.md](INTAKE.md) | Questions for the site owner |
| [RULES.md](RULES.md) | Severity, judging findings, what to look for by hand, the findings.json format |
| `scripts/` | The checks |
| `tests/` | A small site with known problems; `npm test` checks that each script finds them |

## License

MIT. Made by [Egor Galiy](https://egor.digital). Also by the same author: [behance-case](https://github.com/Egaliy/behance-case), a skill that turns a live site into a Behance case study.
