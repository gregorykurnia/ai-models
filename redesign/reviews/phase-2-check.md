# Phase 2 check run · 23 Dec 2026

Checked `redesign` at `8171717` with the supplemental check in this commit. After fetching, `git merge origin/main` reported “Already up to date.” Main remained at `4a5b54f`.

## Failures for R2

None. This was a machine check only. The 276 picture differences still need visual review.

## Results

- With `SITE_FIXTURES=1 npm run site -- --firestore --run`, all 68 checks in `node scripts/check-site.mjs` passed, including recovery after unpublishing a snapshot in the seeded emulator.
- In that same build, `node scripts/shoot.mjs --only model,personality,table,workflows,about --row 2.5` audited 719 views. No unapproved faults. The audit grouped 22 faults shared with the prototype. Of 310 picture pairs, 34 matched and 276 differed by more than 2 px. Local evidence is in `redesign/shots/2.5/report.json` and the pictures beside it.
- With bundled data, `npm run site -- --run "node scripts/check-phase-two.mjs"` compared the complete rank lists of 40 models spaced evenly across 703 ranked model URLs, including both ends. All 238 ranks matched the expanded rows of 21 rankings. The runtime import graph covered 22 client entry points and 35 modules, with no path to `data/`.
- WebKit at 390 × 844 passed in light and dark on home, CritPt, Opus Max, Personality, Full table, Workflows, Sales proposal and About. It checked page background and text colours, opened and dismissed sheets, and verified the table's heading and name positions after scrolling both ways. Showing all rows on home, Personality and Full table, opening Sales proposal and bringing Other settings into view requested no additional model pages.
- TypeScript passed. The sandbox reported “test failed” for both unit files and denied the port probe with “Operation not permitted”. Outside it, all 18 tests in `tests/shoot.test.ts` and `tests/site-runner.test.ts` passed. The site and both emulator ports refused connections after shutdown.
