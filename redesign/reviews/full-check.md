# Full check · 23 Dec 2026

## 4.3a · Tests and flows

Checked `22729ef` on `redesign`. After fetching, `git merge origin/main` reported “Already up to date” at main commit `4a5b54f`. Failures by page — none.

TypeScript and the site build passed. The full unit command passed 426 tests and skipped 11 that require the emulator. Both emulator test files then passed all 11 inside the runner, covering concurrent writes, lost replies, browser copies and sharing. All 437 tests passed across the two runs.

The browser checks used Chromium with `SITE_FIXTURES=1 npm run site -- --firestore --run`. The runner served seeded rankings and saved to local Firestore. Both ports (3180 and 42137) closed on exit.

### Site checks · 72 passed

| Page | Passed | Coverage |
| --- | ---: | --- |
| Rankings | 19 | Home, Intelligence Index alias and every evaluation ranking, including first 25 source rows |
| Model | 8 | 705 catalogue addresses, settings, stars and recovery after a snapshot became unavailable |
| Personality | 9 | Expressiveness and the style and trait pages, 37 lists in all |
| Full table | 8 | Average ranks, evaluation and personality tables, sorting and missing values |
| Workflows | 12 | List, workflow details, model choices and fixture states |
| About data | 1 | Data page |
| Public text | 1 | 53 public links including the text indexes and individual leaderboard text routes |
| Shared navigation | 12 | Page frame, navigation and unknown addresses |
| Old links | 2 | Single redirects, filters, categories and malformed addresses |

Alongside `check-site.mjs`, a local HTTP sweep opened 65 addresses. All returned 200 directly or after one 307. It covered both table indexes, all 21 evaluation and 30 trait tables, the Intelligence Index alias, Opus Max, Compare, Saved, and a seeded comparison and its editor. It followed the old Personality and master-table queries and all four old Suitability routes, including the view and edit links for `sample-0`.

### Compare and Saved

After `seed-saved.ts` added 42 comparisons, all 44 flows in `check-saved.mjs` passed.

| Page | Flows checked |
| --- | --- |
| Compare and editor | Model selection, options, creation, edits, picks, sharing failures and retry |
| Saved comparison | Direct links, Back, reload, concurrent changes and deletion |
| Saved list | Browser copies, shared changes, category moves, renames and deletion |

All nine checks in `check-suitability-emulator.ts` passed, covering save, read, layout, stale and repeated deletes, protection against restoring deleted comparisons, category updates and version cleanup.

## 4.3b · Pictures and page weights

Checked `379a578` on `redesign` without another merge. TypeScript and the fixture build passed. The runner used bundled data and 42 emulator comparisons. All test ports closed.

**One reproducible finding.** In Chromium, open `/fixture/ranking` in light mode at 320, 359 or 360 px. The “One of 22 evaluations” label exceeds its container by 55 px at each width. The prototype did not flag that label. The extra captures reproduced the warning. Pictures under `redesign/shots/4.3b.cut/` are named `ranking-twelve-{320,359,360}-light-pair.png`.

### Coverage

The 31 entries in `shoot.mjs` gave 79 page and state combinations. Chromium checked 1,737 views including 987 light-mode edge checks at the plan’s 13 sizes. The five picture widths were 390, 760, 1024, 1180 and 1440 px, with phone-only states below 1120 px. WebKit checked 390 × 844. Axe ran in both modes on every page with no violations.

| Engine | Light pairs | Dark pairs | Pairs differing beyond 2 px | Clipping warnings also in prototype |
| --- | ---: | ---: | ---: | ---: |
| Chromium | 375 | 375 | 636 | 124 |
| WebKit | 79 | 79 | 156 | 8 |

Verified all 908 site, prototype and paired files were present and nonempty. Pixel differences await visual review. The original reports are in `redesign/shots/4.3b/report.json` and `report-webkit.json`.

### Initial timeouts

Each action hit `Timeout 10000ms exceeded` in the batch and passed on its own. Use these replacement pairs under `redesign/shots/`. The 720 px edge retry includes an extra picture.

