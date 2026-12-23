# Phase 3 emulator check · 23 Dec 2026

Checked the app at `55bbb30` on redesign. Merging origin/main reported “Already up to date.” Two WebKit layout failures remain for R3. No application code changed.

## Reproduced failures

Both occurred in WebKit, light mode, and repeated on a fresh emulator. Paths are local under `redesign/shots/`.

| Page | Steps | Viewport | Result | Picture |
| --- | --- | --- | --- | --- |
| /compare | Make the first model your pick, open its ranks and go Back. | 390 × 844 | The score starts 13 px below the name. The check allows 2 px. The horizontal gap is 86 px. | `3.3/back-390-webkit.png` |
| /saved | Use a missing preview, a 65-character title and a 60-character category, filter to that category and reload. | 320 × 640 | “the first comparison clears the bar” failed. The first row ends below the top of the pinned bar. | `3.5/long-reloaded-320-webkit.png` |

## Checks

- TypeScript and the site build passed. Inside the runner, all 195 tests in `tests/{compar*,saved*,suitability*}.test.ts` passed with zero skips, including both emulator files. All nine `check-suitability-emulator.ts` checks passed.
- After `seed-saved.ts`, `shoot.mjs --only compare,saved,comparison --row 3.6` reported zero faults in 582 views. Of 252 pairs, 31 matched and 206 differed by more than 2 px. See `redesign/shots/3.6/report.json`. No visual review in this row.
- Chromium passed all 34 `check-saved.mjs` cases, including an edit arriving during deletion. With IndexedDB and the server unavailable, both save actions kept the typed text and showed no success toast.
- WebKit ran `--only compare,save,list` starting at 390 × 844. Of 23 cases, 19 passed initially. Two strict locator errors on /saved (“Other edit (browser copy)” and “Item-A”) came from repeating Chromium titles in the same database. Both passed with fresh seed data. The two failures above remained. No separate pictures for the duplicate test data.
- The site and browser guards logged no refused connections. All runs used local emulators.

## Compatibility replay

Run `node scripts/check-saved-compat.mjs <temporary-directory>` through the site runner on an empty emulator. Use the same directory for both further calls.

1. Chromium created a browser save and backup. WebKit imported it and showed the same scores in order. The frozen IndexedDB record and four legacy localStorage entries opened, edited, shared and deleted. The recorded stars, collapsed group and order survived with the recorded category supplied and layout offline. The damaged list raised a warning and stayed intact.
2. With a share held before the server, a second tab moved the same comparison. Reload showed the new order, one copy of each comparison, and the shared record in the emulator.
3. Run with `--backup` on a fresh emulator. The old pick backup opened, edited, shared and deleted. The first replay reused an ID just deleted in step 1 and timed out waiting for “Shared.” A separate emulator preserves deletion history and tests import independently.
4. Extract `git archive 2fb9671` to a temporary folder and run `npm ci` there. Offline install failed with ENOTCACHED for zod. The locked install succeeded. Copy the current site runner and its two local guard files there. Turbopack failed with “Can't resolve '@vercel/turbopack-next/internal/font/google/font'” for Geist. Adding `--webpack` to the temporary runner's build arguments succeeded. From that runner, call the redesign script by absolute path with `--old`. In separate contexts the archived app opened the new IndexedDB state and imported the new backup. Both re-exported the identical task.
