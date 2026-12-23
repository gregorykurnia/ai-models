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
