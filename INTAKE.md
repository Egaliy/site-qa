# Questions before the check

Ask these in one message, in the owner's language. Skip anything they already told you. If they say "just check it", use the defaults in brackets and say which ones you assumed.

1. **What is the site for, and who is it for?** One or two sentences. (Read from the home page.)
2. **Which countries are the visitors in?** This decides the cookie and privacy rules: EU and UK are the strictest, Russia has its own law on personal data, the US differs by state. (EU rules, the strictest.)
3. **Company or person behind the site**, as it should appear in the legal pages. (Taken from the site.)
4. **The two or three things a visitor must be able to do.** For example "leave a request from the home page", "find prices", "book a demo". These become the scenarios walked by hand.
5. **Forms: where should a lead arrive?** Email, CRM, Telegram, a spreadsheet. (Not known: only the request is checked.)
6. **May I send one real test submission through each form?** It is marked "TEST from site-qa, please ignore" and uses a test email. Afterwards you tell me whether it arrived. (No: forms are only intercepted.)
7. **Which analytics should be on the site?** Google Analytics, Yandex Metrica, Meta Pixel, others. (Whatever is found.)
8. **Pages that must not break**, and known issues to leave out of the report. (None.)
9. **Language of the report.** (The language of this conversation.)

## Where the answers go in `qa.json`

| Answer | Field |
|---|---|
| 1 | `brief.what`, `brief.audience` |
| 2 | `brief.countries`: codes like `["EU"]`, `["US"]`, `["RU"]`, `["DE", "AT"]` |
| 3 | `brief.company` |
| 4 | `brief.scenarios`: short sentences |
| 5 | `brief.leadsArriveAt`; forms on pages the crawler may miss go to `brief.forms: [{ "page": "https://…" }]` |
| 6 | `brief.submitForReal: true` only on a clear yes; `brief.testData` if they want other test values |
| 7 | `brief.analytics`: names as in the table in `scripts/lib/browser.mjs` (for example `"Google Analytics"`) |
| 8 | `brief.mustWork`, `brief.knownIssues`; pages to skip go to `skip` |
| 9 | `reportLanguage`: `en`, `ru`, or another code (labels then come from `findings.json → labels`) |

Also useful when the site sells something: `brief.sells: true` (terms of service and, for Russia, a public offer are then expected).
