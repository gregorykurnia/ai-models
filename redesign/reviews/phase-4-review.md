# R4 · 23 Dec 2026

Phase 4's diff (`93f1d45` to `0d3cc70`), then every page beside its prototype.

## Findings

| Location | Reproduction and result | Disposition |
|---|---|---|
| `src/atlas/dock.tsx` | Below 1120 px, open the menu while a saved comparison says "Loading…". When the comparison arrives, the menu is gone. The waiting page has a bar of its own, and its menu went with it. | Fixed: the new bar opens it again. `check-saved.mjs` has a check that failed before, now passing in Chromium and WebKit. |
| `scripts/shoot.mjs`, `full-check.md` | Six pictures in 4.3b show no sheet, yet passed: "What matters" on a saved comparison (760 and 1024 px, light), and in WebKit the evaluation list (light), the filters (dark) and Emotionally Intelligent's list (both modes). The script pressed the button while the page was loading or before its scripts ran. | Fixed: it waits for both, and a sheet open on one side only is a fault, with a test. Those views were pictured again and show their sheets. |
| `tests/comparison-flows.test.ts:897` | On a busy machine, three to four category tests fail. A tab "closed" in an earlier test gives up after 5 seconds, and then writes to the test server and browser of whichever test runs by then. The site itself is right. | Fixed: a test waits for the tabs it closed. Eight copies at once pass, where seven of eight failed before. |
| `docs/approved-looks.md:16` | It still excused unstyled pages "until row 3.5 is done". | Fixed. |
| `full-check.md`, "One reproducible finding" | "One of 22 evaluations" is cut at 320 to 360 px on the made-up ranking. | Dropped, as in R1: the design cuts that line with "…", and only the made-up 22nd evaluation makes it differ. |

Nothing else was found in the redirects, the shared read of the evaluation list, the text copies or the removed code. 4.1b's four findings are fixed, each with a test.
No check was loosened. Phases 1 to 3 have no open row or finding.

## Checks

- Before the fixes: TypeScript, `validate-master.ts` and all unit tests (426 passed, the 11 that need the emulator skipped).
- After, at the end: TypeScript, all unit tests again (427 passed, 11 skipped), the build, `check-saved.mjs --only compare,options`, `check-site.mjs --only frame`.
- 14 pages at 390, 844 × 390, 1024 and 1440 px, scrolled to the end: the bar and the side list cover nothing, no page is too wide, no script errors.
- Seven old links, opened and reloaded at 390 and 1440 px, keep their page, order and filters. 18 odd ones (slashes, capitals, another site's address inside) stay on this site and end at a page or a 404.
- Looked at: every kind of page at 390 and 1440 px, light and dark, mostly its first screen. At 390 px beside the prototype. At 1440 px against the measured differences, which are the ones listed below or text and counts that come from the data.

## For your look (O1)

What the run chose where the design and the code disagreed. Say which you want changed.

| Choice | Where | Picture |
|---|---|---|
| Saved comparisons "normally" move to the newest ranks. One stays behind when a model or evaluation in it is gone. | Saved, About | [saved-list](o1/saved-list.png) |
| The Saved list says "ranked in 2 of 5" when that is certain. | Saved | [saved-list](o1/saved-list.png) |
| "Share them now" has a sentence for each thing that can go wrong: a clash, a lost category, a deleted comparison. | Saved | [share-them-now](o1/share-them-now.png) |
| "Keep in this browser" can't make a new category, because everyone sees categories. | Save sheet | [new-category](o1/new-category.png) |
| A model page opened from a link goes back to Intelligence Index, or the ranking that has most of its settings. Opened from a ranking, it goes back there. | Model page | [model-page](o1/model-page.png) |
| Each ranking shows its own cost. Compare, Saved and the full table show the Intelligence Index cost. Claude Fable 5.2 Xhigh is $2.554 in CritPt and $18.26 in the table. | Rankings, Full table | [cost-per-ranking](o1/cost-per-ranking.png) |
| A deleted comparison shows the "nothing here" page. | Saved | [deleted-comparison](o1/deleted-comparison.png) |

Two don't show on screen: the order in "No category" is kept in this browser only, and `llms.txt` points to `/table`.

**Different from the prototype:**
- Below 1120 px the footer is 60 px taller, so a short message covers no text.
- From 720 to 1119 px a sheet sits 36 px higher, centred above the bar.
- On a phone, names in a comparison with a pick start 10 px further left ([picked-row](o1/picked-row.png)).
- A model page marks the evaluations in its average with \*.
- A long list or table shows a small arrow when there is more to scroll to.
- The filter lists only companies in that ranking, with their number of models there.

**Check on your iPhone:** Safari may draw a red box round Close when a sheet opens ([safari-close](o1/safari-close.png)). The prototype does the same in the test browser.

**Page weight:** no page is over its limit. The five with an old page to compare with load 13 to 41% of what the old ones did.
