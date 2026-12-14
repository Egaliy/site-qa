#!/usr/bin/env bash
# One-time setup: Node packages, and the WebKit and Firefox engines for Playwright.
set -e
cd "$(dirname "$0")/.."
command -v node >/dev/null || { echo "Install Node 18+ first: https://nodejs.org"; exit 1; }
npm install --no-fund --no-audit
npx playwright install webkit firefox
# Chromium: Google Chrome is used when installed; otherwise Playwright's own build.
if ! ls "/Applications/Google Chrome.app" >/dev/null 2>&1 && ! command -v google-chrome >/dev/null; then npx playwright install chromium; fi
echo "site-qa is ready. Start with: node scripts/new.mjs https://your-site.com"
