# R1 · 23 Dec 2026

## Findings

Locations refer to `d9b91ab`, reviewed against `2fb9671`.

| Location | Reproduction and result | Disposition |
|---|---|---|
| `src/atlas/star.tsx:17`, `src/lib/model-favorites.ts:12` | With two stored stars, make the next storage read throw, then click a third star. The write succeeds with only the new key. A failed write on its own did show the error and a retry kept the old key. | 1.F2 |
| `src/lib/evaluation-costs.ts:23` | Append a lower-ranked copy of CritPt's first entry with the same identity and cost 999. The ranking keeps the first score but takes 999 from the discarded row. Lower-case spelling also reproduces it. | 1.F1 |
| `src/lib/ranking-data.ts:34` | Add a model named two spaces. The catalogue skips it, then the ranking destructures an undefined lookup and crashes. | 1.F1 |
| `src/lib/site-nav.ts:22` | Rendering About and Workflows without a router threw `Cannot read properties of null (reading 'split')`. | Fixed. A missing path marks no section. Both original tests and the null case pass. |
| `src/lib/filters.ts:45` | `?%71=opus` selects Opus but the head missed the encoded key, leaving the plain rows visible during loading. | Fixed. Decode the keys as the list does. The failing guard test passes, including a repeated provider. Chromium marked the page and showed 10 of 109. |

## Three independent cost checks

For each first row I counted positive costs below one cent among known costs and checked whether the count exceeded one fifth. The last column is the text read in Chromium.

| Ranking and model | Raw dollars and source | Precision | Page |
|---|---|---|---|
| CritPt · Claude Fable 5.2 Xhigh | 2.5542921142857145 in `data/leaderboards.json`, CritPt itself | 82 of 396 exceeds 79.2, round to three places | $2.554 |
| Omniscience Business · Claude Opus 5.6 Max | Business has no price. Its matching `aa-omniscience-index` entry in `data/leaderboards.json` gives 0.049810164000000004 | 126 of 201 exceeds 40.2, round up to three places | $0.050 |
| SWE-Atlas QnA · SubQ Savant 1.5 | 0.9072986940057095 from `data/intelligence-index-costs.json` | 0 of 69, round up to two places | $0.91 |

## Runner and checks

- Read `/proc/3323279/environ` for the server PID in the guard log during the fixture build's run. Verified local data, emulator `127.0.0.1:34079`, all three project IDs `demo-ai-models`, both credential settings empty, site URL `http://127.0.0.1:3180` and the local-only preload. The random category reached the emulator and was deleted.
- Build, TypeScript, all 223 unit tests and all 30 frame and ranking browser checks passed after the two fixes. All 525 HTML rows matched. Cold loads were 159,836 bytes at home and 174,513 for CritPt, both below the original totals.
- Reviewed the [1.5 audit](phase-1-check.md) and its 367 views by report, with key phone and desktop pictures at full scale. The extra footer space leaves room for messages. Company counts reflect the current ranking. The fixture names both tied leaders and explains missing costs. These account for the changed layout alongside the approved sheet fade and spacing.
- Dropped the fixture label warning. At 320, 359 and 360 px the count exceeds the bar by 55, 16 and 15 px. Both versions use the ellipsis in `prototype/atlas.css:328–329`. The fixture adds a 22nd evaluation while the prototype says 21, so the audit treats the changed string as a new fault. The full count fits at 390 and opening the sheet exposed it at every tested width. The audit still exits 1 on that fixture. No check was relaxed.
