#!/bin/sh
# Browser checks against a fake Gmail page. Optional: needs Playwright
# (npm install -g playwright, then npx playwright install chromium).
cd "$(dirname "$0")" || exit 1
fail=0
for f in phase2.js phase3.js phase4.js phase5.js phase6.js phase7.js phase8.js phase9.js phase10.js phase11.js phase12.js phase13.js phase14.js phase15.js phase16.js phase17.js phase18.js; do
  echo "== $f"
  node "$f" || fail=1
done
exit $fail
