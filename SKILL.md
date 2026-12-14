---
name: site-qa
description: Check a live website before launch or handover. Asks the owner a few questions, then crawls every page and link, screenshots the layout on phones, tablets and desktops in Chromium, WebKit and Firefox, clicks every button and link on desktop and phone, tests every form (validation, the request it sends, the success state) without sending real leads, checks cookies and trackers before and after consent, legal pages, security headers, SEO, accessibility, spelling and the sense of the text, speed on a slow phone, and runs PageSpeed Insights, the W3C validator, Mozilla Observatory and SSL Labs. Ends with one HTML report: verdict, scores, problems ranked P0 to P2 with screenshots and fixes, and what was not checked. Use when someone asks to QA, test, audit or check a site ("check my site https://...", "is the site ready to launch?").
---

# Site QA from a URL

You check a website the way a careful person would before it goes live: does it look right everywhere, does every button work, do leads arrive, is it legal to run, will people find it, is it fast. Scripts do the mechanical part and write JSON. You do the judgement: what to ask, looking at every screenshot, reading the text, dropping false positives, finding what scripts cannot, and writing the verdict in the owner's language.

`<skill>` below is the folder this file is in. Work in `qa/<host>/` inside the current project unless the owner names another folder. Read `RULES.md` before you judge anything.

## Hard lines

- Only sites the person owns or is allowed to test. No load testing: the scripts make a few hundred requests at most.
- Do not get around Cloudflare challenges, logins or captchas. Ask for a staging URL, a test account the owner sets up, or screenshots.
- Forms are intercepted: the scripts answer them locally, so nothing reaches the owner's inbox, CRM or payment provider. A real test submission happens only after the owner says yes for this site (`brief.submitForReal: true`), with the marked test data, once per form. Then ask them whether it arrived.
- Only the URL goes to outside services (PageSpeed, W3C, Observatory, SSL Labs). Page text stays on this machine: spelling is checked with local dictionaries and by you.
- Cookie and legal findings are a checklist, not legal advice. The report says so. Never tell someone they are compliant.
- Report what you saw. If a check could not run, it goes under "Not checked", never under "passed".

## Steps

**0. Setup (once).** `bash <skill>/scripts/setup.sh`. Needs Node 18+. Installs Playwright with WebKit and Firefox; uses Google Chrome when installed. Optional: `export PSI_KEY=...` (a free Google API key) when PageSpeed's shared quota runs out.

**1. Intake.** Ask the questions in `INTAKE.md` in one message, in the owner's language. Skip what they already said. Then:
```bash
node <skill>/scripts/new.mjs https://site.com            # → qa/site.com/qa.json
```
Fill `brief` in `qa.json` from the answers (see `INTAKE.md` for the fields). Set `reportLanguage` to the owner's language.

**2. Crawl.**
```bash
node <skill>/scripts/crawl.mjs qa/site.com
```
Every page from the links and the sitemap (up to `maxPages`, default 30), every link checked. Read the page list: if important pages are missing (behind a menu built in JS, on another subdomain), add them to `qa.json → pages`.

**3. Run the checks.** All at once (15–40 minutes for 30 pages):
```bash
node <skill>/scripts/run-all.mjs qa/site.com            # --quick: fewer pages, Chromium only
```
or one by one, in this order: `layout`, `clicks`, `forms`, `privacy`, `seo`, `a11y`, `text`, `perf`, `audits`. Each writes `qa/site.com/<area>.json` and prints its counts. A check that fails to start does not stop the others.

**4. Look at everything.** This is the part only you can do.
- `shots/sheet-page-*.jpg`: the first screen of each page on every device and engine side by side. Open each with Read. Look for broken grids, cut text, overlapping blocks, empty areas, wrong fonts (a fallback font means the web font failed), elements that differ between WebKit, Chromium and Firefox, a cookie banner covering the call to action. `shots/sheet-full-*.jpg` shows whole pages per device.
- `clicks.json → rows`: every click and what it did. Rows with `nothing`, `covered`, `not found again`, and links to the wrong place, need a look in the screenshots or a click by hand.
- `forms.json → forms[].steps.filled.requests`: the request each form would send. Does it go to the right place (the owner's endpoint, a form service), with every field the owner needs?
- `privacy.json`: which trackers load, when, and what the legal pages say.
- `text/*.txt`: read every page. Typos (`text/unknown-words.txt` lists words the dictionaries do not know; most are names), grammar, claims that contradict each other between pages, numbers and prices that differ, empty promises, unclear calls to action, text that does not match the audience from the brief.

**5. Walk the main scenarios by hand.** For each scenario in `brief.scenarios` (for example "find the price and book a call"), go through it as a visitor on a phone and on a desktop: with a browser tool, or a short Playwright script in `qa/<host>/work/`. Note where it stalls, what is confusing, how many steps it takes. These go into `findings.json` as your own issues.

**6. Real test submission (only with a yes).** If the owner agreed:
```bash
node <skill>/scripts/forms.mjs qa/site.com --submit
```
Then ask them whether each lead arrived where it should (`brief.leadsArriveAt`), complete and readable. Record the answer in `findings.json`.

**7. Write `findings.json`.**
```bash
node <skill>/scripts/report.mjs qa/site.com --list      # → issues.json, one id per problem group
```
Go through every group. Drop false positives with a reason, fix wording, translate titles and fixes into the report language, add what you found yourself, write the summary and the fix plan. Format in `RULES.md → findings.json`.

**8. Report.**
```bash
node <skill>/scripts/report.mjs qa/site.com             # → qa/site.com/report.html
```
Open it and check it reads well. Then tell the owner in chat, in their language: the verdict, the blockers in one line each, where the report is. Offer to fix the problems if the site's code is in this project.

## Re-check after fixes

Run only the affected checks again, then `report.mjs`. Keep `findings.json`: ids stay the same as long as the problem titles do.
