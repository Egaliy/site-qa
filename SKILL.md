---
name: site-qa
description: >-
  Check an authorized website before launch or handover. Use for a site QA review, responsive layout testing, form validation, accessibility, SEO, performance, or a pre-launch checklist. Runs Playwright checks and guides manual review to produce a prioritized HTML report.
---

# Site QA from a URL

You check a website the way a careful person would before it goes live: does it look right everywhere, does every button work, do leads arrive, is it legal to run, will people find it, is it fast. Scripts do the mechanical part and write JSON. You do the judgement: what to ask, looking at every screenshot, reading the text, dropping false positives, finding what scripts cannot, and writing the verdict in the owner's language.

`<skill>` below is the folder this file is in. Work in `qa/<host>/` inside the current project unless the owner names another folder. Read `RULES.md` before you judge anything.

## Hard lines

- Only sites the person owns or is allowed to test. Use staging when actions have side effects. Never load-test.
- Do not get around Cloudflare challenges, logins or captchas. Ask for a staging URL, a test account the owner sets up, or screenshots.
- Use synthetic data and a test inbox. The default form guard simulates ordinary submissions. Custom transports and page actions can have side effects. A real test submission happens only after the owner says yes for this site (`brief.submitForReal: true`), with the marked test data, once per form. Only a unique matching POST is eligible per form per invocation. Check forms.json for realSent or realSkipped. Never repeat an uncertain submission. Ask the owner to confirm receipt.
- The audits step shares URLs or hostnames with outside services (PageSpeed, W3C, Observatory, SSL Labs). For private or local sites use --skip audits. Keep screenshots and test records private.
- Cookie and legal findings are a checklist, not legal advice. The report says so. Never tell someone they are compliant.
- Report what you saw. If a check could not run, it goes under "Not checked", never under "passed".

## Steps

**0. Setup (once).** `bash <skill>/scripts/setup.sh`. Needs Node 20+. Installs Playwright with WebKit and Firefox; uses Google Chrome when installed. Optional: `export PSI_KEY=...` (a free Google API key) when PageSpeed's shared quota runs out.

**1. Intake.** Ask the questions in `INTAKE.md` in one message, in the owner's language. Skip what they already said. Then:
```bash
node <skill>/scripts/new.mjs https://site.com            # → qa/site.com/qa.json
```
Fill `brief` in `qa.json` from the answers (see `INTAKE.md` for the fields). Set `reportLanguage` to the owner's language.

**2. Crawl.**
```bash
node <skill>/scripts/crawl.mjs qa/site.com
```
Every page from the links and the sitemap (up to `maxPages`, default 30), every link checked. Read the page list: if important pages are missing (behind a menu built in JS, on another subdomain), set `qa.json → pages` to the full desired list including them. A nonempty list replaces the crawl selection for checks using pages().

**3. Run the checks.** All at once (15–40 minutes for 30 pages):
```bash
node <skill>/scripts/run-all.mjs qa/site.com            # --quick: fewer pages, Chromium only
```
or one by one, in this order: `layout`, `clicks`, `forms`, `privacy`, `seo`, `a11y`, `text`, `facts`, `perf`, `audits`. `facts` reads what `text` saved, so it runs after it. Each writes `qa/site.com/<area>.json` and prints its counts. A check that fails to start does not stop the others.

**4. Look at everything.** This is the part only you can do.
- `shots/sheet-page-*.jpg`: the first screen of each page on every device and engine side by side. Open each with Read. Look for broken grids, cut text, overlapping blocks, empty areas, wrong fonts (a fallback font means the web font failed), elements that differ between WebKit, Chromium and Firefox, a cookie banner covering the call to action. `shots/sheet-full-*.jpg` shows whole pages per device.
- `clicks.json → rows`: every click and what it did. Rows with `nothing`, `covered`, `not found again`, and links to the wrong place, need a look in the screenshots or a click by hand.
- `forms.json → forms[].steps.filled.requests`: the request each form would send. Does it go to the right place (the owner's endpoint, a form service), with every field the owner needs?
- `privacy.json`: which trackers load, when, and what the legal pages say.

**5. Copy: spelling, logic and facts.** A stage of its own, done by reading, after the scripts. Owners change a price, a phone or "8 years" on one page and forget the others; this step catches that. Follow `RULES.md → Copy`.
- **Spelling.** Read every `text/*.txt` in full. `text/unknown-words.txt` lists words the dictionaries do not know (most are names). Also grammar, punctuation, typos the dictionary accepts (form/from, there/their), one language mixed into another, British and American spelling mixed.
- **Consistency.** `facts.json` lists what differs between pages: experience, founding year, prices, phones, emails, company names, hours, counts, profiles. Confirm each in the text, and look for what the script cannot parse: delivery terms, guarantees, team size, city, services listed differently in the menu and on the page, a case study that tells the result differently from the home page.
- **Logic.** Read `facts/claims.md` and each page top to bottom: does the headline match the button, does each section follow from the one before, do the numbers add up (since 2015 and "12 years"; "3 plans" with 4 cards), are dates and "new" still current, does a promise contradict the terms ("24/7" and office hours, "free" and a price).
- **Fact-check.** Public claims about awards, press, clients, ratings, stats and certifications: check each against its source (the award site, the client's site, the public profile) with a web search for the claim. Search only for what is already public on the site. A claim you cannot confirm is "needs proof", not "false".
Each problem goes into `findings.json` with area `facts` or `text`, the page, the exact quote, and what it should say.

**6. Walk the main scenarios by hand.** For each scenario in `brief.scenarios` (for example "find the price and book a call"), go through it as a visitor on a phone and on a desktop: with a browser tool, or a short Playwright script in `qa/<host>/work/`. Note where it stalls, what is confusing, how many steps it takes. These go into `findings.json` as your own issues.

**7. Real test submission (only with a yes).** If the owner agreed:
```bash
node <skill>/scripts/forms.mjs qa/site.com --submit
```
Then ask them whether each lead arrived where it should (`brief.leadsArriveAt`), complete and readable. Record the answer in `findings.json`.

**8. Write `findings.json`.**
```bash
node <skill>/scripts/report.mjs qa/site.com --list      # → issues.json, one id per problem group
```
Go through every group. Drop false positives with a reason, fix wording, translate titles and fixes into the report language, add what you found yourself, write the summary and the fix plan. Format in `RULES.md → findings.json`.

**9. Report.**
```bash
node <skill>/scripts/report.mjs qa/site.com             # → qa/site.com/report.html
```
For one portable file, add `--standalone` and open `report-standalone.html`. Check it reads well. Then tell the owner in chat, in their language: the verdict, the blockers in one line each, where the report is. Offer to fix the problems if the site's code is in this project.

## Re-check after fixes

Run only the affected checks again, then `report.mjs`. Run report.mjs --list again and reconcile findings.json before rendering. IDs are positional and can change when a group disappears.