| Engine | Page and steps | Width and mode | Retry picture |
| --- | --- | --- | --- |
| WebKit | Home · Filter → Cheapest first → apply | 390 light | `4.3b.1/ranking-intelligence-index-cheapest-390-light-webkit-pair.png` |
| WebKit | Home · search for “no such model” | 390 light | `4.3b.2/ranking-intelligence-index-nothing-390-light-webkit-pair.png` |
| WebKit | Home · search for “no such model” | 390 dark | `4.3b.3/ranking-intelligence-index-nothing-390-dark-webkit-pair.png` |
| WebKit | Expressiveness · search for “sonnet, astra” | 390 dark | `4.3b.4/personality-expressiveness-search-390-dark-webkit-pair.png` |
| WebKit | Emotionally Intelligent · Filter → least first → apply | 390 dark | `4.3b.5/personality-emotionally-intelligent-least-390-dark-webkit-pair.png` |
| Chromium | Edit sample-0 · open Save, clear visible fields and submit | 720 light | `4.3b.6/comparison-edit-unnamed-720-light-pair.png` |

### Cold loads

Median of three Chromium loads per route in compressed bytes, using the method in [page-weight.md](../page-weight.md). All five comparable routes were lighter. The other 23 have no baseline. Duplicate routes count once and the intentional 404 is excluded.

| Route | Page | JavaScript | Data | Total | Old total (route) | Result |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| / | 13585 | 147622 | 0 | 161207 | 1216775 (/leaderboards/intelligence-index) | ok |
| /leaderboards/aa-briefcase-presentation-elo | 23496 | 147622 | 0 | 171118 | – |  |
| /leaderboards/swe-atlas-qna-aa | 11143 | 147622 | 0 | 158765 | – |  |
| /leaderboards/aa-omniscience-accuracy | 17157 | 147622 | 0 | 164779 | – |  |
| /leaderboards/critpt | 28264 | 147622 | 0 | 175886 | 1270612 (/leaderboards/critpt) | ok |
| /fixture/ranking | 6676 | 147622 | 0 | 154298 | – |  |
| /models/claude-opus-5-6-max | 9216 | 143730 | 0 | 152946 | – |  |
| /models/command-a | 4968 | 143730 | 0 | 148698 | – |  |
| /models/a-x-k2 | 6055 | 143730 | 0 | 149785 | – |  |
| /models/gpt-3-5-turbo | 5889 | 143730 | 0 | 149619 | – |  |
| /models/gemini-2-5-flash-lite-preview-sep-25-non-reasoning | 5643 | 143730 | 0 | 149373 | – |  |
| /models/claude-sonnet-5-5-medium | 9602 | 143730 | 0 | 153332 | – |  |
| /personality | 10580 | 147737 | 0 | 158317 | 1221123 (/personality) | ok |
| /personality/emotionallyIntelligent | 11368 | 147737 | 0 | 159105 | – |  |
| /personality/slop | 11186 | 147737 | 0 | 158923 | – |  |
| /personality/sycophantic | 11353 | 147737 | 0 | 159090 | – |  |
| /table | 49145 | 148007 | 0 | 197152 | 1292539 (/) | ok |
| /table/personality | 13502 | 148007 | 0 | 161509 | – |  |
| /table/aa-briefcase-analytical-quality-elo | 34242 | 148007 | 0 | 182249 | – |  |
| /table/eloquent | 13177 | 148007 | 0 | 161184 | – |  |
| /workflows | 4734 | 145682 | 0 | 150416 | – |  |
| /workflows/sales-proposal | 12966 | 145682 | 0 | 158648 | – |  |
| /about/data | 5973 | 142169 | 0 | 148142 | – |  |
| /compare | 5165 | 260584 | 347076 | 612825 | 1484095 (/suitability) | ok |
| /saved/sample-0 | 4760 | 265053 | 712737 | 982550 | – |  |
| /saved/sample-9 | 4760 | 265053 | 865149 | 1134962 | – |  |
| /saved/sample-0/edit | 4775 | 265053 | 711855 | 981683 | – |  |
| /saved | 4323 | 257054 | 76191 | 337568 | – |  |
