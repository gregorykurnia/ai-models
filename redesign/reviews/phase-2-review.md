# R2 · 23 Dec 2026

## Findings

Locations refer to `0ad70fb`, reviewed against `a53438d` (R1).

| Location | Reproduction and result | Disposition |
|---|---|---|
| `src/app/models/[slug]/page.tsx:18-26, 39-43` | On the seeded emulator, open `/models/command-a`, point Intelligence Index at an unpublished snapshot, wait 306 s and open it twice. The refresh saves "This page didn't load" over the good page, with status 200 and 300 s of cache, and it was still there after the pointer was back. `/table` and `/` kept their good copies in the same run, because they throw. | 2.F1 |
| `src/proxy.ts:14` | `/table/%ZZ` and `/table/%FF` answered 500. The other sections answer 404. | Fixed. Both answer 404, and the `frame` check covers `/table/%ZZ`. |
| `src/atlas/model-page.tsx:67` | A share of exactly 29 of 100 is 28.999999999999996 in floating point, so it would read "Beats 28%". No place on today's 706 pages is affected. | Fixed, with a test of every whole percent. |
| `src/atlas/model-page.tsx:25` | With all nine ranks the label "Average rank (9 evaluations)" broke inside its brackets at 1440 px. With fewer it read "(5 of 9)". | Fixed. Always "(9 of 9)", on one line at 320, 390, 1120 and 1440 px. |
| `src/atlas/ranking-tools.tsx:16` | Typing a search and choosing another table within 120 ms drops the search. | Dropped. Only a script is that fast; sorting at the same speed keeps it. |

No check was loosened: `shoot.mjs` only gained pages and states, and the old address tests in `personality.test.ts` move to 4.1, as 2.2's brief says.

## Worked out by hand

From `data/leaderboards.json` and `data/aa-personalitybench.json`, without the site's code.

| What | By hand | Page |
|---|---|---|
| Average rank, Claude Opus 5.6 Max | (6 + 5 + 29 + 1 + 2 + 1 + 1 + 1 + 1) / 9 = 5.22 | 5.2 |
| Share beaten, the same model in GDP.pdf | Rank 32 of 115, 79 ranked lower: 79 / 114 = 69.3% | Beats 69% |
| Sales proposal, step 3a, Claude Haiku 5.5 Max | Points 72.5, 56, 89, 94.6 and 47.3 average 71.88. Rank 63 of 347 is inside the top 86. ERNIE 5.5 Flash Preview fits better (73.64) but ranks 110 and isn't on the list. | Pick, fit 72, 63 of 347, needs top 86 |

## Checks

- After the fixes: the build, TypeScript, all 245 unit tests, and `check-site.mjs --only` `frame` (12), `model` (6) and `table` (8) on bundled data. The emulator check, Personality, Workflows, About and ranking checks weren't rerun: the fixes don't touch them, and 2.5 passed them all.
- In the full table, "starred only", sorted by cost and scrolled both ways, came back to the same place through the page's link and the browser's Back.
- Of 2.5's 276 differing picture pairs, looked at a sample: model, ranks table and "why" sheet beside the prototype or alone at 390 and 1440 px, two more tables, Slop both ways, a workflow, a sheet at 1024 px, About and the longest name. What differs is text a builder changed on purpose, the table's down arrow, and the footer space already approved. The other pairs weren't opened.
