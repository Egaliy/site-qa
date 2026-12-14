# site-qa

A Claude Code skill that checks a website before launch. Give it a URL. It asks the owner a few questions, then goes through the site the way a careful tester would, and writes one HTML report: a verdict, problems ranked by how much they hurt, screenshots, fixes, and what it could not check.

```
check my site https://example.com
```

![Report example](examples/report.png)

## What it checks

| Area | How |
|---|---|
| **Layout** | Screenshots of every page on 10 screen sizes from 320 px phones to 2560 px monitors, in Chromium, WebKit (Safari's engine) and Firefox, with touch on phones. Finds sideways scroll and the element causing it, overlapping or cut-off text, tiny text and tap targets, broken and blurry images. Contact sheets put every device side by side for Claude to look at. |
| **Every button and link** | Clicks each one on a desktop and taps it on a phone, and records what happened: went to a page (and whether it exists), opened a tab, a menu or a dialog (then clicks inside it and checks Escape), scrolled, sent a request, threw an error, or did nothing. Finds invisible layers covering buttons. |
| **Forms and leads** | Empty submit, a broken email, then a filled submit with test data. Checks that a request leaves with the visitor's data, that a success message shows and that analytics count the conversion. Nothing is really sent: requests are answered locally. One real test submission per form only when the owner says yes. |
| **Cookies and legal** | Three fresh visits: before any click, after "Reject", after "Accept". Which trackers load and which send data at each step. Whether Reject is as easy as Accept. Finds and reads the privacy policy, cookie policy, terms and Impressum, and checks that they name the services actually running. Rules depend on the countries the site serves (EU, UK, US, Russia). A checklist, not legal advice. |
| **Security basics** | HTTPS and the redirect to it, HSTS and other headers, mixed content, the TLS grade and certificate expiry from SSL Labs, the Mozilla Observatory grade. |
| **SEO** | Titles and descriptions (missing, long, duplicated), H1, canonical, lang, Open Graph and Twitter cards, structured data, alt texts, robots.txt, sitemap.xml, a real 404, redirects, www, favicon, llms.txt. |
| **Text** | Every page's text saved for Claude to read for sense, tone, contradictions and claims. Spelling with local English and Russian dictionaries. Lorem ipsum, TODO, "undefined", template tags, doubled words, a brand written several ways, phone numbers that differ between pages. |
| **Speed** | Each page on a phone over slow 4G with a 4× slower CPU, and on a desktop: LCP, CLS, blocking time, page weight by type, heavy and old-format images, missing compression and caching, the page with web fonts blocked. PageSpeed Insights for lab scores and real-visitor data. |
| **Accessibility** | axe-core against WCAG 2.2 AA on desktop and phone, plus a keyboard pass checking that every Tab stop has a visible focus ring. |
| **Markup** | The W3C Nu validator. |

Claude then looks at every contact sheet, reads every page, walks the owner's main scenarios by hand ("find the price and book a call"), drops false positives, adds what the scripts cannot see and writes the summary and the fix plan in the owner's language.

## Install

```bash
git clone https://github.com/Egaliy/site-qa ~/.claude/skills/site-qa
cd ~/.claude/skills/site-qa && npm run setup
```

Needs Node 18 or newer. Setup installs Playwright with WebKit and Firefox. Google Chrome is used for Chromium when it is installed.

Then in Claude Code: `check my site https://…`. Codex, Cursor and other agents: see [AGENTS.md](AGENTS.md).

## Run the scripts yourself

```bash
node scripts/new.mjs https://example.com            # qa/example.com/qa.json: fill the brief
node scripts/run-all.mjs qa/example.com             # every check, 15–40 minutes
node scripts/report.mjs qa/example.com --list       # problem ids for findings.json
node scripts/report.mjs qa/example.com              # qa/example.com/report.html
```

Each check also runs alone: `crawl`, `layout`, `clicks`, `forms`, `privacy`, `seo`, `a11y`, `text`, `perf`, `audits`. They write JSON next to `qa.json`, screenshots to `shots/`, page text to `text/`.

## Privacy and safety

- Forms are intercepted by default. A real submission needs the owner's yes in `qa.json` and the `--submit` flag, and uses data marked as a test.
- Only the site's URL goes to outside services: Google PageSpeed Insights, the W3C validator, Mozilla Observatory and SSL Labs. Page text stays on your machine.
- Tracker requests are answered locally, so the check does not pollute the site's analytics.
- No load testing, no getting around bot protection or logins.
- Set `PSI_KEY` to your own free Google API key if PageSpeed's shared quota runs out.

## What it cannot do

It drives browser engines, not phones: real iPhones and Android devices can still differ. It cannot see whether a lead reached your inbox unless you send a test and check. Pages behind a login need a test account. Legal requirements depend on your business, and the report points at likely gaps rather than giving legal advice.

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
