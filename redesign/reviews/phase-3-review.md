# R3 · 23 Dec 2026

## Findings

Locations refer to `e4c2ba9`, reviewed against `b093439` (R2).

| Location | Reproduction and result | Disposition |
|---|---|---|
| `src/atlas/saved-list.tsx:296`, `src/lib/saved-categories.ts:81` | Leave an unsaved edit of a comparison open, change its category in the Saved list, go back and save. Shared: the edit becomes a "(browser copy)" and the page says someone else changed it. Browser-only: the edit is shared and the version before it stays as a second comparison. The list writes past `flows`, so the open edit never hears of it. `afterAssignment` was written for this and nothing calls it. For the same reason, moving the browser's newer edit of a shared comparison makes the next open or share treat it as a clash. | 3.F5 |
| `src/lib/comparison-flows.ts:372`, `src/app/api/suitability/tasks/route.ts:188` | Delete a category, open a comparison that was in it, choose "Make it your pick". The server answers 409 "This category is no longer available", every time, and the options already show "No category". Reproduced on the emulator. | 3.F5 |
| `src/atlas/comparison-page.tsx:196` | Rename or delete a category, then open a comparison in it. Its page keeps the old name; the list shows today's. The old planner corrected both (`:604-613`). | 3.F5 |
| `src/atlas/compare.tsx:27` | Open `/compare?category=A`, choose B in the save sheet, open a model and go Back. The category is A again. Reproduced on the emulator. | 3.F6 |
| `src/atlas/use-models.ts:35` | Leave a tab open while a new evaluation is published, then choose it in Compare. The models loaded earlier don't have it, `liveMatches` throws "Missing evaluation" and the page fails. Found by reading. | 3.F6 |
| `src/atlas/saved-list.tsx:148` | Import a good backup while `/compare/data` doesn't load, or with browser storage full. The message says to check the file. | 3.F6 |
| `src/atlas/saved-list.tsx:54` | Save an edit of a shared comparison while the server is down. The list says "Only in this browser", though everyone still has the version before it. | 3.F6 |
| `src/app/atlas.css`, `src/atlas/saved-list.tsx:108` | The two WebKit failures in `phase-3-check.md`. In the first, the best match's name wraps beside the pick label, so its score sits 13 px low. In the second, a 65-letter title ends just under the bar. | 3.F6 |
| `src/lib/saved-order.ts:20` | A damaged browser order stops every move and collapse in "No category" for good, and "Try again" can't help. The old site started over, and also read a bare list of groups. | Fixed, with a test. |
| `src/lib/saved-sharing.ts:44` | An unsent browser edit that changes only which models are compared, with the same number of them, is shown as shared when the shared one is newer. The list never mentions the edit. | Fixed, with a test. Only the same version counts as the same. |
| `src/lib/saved-sharing.ts:141,166` | The share lands and removing the browser copy fails. The message says it couldn't be shared. | Fixed, with a test. |
| `src/lib/saved-categories.ts:74` | Delete a category, lose the answer, press Delete again. Nothing happens and nothing is said. | Fixed, with a test. |
| `src/app/api/suitability/tasks/route.ts:51` | Reading an old comparison fills in its models' costs. If a save lands in between, the old models are written over the new ones. Older than this redesign. | Fixed: the write needs the version just read. No test, because the gap between the two calls can't be held open from outside. |
| `src/atlas/match-rows.tsx:20` | A pick level with the best match reads "0.0 behind", and one a fraction of a cent cheaper "costs $1.00 instead of $1.00". | Fixed, with a test. |
| `src/lib/saved-sharing.ts:136` | Press "Share it now" in the list while a save of the same comparison is still on its way. It says the copy changed in another tab. | Dropped. Nothing is lost or doubled, and the list reloads with the right state. |

One old expectation changed: `saved-sharing.test.ts` took an older copy whose list line matches for a shared one. That is what hid the unsent edit above.
No other check was loosened. `site-nav.test.ts` moves an edit page to Compare, as the prototype does.

## The old planner, rule by rule

`suitability-planner.tsx` at `2fb9671`, read in full.

| Old rule | Now |
|---|---|
| Requests, time limits, reasons (`:44-164`) | `comparison-api.ts`. Every request has the limit. |
| Browser layout: bare form, damaged list (`:97-111`) | `saved-order.ts`, restored in this review |
| Summary, costs and identity for old copies, backup (`:186-238`) | `comparison-draft.ts`, `backup.ts` |
| Backup takes today's category (`:240-244`) | Gone. Import matches the category itself. |
| Loading, which copy opens, categories that are gone (`:604-733`) | `comparison-flows.ts`, by the rule for clashes. The category part is 3.F5. |
| Working data, validity, model and evaluation choice, weights (`:735-803`) | `comparison-draft.ts`, `compare.ts`, the two pickers |
| Sharing, clashes, dropped categories, 503 (`:804-877`) | `saved-sharing.ts` |
| Shared groups dropped from the browser's order (`:854-857`) | Not needed. That order counts only while a group has browser copies. |
| Import (`:878-896`) | `importBackup`. A differing copy stays beside it. |
| Save, pick, delete (`:897-967`, `:1064-1112`) | `comparison-flows.ts` |
| Merged list (`:969-979`) | `mergeSaved` |
| Categories (`:981-1062`) | `saved-categories.ts`. Moving one from the list is 3.F5. |
| Grouping, order, collapse (`:1114-1238`) | `saved-order.ts`. Without the shared order, shared groups don't collapse. |
| Filter by several categories (`:1240-1247`) | One at a time, as in the prototype. One that is gone falls back to all. |
| Notices in the address, focus after an edit (`:1248-1271`) | Gone. A save opens the comparison's own page with a message. |
| Event counters | Gone. Nothing read them. |

## Checks

- On the emulator, after the fixes: build, TypeScript, all 199 Compare, saved, comparison and suitability tests with none skipped, all 9 `check-suitability-emulator.ts` checks, and all 34 Chromium cases of `check-saved.mjs`.
- WebKit and `check-saved-compat.mjs` weren't rerun. 3.F6 runs WebKit.
- Looked at Saved (390 and 1440 px) and Compare's live ranking (1440 px) in light: nothing else wrong. Dark pictures weren't opened.
