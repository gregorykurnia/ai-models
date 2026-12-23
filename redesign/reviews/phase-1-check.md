# Phase 1 check run · 23 Dec 2026

Ran on `redesign` at `ef42c18` with the expanded ranking check in this commit. After fetching, `origin/main` at `4a5b54f` was already merged. Git reported “Already up to date.”

The fixture build passed with bundled data. Both the site and emulator stopped. TypeScript passed with `npx tsc --noEmit -p tsconfig.json`.

## Rankings and frame

All 30 checks in `node scripts/check-site.mjs` passed. At 390 × 844 with JavaScript off, all 525 visible rows matched the first 25 entries for each of 21 evaluations in rank order, including name, setting, score and cost. The check sorts the source entries separately and uses the project's catalogue, cost and formatting helpers. It does not independently verify those helpers.

## Failures for R1

- **Ranking fixture** — Run `SITE_FIXTURES=1 npm run site -- --run "node scripts/shoot.mjs --only frame,ranking --row 1.5"`. Open `/fixture/ranking` in its initial state, light mode. The audit reported `CUT ranking/twelve: small “One of 22 evaluations”`. The text exceeded its box by 55 px at 320 × 640, 16 px at 359 × 740 and 15 px at 360 × 740. These edge sizes have no pictures. See the three unapproved entries in `redesign/shots/1.5/report.json`. The audit exited 1.
- **About the data** — `/about/data`, static render of DataPage in `tests/personality.test.ts:29` failed before checking the PersonalityBench capture date and count.
- **Workflows** — `/workflows`, static render of WorkflowsPage in `tests/workflows.test.ts:376` failed before checking the meeting workflow link and detail route.

Run `node --import tsx --test tests/*.test.ts src/lib/*.test.ts` to reproduce the two unit failures. Both reported `TypeError: Cannot read properties of null (reading 'split')` at `sectionOf` in `src/lib/site-nav.ts:22`, called by `Page` in `src/atlas/frame.tsx:27` with a null pathname. Neither static render has a viewport, mode or picture. 221 of 223 tests passed.

## Picture index for R1

The audit covered 367 views. It grouped one fault unique to the site and 28 also present in the prototype. Of 158 picture pairs, 46 matched exactly, 8 differed only within 2 px and 104 differed beyond 2 px. No visual judgments in this run.

The table lists all pairs beyond 2 px. Use the page and state with the command above. Files under `redesign/shots/1.5/` use the listed stem followed by `-WIDTH-MODE-pair.png`. The report records the affected regions.

| Page and state | Picture stem | Light widths | Dark widths |
|---|---|---|---|
| frame/lost plain | frame-lost | 390, 760, 1024 | 390, 760, 1024 |
| frame/lost menu | frame-lost-menu | 760, 1024 | 760, 1024 |
| frame/home plain | frame-home | 390, 760, 1024 | 390, 760, 1024 |
| frame/home menu | frame-home-menu | 760, 1024 | 760, 1024 |
| frame/home end | frame-home-end | 390, 760, 1024 | 390, 760, 1024 |
| ranking/intelligence-index plain | ranking-intelligence-index | 390, 760, 1024 | 390, 760, 1024 |
| ranking/intelligence-index sheet | ranking-intelligence-index-sheet | 760, 1024 | 760, 1024 |
| ranking/intelligence-index filters | ranking-intelligence-index-filters | 390, 760, 1024, 1180, 1440 | 390, 760, 1024, 1180, 1440 |
| ranking/intelligence-index cheapest | ranking-intelligence-index-cheapest | 390, 760, 1024 | 390, 760, 1024 |
| ranking/intelligence-index search | ranking-intelligence-index-search | 390, 760, 1024 | 390, 760, 1024 |
| ranking/intelligence-index nothing | ranking-intelligence-index-nothing | 390, 760, 1024 | 390, 760, 1024 |
| ranking/intelligence-index starred | ranking-intelligence-index-starred | 390, 760, 1024 | 390, 760, 1024 |
| ranking/presentation-elo plain | ranking-presentation-elo | 390, 760, 1024 | 390, 760, 1024 |
| ranking/swe-atlas-qna plain | ranking-swe-atlas-qna | 390, 760, 1024 | 390, 760, 1024 |
| ranking/omniscience-accuracy plain | ranking-omniscience-accuracy | 390, 760, 1024 | 390, 760, 1024 |
| ranking/critpt plain | ranking-critpt | 390, 760, 1024 | 390, 760, 1024 |
| ranking/twelve plain | ranking-twelve | 390, 760, 1024, 1180, 1440 | 390, 760, 1024, 1180, 1440 |
