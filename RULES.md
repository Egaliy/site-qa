# Rules

How to judge what the checks find, what to look for that they cannot, and how to write it up.

## Severity

| | Means | Examples |
|---|---|---|
| **P0, blocker** | Loses leads or money, breaks the law, or the site looks broken to many visitors. Fix before launch. | A form that sends nothing. A link in the menu to a 404. Sideways scroll on phones. Analytics firing before consent with EU visitors. No privacy policy while collecting emails. `robots.txt` blocking the site. Certificate about to expire. |
| **P1, important** | Hurts conversion, trust or search, or breaks for a noticeable group. Fix in the first week. | Overlapping text on one device. A button covered by an invisible layer. No success message after sending. LCP over 4 s on a phone. Missing titles. No focus ring. |
| **P2, minor** | Polish. Fix when touching that part. | A long title. A large image. A missing `twitter:card`. Copyright year. |

Raise or lower a script's severity when the context says so: a sideways scroll of 2 px on a page nobody visits is P2; a typo in the main headline is P1; "TODO" in the price is P0.

## Judging the automatic findings

- **Overlaps.** Real when you can see it in the screenshot. Animated stacks (cards in a carousel, captions that cross-fade, sliders) often trip the check: open the shot, and drop it if it reads fine.
- **Clicks that do "nothing".** Often fine: an accordion that is already open, a tab already selected, an anchor to a section already in view. Not fine: a styled button that leads nowhere, a card that looks clickable and is not.
- **"Covered".** Almost always real: some transparent layer sits on top, and real visitors cannot click either.
- **External links that could not be verified** (LinkedIn, Instagram, sites with bot protection): check one by hand, then drop the rest.
- **Spelling.** Most unknown words are names, brands and terms. Only real typos become issues, each with the page and the wrong and right spelling.
- **Speed.** The local phone run is slow on purpose (like a mid-range Android on 4G). PageSpeed field data, when there is any, is what real visitors get and what Google ranks by: prefer it.
- **Legal.** Report what is missing or contradicts what the site does (a policy that names no analytics while GA runs). Use "required" only for clear-cut cases (no consent before tracking in the EU, no Impressum for Germany). Otherwise "usually expected" and "check with a lawyer".

## What only you can find

Look for these in the screenshots and the text, and add them to `findings.json`.

- The first screen does not say what the site is or what to do next.
- The main call to action is below the fold on phones, or hidden behind the cookie banner.
- Fonts fall back to system fonts in one engine. Colours or images differ between engines.
- Text that is hard to read: low contrast on a photo, long lines on wide screens, tiny grey footnotes holding important terms.
- Placeholder content: stock text, sample testimonials, "Client name", dead social links, an empty blog.
- Logic of the copy: claims without proof, jargon the audience will not know, sections in an order that does not lead anywhere, a headline and a button that say different things.
- Trust: no real contact, no company details, no address when it is expected, a mismatch between the brand name and the legal entity with no explanation.
- The scenarios from the brief: every step that confuses, needs a guess, or takes longer than it should.

## Copy: spelling, logic and facts

A separate pass after the scripts. The owner wrote these pages at different times; your job is to find where they no longer agree, where the text does not hold together, and what it claims without proof.

| | Severity |
|---|---|
| A wrong or mistyped phone, email or messenger link where people contact you. A price at checkout that differs from the page. A false claim about a client or an award. | P0 |
| The same fact told differently on two pages (experience, prices, founding year, company name, hours, team size, delivery terms). A typo in a headline, button or price. A promise the terms contradict. Outdated facts ("new in 2023", last year's numbers). | P1 |
| A typo in body text. A claim that needs a source or a link ("#1 agency", "hundreds of clients"). Mixed spellings of one word. Awkward or unclear wording. | P2 |

- **Which one is right.** When pages disagree, do not guess. Quote both with their pages and ask the owner which is current; the fix is "make them the same".
- **Facts the script compared.** `facts.json` is a starting point. Drop what is not a contradiction: numbers about different things ("3 projects" in one case study and "120 projects" overall), other people's profiles on a links page, prices in a blog post about prices. Keep the rest.
- **What the script cannot see.** Services named differently in the menu, on the page and in the footer. A case study whose result differs from the summary on the home page. A team page with 6 people and "a team of 12" in the hero. A city or address that differs. A tagline in the title that the page no longer says.
- **Logic.** Each page should answer what it is, for whom, why trust it and what to do next, in that order. Flag a headline and a button that promise different things, a section that repeats an earlier one, numbers that do not add up, steps in a process that skip or repeat, a conclusion the page does not support.
- **Fact-check.** Check public claims against their source: an award on the award site, a client on the client's site or a public case, stars and ratings on the platform, press on the publication. Note the source link in the detail. Not found is "needs proof" (P2), contradicted by the source is P1, or P0 when it names a real client or award. Never send private content to a search; search only for what the site already shows publicly.
- **Quotes.** Every issue gives the page, the exact words as they are and what they should be.

## findings.json

Write it next to `qa.json`. Every field is optional.

```json
{
  "language": "ru",
  "summary": "Two to five sentences: overall state, the main risk, what is good.",
  "plan": ["First fix, in plain words", "Second fix", "..."],
  "dismiss": { "layout-1": "Captions in the arc cross-fade; reads fine in every shot" },
  "edit": { "privacy-1": { "title": "…", "fix": "…", "sev": "P0" } },
  "issues": [
    { "area": "text", "sev": "P1", "title": "Different prices on Home and Pricing", "where": "/ and /pricing", "detail": "$49 vs $59 for Pro", "fix": "Use one price", "shot": "shots/layout/home--chromium-desktop.jpg" }
  ],
  "passed": ["Main scenario 'book a call' takes 3 steps on phone and desktop"],
  "notChecked": ["The members area: no test account"],
  "verdict": "Optional: replaces the automatic verdict line",
  "labels": { "title": "…" }
}
```

- `dismiss` and `edit` take ids from `report.mjs --list`. An edit can change `title`, `fix`, `sev` and the `items` list.
- When the report language is not English, translate every title and fix through `edit`, and write `summary`, `plan` and your own `issues` in that language.
- `labels` is for languages without built-in labels (English and Russian are built in): the keys are the ones in the label table at the top of `scripts/report.mjs`.
- `area` for your own issues: one of `layout`, `clicks`, `forms`, `privacy`, `seo`, `a11y`, `text`, `perf`, or `review` for the rest.

## Writing the report

- Plain words. Say what a visitor would experience, then what to change. No jargon without a short explanation.
- Each issue: where (page and device), what happens, how to fix. One problem per entry. Group repeats.
- The plan: blockers first, then what moves the most visitors (phones, the home page, the main form), then the rest. Five to ten steps.
- Praise only what is true and specific.
- "Not checked" lists every gap: real devices, pages behind a login, real lead delivery when no test was sent, anything that failed to run.
