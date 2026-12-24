# Model Atlas redesign: implementation plan

**AI Build Log project:** Model Atlas Redesign

Every page in the approved Meridian design (D3), built on the `redesign` branch in this folder. `main` is production and moves only on O2.

## What the owner asked

A new look for Model Atlas: "Go D3", for every page, plus dark mode. It's the owner's own site, "mostly for browsing
rankings"; a few others may open it. Calculations, data files and what saving does stay as they are.

**Simplest design that meets it:** the same Next.js app and `src/lib` maths, with new pages drawn from the
prototype's stylesheet, server-rendered, each replacing its old one.

What goes beyond that, and the risk without it:
- **A local runner** (1.1): `.env.local` can point at the live project, so one unattended click could write to production.
- **Recordings of the old site** (1.1b): new save code would be tested against its author's reading of the old.
- **Save logic moved out of the old planner** (3.1 to 3.2b): it lives only in a screen that gets deleted.
- **A version check when saving** (3.1): one device silently replaces a newer edit from another.
- **Redirects** (4.1): shared links break.
- **One shared read of the evaluation list** (4.1): about 700 model pages could each read it from Firestore.

## Inputs

- Starting commit `2fb9671` on `main`, data captured 22 Dec 2026. **Counts here (703 ranked models, 21 evaluations, 91 personality
  models, 706 model pages) are for that commit.** After a merge from `main`, checks count from the data.
- Spec: `redesign/design-guide.md`. Reference: `redesign/prototype/`. **Where they differ, the prototype wins.**
- Next.js 16.3.7 docs: `node_modules/next/dist/docs/`. Use them, not memory.

## Before the run

- [x] Claude, in chat: `git switch -c redesign`. The first commit adds `vercel.json` with `{"git":{"deploymentEnabled":{"redesign":false}}}`, so Vercel never builds the branch. The next holds the guide, prototype, plan and both reviews. `git push -u origin redesign`, and `git status` is clean.
- [x] Owner: look at the finished pages on the [design page](https://claude.ai/artifact/PzQMezZ8AoA5vLjzZbtVLj) and say what to change. You picked D3 from the ranking and model pages; the others and dark mode came later. "Go", 23 Dec 2026, no changes.

## Rules for every task

1. **Branch.** `git branch --show-current` prints `redesign` before the first edit and before every commit. Commit and push there, never to `main`.
2. **No live data.** Start the app only through the runner from 1.1. Never run `npm run dev`, `npm start`,
   `publish:data` or `refresh:saved-tasks`, and never open `.env.local`. The CLAUDE.md publish rule doesn't apply on this
   branch: whoever refreshed the data on `main` has already published it.
3. **Build from the prototype:** the named part of `prototype/atlas.js` and its rules in `atlas.css`. Take no layout, class names or wording from the old screens.
4. **Numbers come from the data.** The prototype has "21 evaluations", "nine" and "22 Dec 2026" typed in. Derive them.
   Calculate and sort on the source's raw values and round once, when showing.
5. **Browser code imports only `src/lib` modules that don't import `data/`.** Today `model-speed.ts` pulls 440 KB into the browser.
6. A design question the prototype doesn't answer gets the closest existing piece of the design and a `DECISION:` line.
7. Each row's brief has the same number; its italic line is for the owner. "Testing" says which checks a task runs and what **Pictures** means.

**Data refreshes** land on `main` from a separate clone, never in this folder while autorun works. Each
check row (1.5, 2.5, 3.6, 4.3a) starts with `git fetch origin` and `git merge origin/main`. On a conflict, `data/`, `docs/` and import scripts take
`main`'s side; in `src/lib`, keep both sides' changes. A file deleted here stays deleted, and new content in it (About's text, a model set) moves to its new home.

## Architecture

### Addresses

- **Ranking:** `/` for Intelligence Index, `/leaderboards/<slug>` for the rest, as today. `/leaderboards/intelligence-index` still opens, with `/` as its canonical address.
- **Model** (new): `/models/<name-and-setting>`, such as `/models/claude-opus-5-6-max`.
- **Personality:** `/personality` (Expressiveness), `/personality/<style or trait key>`. Was `/personality?index=…&trait=…`.
- **Compare:** `/compare`. Was `/suitability`.
- **Saved:** `/saved`, `/saved/<id>`, `/saved/<id>/edit`. Was `/suitability/saved`, `/suitability/<id>`, the same with `?edit=1`.
- **Full table:** `/table`, `/table/personality`, `/table/<evaluation slug>`, `/table/<trait key>`. Was `/` with `mq`, `mp`, `ms`…
- **Unchanged:** `/workflows`, `/workflows/<slug>`, `/about/data`, `/llms*`.

**Filters in the address**, with today's names where they exist: `q`, `provider` (repeated), `starred=1`, `show` (rows
shown), `sort`, `direction`. Cheapest first is `sort=cost_usd`; Personality's flipped order is `sort=least`.
Saved uses `q` and `category` (an id, or `__uncategorized__`).

New redirects are temporary (307): browsers remember permanent ones, and the old site would break after a rollback.

**Unknown addresses answer 404.** Next.js sends 200 once a page starts streaming, so each page calls `notFound()` before any
`Suspense` (docs: `loading.md`, "Status Codes"). Only Personality and Workflows use `dynamicParams = false`: a new evaluation is published after the deploy that
adds it, so rankings must accept slugs the build didn't know. If a cold unknown address still answers 200, that segment goes without `loading.tsx`.

### Files

`src/app/atlas.css` is the prototype's stylesheet, same class names. New components go in
`src/atlas/`, and pure logic in `src/lib/` with a test. `src/components/` is old code only, gone after 3.5.

Every page returns `<Page dock={…}>` from `src/atlas/frame.tsx`; `old-page.tsx` holds the ones not rebuilt yet. A waiting
page is a one-line `loading.tsx` that exports `src/atlas/waiting.tsx`. There is none at the top of `app/`: with it, `/leaderboards/nope` answered 200.

### Data flow

- **Every page here is static with `revalidate = 300`**, and so is the `/compare/data` route (route handlers aren't cached unless told to be).
- **Rankings:** the server passes only that evaluation's rows: rank, score, cost, name, setting, company, identity key, slug. The HTML holds
  the first 25; filters run in the browser. A borrowed cost needs the other evaluation's entries, which `getEvaluationDataset` doesn't return: read them with `getEntries`.
- **Reading the address:** `useSearchParams` removes everything up to the nearest `Suspense` from static HTML (docs:
  `use-search-params.md`, "Prerendering"), so the fallback is the same list, unfiltered. A small script in the head marks a
  filtered address, and waiting rows show until the filter is applied.
- **Model pages:** built on first visit (`generateStaticParams` returns `[]`), fully server-rendered.
- **A failed read throws**, so a refresh keeps the page it has. A first visit then gets `src/pages/500.tsx`: Next takes that
  page only from the Pages Router (`global-error.tsx` isn't used for it), so `src/pages` stays.
- **Links in lists use `prefetch={false}`**, or showing 347 rows would build 347 model pages.
- **Compare** carries only the evaluation list. The planner data (`buildPlannerData`, unchanged) loads once from `/compare/data`.
- **Saved** loads in the browser as today, to merge in browser-only copies.
- **Within a tab,** a small module store keeps the last ranking (for Back and "Other settings"), the unsaved
  comparison, and each saved comparison's order. A reload clears it.

### Styling and fonts

Plain CSS, one file, `light-dark()` pairs. Hanken Grotesk through `next/font/google`, variable weight. The app follows the
device's mode; the prototype's `&theme=` and `&state=` are for review only. Tailwind goes in 1.3b, so
**old pages look broken on the branch until their row replaces them**. Nothing deploys from it.

### What's deleted when

An old browser check goes in the row that takes over what it checked.

- **1.3b:** `globals.css`, `postcss.config.mjs`, Tailwind packages, `app-shell.tsx`, Geist.
- **1.4:** `leaderboard.tsx`, `master-leaderboard.tsx`, `home.module.css`, `@tanstack/react-table`; the `check-master`, `check-swe-atlas-qna` and `check-omniscience-business` browser scripts.
- **2.2:** `personality-leaderboard.tsx`, `ui/drawer.tsx`, `check-personality-browser.mjs`.
- **2.3:** `check-evaluation-browser.mjs`.
- **2.4:** `workflow-view.tsx`, `workflow-anchor.tsx`, `check-workflows-browser.mjs`.
- **3.5:** `suitability-planner.tsx`, its CSS, `suitability-comparison.tsx`, the rest of `src/components/ui/` (`primitives.tsx` needs the sticky headers until then), `src/app/suitability/`, `suitability-analytics.ts` and its test.
- **3.6:** `check-suitability-browser.mjs`, `check-browser-task-fallback.mjs`.
- **4.2:** old design documents, `record-old-site.mjs`, unused exports, the browser half of `check-new-models-browser.mjs`.

### Where the design and the code disagree

The defaults, shown to the owner again at O1:

- **Shared comparisons "move to the newest ranks after each data update".** A refresh leaves one behind when a model or evaluation in it is gone (`saved-task-refresh.ts:53-68`). Add "normally" in Saved and About.
- **"Ranked in 2 of 5" in the Saved list.** The server's list has no such count. Work it out on read, when it's certain (3.2a).
- **Order and collapse in "No category".** Firestore refuses that group's reserved name (`__uncategorized__`), so today it fails and rolls back. Keep them in this browser.
- **"Share them now".** A copy can clash, lose its category, or belong to a deleted comparison. The strip has a sentence for each.
- **"New category…" with "Keep in this browser".** Everyone sees new categories. Ask for an existing one, or saving for everyone.
- **A model page's "Back to…" and "Other settings in…".** A server page can't know the last ranking. It uses Intelligence Index, or the evaluation ranking most of its settings, until the tab's memory takes over.
- **Cost per ranking.** Live pages show the Index cost everywhere but Terminal-Bench 4.1. Each ranking gets its own; Compare, Saved and `/table` keep the Index cost.
- **A deleted comparison** shows the page-not-found content with status 200, as today: only the browser can tell.
- **`llms.txt`** calls `/` the master leaderboard. That link and label point to `/table`.

## Phase 1: Safe ground and the rankings

| Phase | Task | Pick | Why | Done |
|---|---|---|---|---|
| 1.1 | **Safe local runner, rules** [no look] | Opus 5.6 High | Risky rotation: guards production | 23 Dec 2026 |
| 1.1b | **Record the old site: fixtures and page weights** [no look] | GPT-6.3 Astra Medium | Runs and records; tries the runner in Codex | 23 Dec 2026 |
| 1.2 | **Names, costs, scores and ranking maths** [no look] | GPT-6.3 Astra Medium | Pure code with tests | 23 Dec 2026 |
| 1.3a | **Tool that pictures and audits a page beside its prototype** [no look] | Opus 5.6 High | Split from 1.3b, same pick | 23 Dec 2026 |
| 1.3b | **Stylesheet, frame, sheets, waiting and error pages** [look] | Opus 5.6 High | Component library | 23 Dec 2026 |
| 1.4 | **The 21 rankings and the home page** [look] | Opus 5.6 High | Screen rotation | 23 Dec 2026 |
| 1.5 | **Phase 1 check run** [no look] | GPT-6.3 Astra Medium | End-to-end run | 23 Dec 2026 |
| R1 | **Phase 1 review** | GPT-6.3 Astra High | Mostly Claude-built | 23 Dec 2026 |
| 1.F1 | **Keep ranking scores and costs on the same source row** [look] In `src/lib/ranking-data.ts` and `evaluation-costs.ts`, use the rows retained by `aggregateMaster` and exclude blank model names from rankings and counts. Done when tests in `tests/ranking-data.test.ts` and `tests/evaluation-costs.test.ts` cover R1's blank name and duplicate in both orders, including a missing retained cost and a shared cost, and `check-site.mjs --only ranking` still matches all 525 rows. | Opus 5.6 High | Ranking data and prices | 23 Dec 2026 |
| 1.F2 | **Protect existing stars when a read fails** [look] In `src/atlas/star.tsx` and `src/lib/model-favorites.ts`, distinguish an unreadable list from an empty one before writing. Done when `scripts/check-site.mjs --only ranking` proves a thrown read or damaged record leaves storage untouched and shows the failure message, then a retry after recovery preserves the old stars and adds the new one once after reload. | Opus 5.6 High | Risk of losing saved stars | 23 Dec 2026 |
| O0 | *owner*, optional: `npm run preview`, and open the rankings on your phone. The run doesn't wait. What you say becomes rows | — | — | |

### Brief 1.1: Safe local runner, rules

*Nothing the rebuild runs can touch the live site or your saved comparisons.*

**Files:** `scripts/site.mjs`, `scripts/local-only.cjs`, `scripts/seed-ranks.ts`, `scripts/browser.mjs`, `package.json`, `AGENTS.md`, `CLAUDE.md`,
`docs/approved-looks.md`, `.gitignore` (`redesign/shots/`).

**Read:** `scripts/check-suitability-emulator.ts`, `scripts/publish-firestore.ts`, `src/lib/admin.ts`, `src/lib/data.ts`; Next docs
`environment-variables.md`, "Environment Variable Load Order".

**Runner** (`npm run preview`, and `npm run site -- --run "<command>"`, which starts everything, runs the command and stops it all):
- Starts the Firestore emulator on a free local port: `java -jar ~/.cache/firebase/emulators/cloud-firestore-emulator-v1.22.0.jar`
  with `firestore.rules` (`npx firebase-tools` is the fallback).
- Sets these in the process, which wins over `.env.local`: `DATA_SOURCE=local`, `FIRESTORE_EMULATOR_HOST=<local>`,
  `FIREBASE_PROJECT_ID=demo-ai-models`, `FIREBASE_SERVICE_ACCOUNT_JSON=""`, `GOOGLE_APPLICATION_CREDENTIALS=""`, and
  `VERCEL_PROJECT_PRODUCTION_URL=http://127.0.0.1:3180` (the text copies and sitemap otherwise link to the live site).
- `--firestore` reads the pages from the emulator (`DATA_SOURCE=firestore`). `seed-ranks.ts` first fills it with complete published snapshots and one retired evaluation, through `publish()` from
  `publish-firestore.ts`, never the npm script.
- Refuses to start or seed unless the emulator is on this machine and the project ID starts with `demo-`.
- Runs `next build`, then `next start` (`node node_modules/next/dist/bin/next`, port 3180) with `local-only.cjs`
  preloaded through `NODE_OPTIONS`. It refuses and logs any connection that leaves this
  machine, for `net`, `tls`, `http2`, `fetch` and child processes. The build isn't guarded: it downloads the font.
- Then proves where saves go: creates a category with a random name through the app, finds it in the emulator directly, deletes it. If that fails, it stops.
- `browser.mjs` opens every test browser, and blocks and reports requests that leave this machine.
- `npm run preview` also answers on the local network, for the owner's phone. From 3.4a on it loads the sample comparisons.
- Stops only the PIDs it started.

**Also:** add `playwright` 1.65.1 (its browsers are installed) and `axe-core` as dev packages. Rewrite the "UI/Visual Consistency Rule" in `AGENTS.md`:
the design is `redesign/design-guide.md` and `redesign/prototype/`, never the old screens. `docs/approved-looks.md` lists this design's
intended looks instead: the dot's distance, the open dot and "behind" number, the pinned leader (no company from 720 to 1359 px), long company names cut with "…", the fade on a wide
table, the dash, the phone bar over content. `CLAUDE.md` gets a "Redesign in progress" section with Rules 1 and 2.

**Done when:**
- The branch is as "Before the run" says, and `main` hasn't moved.
- With `.env.local` untouched, the random-category proof passes in both modes, and stops the runner when the app starts without the emulator address (test).
- A remote emulator address and a project ID without `demo-` are refused before any write (test).
- `check-suitability-emulator.ts` passes against the runner's emulator.
- `example.com` is refused through `fetch`, `https`, `http2`, a child process and the test browser, and `127.0.0.1` allowed (test). A normal run logs no refusals.
- With the emulator stopped, a save fails with 503 and nothing left this machine.
- After `--run` ends, or fails halfway, both ports are free.
- `grep -n "existing design" AGENTS.md` finds nothing.

### Brief 1.1b: Record the old site

*The old site's saves and page sizes are recorded, to test the new one against the real thing.*

**Files:** `tests/fixtures/old-site/`, `redesign/page-weight.md`, `scripts/record-old-site.mjs`.

**Read:** `suitability-planner.tsx:897-967`, `browser-suitability-tasks.ts`, `suitability-layout.ts`, `model-favorites.ts`.

**Do:** on the runner, drive the **old screens** in a browser and make five comparisons. For each, record what the form held and the downloaded backup, plus:

- **Four shared ones** (equal weights; uneven weights; with a pick; edited after a change of evaluations): the body the page sent, and the browser record read while the request is held back. It's gone once the request is answered.
- **One kept in this browser:** no request, and the record stays.

Also record the stars, the browser's order and collapse, an older localStorage list (built with `browser-suitability-tasks.ts`; the old site no longer writes it) and a damaged one.

**Done when:**
- Every fixture came from the running site, except the localStorage lists, and the script is committed.
- Each comparison passes `savedComparisonSchema`, with the evidence listed above.
- `redesign/page-weight.md` holds, for a cold load of today's `/`, `/leaderboards/critpt`, `/leaderboards/intelligence-index`, `/personality` and `/suitability`: compressed page, JavaScript, data fetched, total.
- The runner started, ran and stopped cleanly in this Codex session.

### Brief 1.2: Names, costs, scores and ranking maths

*The prototype's short names, costs and gaps become tested code that copes with new models.*

**Files:** new `src/lib/model-names.ts`, `evaluation-costs.ts`, `score-format.ts`, `rankings.ts`, `catalogue.ts`, each with a test in `tests/`.

**Read:** `prototype/atlas.js`, "how values read", `terms`, `finds` and `ranking.fill`; `directions/d3-meridian/make-data.mjs`;
`src/lib/master.ts`; `evaluation-display.ts`.

- **Short name:** the last bracket becomes the setting. Drop "Adaptive Reasoning", "Default Fallback" and the word "Effort"; capitalise the effort;
  keep a named fallback ("Max, Opus 4.8 fallback"), "Non-reasoning", dates and versions. `Reasoning` stays when it's the only word.
- **Collision:** if two models come out the same, both show their full bracket text and their addresses are made from it. The plain address opens the
  best-ranked. If two addresses still match, add the company.
- **Slug:** name plus setting, lower case, "+" as "plus" ("Command A" and "Command A+" both exist).
- **Costs:** own cost; Briefcase's for its three sub-scores; Omniscience Index's for Omniscience Business; the Intelligence Index cost where an
  evaluation has none (SWE-Atlas QnA). One source per ranking, never mixed. Three decimals when over a fifth are under a cent. Zero reads "Free".
- **Scores:** a percentage evaluation whose top score is 1 or less is stored as fractions: multiply by 100. Elo is whole; the rest one decimal. Gaps use the scores as shown.
- **Search:** commas split names; every word of a name must match name, setting or full name. **If the whole text equals a model's
  full name, only that model matches.** Old links carry full names with commas.
- **Catalogue:** ranked models plus the personality-only ones, keyed by `masterIdentityKey`, so existing stars still match.

**Done when:**
- A one-off script compares all 4,885 ranking rows at `2fb9671` with `prototype/data.js`: rank, short name, setting, score text, cost, decimals. Expected: three scores differ, because `data.js` is rounded
  (GLM-5.4 Low on AutomationBench-AA is 48.3% from the source, 48.4% in the prototype). Any other is explained in the commit body.
- On the bundled data, every name-and-setting pair and every slug is unique (test).
- Name tests: a collision between two companies and one within a company, "+", two brackets, a lower-case effort, a named fallback, no bracket.
- Ranking tests: no costs, all costs zero, one model, all tied, fewer than 25 models, a tie across 25th and 26th, a filter that hides the leader.
- Search tests: one model from its full name with commas, several from `sol, haiku`.
- No new file the browser will load imports from `data/`.

### Brief 1.3a: Picture and audit tool

*A tool puts each new page beside the design you approved and flags what's off.*

**Files:** `scripts/shoot.mjs`, `tests/fixtures/shoot/`.

- Saves a page and its prototype twin side by side, same width and mode, in `redesign/shots/<row>/`. Takes `--only`, `--webkit` and a state. The prototype
  asks Google for its font: answer with the app's own font file.
- Audits each page: text wider than its box, controls covered by something, text under 13 px, console errors, and axe.
- `--weight` measures a cold load the way `page-weight.md` does.

**Done when:**
- The prototype against itself shows no difference, with the right font, at all widths.
- The audit catches each planted fault in a fixture page: cut text, a covered button, 12 px text, a console error, low contrast.

### Brief 1.3b: Stylesheet, frame, sheets, waiting and error pages

*The red line, header, menu, footer and phone bar appear, in light and dark.*

**Files:** `src/app/atlas.css`, `layout.tsx`, `loading.tsx`, `error.tsx`, `not-found.tsx`; `src/atlas/` `frame.tsx`, `icons.tsx`,
`sheet.tsx`, `dock.tsx`, `toast.tsx`, `page-focus.tsx`.

**Read:** guide "The idea", "Rules that hold everywhere"; prototype `index.html`, `atlas.css`, and in `atlas.js` "pieces", `B.menu`, `dock`, `lost`, `down`.
Next docs `error.md` (the prop is `retry`), `font.md`, `not-found.md`.

- Copy `atlas.css` over. Change only the font variable and what the build needs.
- Page titles read "Name – Model Atlas". Set the browser bar's colour for both modes. Keep the icon and the `text/markdown` alternate.
- One sheet component on `<dialog>`. Links to pages not built yet may open unstyled pages.

**Done when:**
- **Pictures** show the red line starting under the logo and running to the end of the content, and the header links or phone bar as in the prototype.
- From 960 px the header has six links. The menu, on the phone bar until 1120 px, has seven with Full table. Both mark the current one.
- A sheet closes on Escape, its button and a click outside, gives focus back, holds the keyboard inside, and never opens over another.
- The waiting page shows the line, the red dot and grey rows. It holds still under reduced motion.
- The error page says the page didn't load. "Try again" loads it once the cause is gone.
- An unknown address shows "There's nothing here" with status 404.
- Scrolled to the end at 390 px, 1024 px, and turned (844 × 390): the last line and footer clear the phone bar, and a toast covers neither.
- The menu fits its longest name on one or two lines at 320 px.
- After a page change, focus is on the title. Tab order is header, content, footer, phone bar.
- `tailwind`, `Geist` and `globals.css` appear nowhere in `src` or `package.json`.

### Brief 1.4: The 21 rankings and the home page

*The site opens on the Intelligence Index, and all 21 rankings have the new look and their own costs.*

**Files:** `src/app/page.tsx`, `leaderboards/[evaluationSlug]/page.tsx`; `src/atlas/` `row.tsx`, `ranking.tsx`, `ranking-tools.tsx`,
`side-list.tsx`, `star.tsx`, `use-filters.ts`; `scripts/check-site.mjs` with this page's flows.

**Read:** guide "Pages" (Ranking), "Where today's features went"; prototype `row`, `tools`, `cap`, "rankings", `B.filters`, and `A.star` to `A.more`.

- `row.tsx` and `use-filters.ts` are shared with Personality, Compare and Workflows.
- Stars go through `model-favorites.ts` unchanged. A star that can't be saved shows a message.
- "Open as a full table" links to `/table/<slug>`, which arrives in 2.3.

**Done when:**
- With scripts off, `/` and `/leaderboards/critpt` show 25 rows with rank, name, score and cost.
- **Pictures** cover Intelligence Index; Presentation Elo; SWE-Atlas QnA; AA-Omniscience Accuracy (costs under a cent); CritPt (602 models); and a fixture of 12 models with two tied for first, no costs, and one full-bracket name.
- In them, names share one left edge, the leader's dot sits on the red line, and later dots move right. A dot opens, with a number, only when its model is further behind than the 25th; one tied with it stays solid.
- From 1360 px companies share a column. Below, they sit under the name.
- Longest and shortest names clear the score at 320 px and 1440 px. The side list and its sheet fit the longest evaluation name.
- At 960, 1024 and 1119 px the evaluation sheet, search and filters work from the phone bar.
- Cheapest first: "Free" first, dashes last under one note, no slope. The left number is still the rank.
- A filtered list keeps true distances and pins the leader "for reference". No match shows the empty message and a way back.
- Search, company, starred, order and rows shown are in the address and survive a reload.
- A filtered link, opened fresh or inside the site, and a reload never show an unfiltered row: pictures every 50 ms on a slowed processor.
- Open the 60th row's model, press Back: the same row is in view, with no jump between. (The model page may be the not-found page until 2.1.)
- A star recorded on the old site (1.1b) shows as starred. One set here shows in another ranking and after a reload.
- Omniscience Business and SWE-Atlas QnA say whose cost they show, in the prototype's words. The Briefcase sub-scores don't: it's the same run.
- Showing all 602 rows of CritPt requests no model page.
- `/` and `/leaderboards/critpt` are no heavier than today's `/leaderboards/intelligence-index` and `/leaderboards/critpt`.
- `/leaderboards/terminal-bench-4-0?q=opus` still lands on 4.1 with the search. A cold `/leaderboards/nope` answers 404 with the not-found page.

### Brief 1.5: Phase 1 check run

*A machine compares every ranking with the data before anyone reviews the look.*

A check run ("Testing") of `check-site.mjs`, `shoot.mjs --only frame,ranking`, all unit tests and `tsc`, into `phase-1-check.md`.

**Done when:**
- For every evaluation, the 25 rows in the HTML equal the data: rank, name, score, cost.
- The merge commit is on `redesign`, or the file says `main` hadn't moved.

### Brief R1: Phase 1 review

Review the diff from `2fb9671` before reading commit messages. Take `phase-1-check.md` first. Fix what's quick; the rest become rows
`1.F1`, `1.F2`… under R1. A fix row names the failing check, its Done when, and `[look]` if the fix can be seen. A check that was loosened to pass is a finding.

**Done when:**
- Every failure and finding is fixed and its check rerun and passing, or has a row, or is dropped with a reason.
- Three ranking costs were worked out by hand: an own and a shared one from `data/leaderboards.json` (the shared one from the evaluation it borrows from), and an Index one from `data/intelligence-index-costs.json`.
- The runner's environment was read on the running process.
- Phase 1's coverage lines are ticked, except any with an open fix row.

## Phase 2: Models, Personality, Full table, Workflows, About

| Phase | Task | Pick | Why | Done |
|---|---|---|---|---|
| 2.1 | **Model pages** [look] | GPT-6.3 Astra High | Screen rotation | 23 Dec 2026 |
| 2.2 | **Personality: 8 styles, 30 traits** [look] | Opus 5.6 High | Screen rotation | 23 Dec 2026 |
| 2.3 | **Full table and export** [look] | GPT-6.3 Astra High | Screen rotation | 23 Dec 2026 |
| 2.4 | **Workflows and About the data** [look] | Opus 5.6 High | Screen rotation | 23 Dec 2026 |
| 2.5 | **Phase 2 check run, everything so far** [no look] | GPT-6.3 Astra Medium | End-to-end run | 23 Dec 2026 |
| R2 | **Phase 2 review** | Opus 5.6 High | Mostly GPT-built | 23 Dec 2026 |
| 2.F1 | **Keep a good model page when a data refresh fails** [look] In `src/app/models/[slug]/page.tsx`, a failed read is returned as the "didn't load" page, so the 5-minute refresh saves it over the good page with status 200. Throw instead, as `/table` does, and give a first visit that fails the same words and "Try again" another way (Next prerenders `global-error.tsx` as its 500 page). Done when, with `--firestore`, a check in `check-site.mjs --only model` shows that a page already built keeps its content through a refresh with an unpublished snapshot (R2's probe waited out the 300 s; run it beside the other checks), a first visit then answers 500 with the styled page, and both load once the pointer is back. | Opus 5.6 Medium | Difficult isolated bug | 23 Dec 2026 |

### Brief 2.1: Model pages

*Tap any model to see its cost, speed, places, other settings and how it writes.*

**Files:** `src/app/models/[slug]/page.tsx`, `src/atlas/model-page.tsx`, `other-settings.tsx`, `back-link.tsx`, `tab-memory.ts`.

**Read:** guide "Pages" (Model); prototype "one model"; "Addresses" above; Next docs `generate-static-params.md`, "All paths at runtime".

- Share beaten, not raw rank, places the dot. Ties don't count as beaten.
- No Index cost: show the cost of the evaluation with the most costs, and name it.
- "Other settings" gets its data for every evaluation those settings appear in, so it can follow the last ranking without a request.

**Done when:**
- With scripts off, `/models/claude-opus-5-6-max` shows its facts, every rank, and 8 styles.
- **Pictures:** Claude Opus 5.6 Max; a model ranked in one evaluation; one with no cost anywhere; a personality-only model ("Not ranked in any evaluation yet"); the longest name.
- From 1120 px the facts sit in the right column. Below, order is facts, places, other settings.
- "Show all 30 traits" opens and closes without moving the page.
- Coming from Terminal-Bench, "Back" and "Other settings" say Terminal-Bench. On a fresh load they name the default.
- Every model in the catalogue answers 200 at its own address, and the page names that model, setting and company (script, no pictures).
- On a cold server, `/models/nope` answers 404 with the not-found page.
- Starring here shows in the ranking, and in a second open tab.
- With `--firestore`, point an evaluation at a snapshot that isn't published and open a model page not built yet: the error page shows. Point it back, and "Try again" loads the page.

### Brief 2.2: Personality

*The same ranking, by how a model writes.*

**Files:** `src/app/personality/page.tsx`, `[key]/page.tsx`, `src/atlas/personality.tsx`; `src/lib/personality.ts`, `tests/personality.test.ts`.

**Read:** guide "Pages" (Personality); prototype "personality: 8 styles, 30 traits".

- Reuse 1.4's row, tools and filters. Order on the raw value. Ranks are places by the number shown, with ties sharing one.
- Slop has one trait, so its style and trait are one page, showing the trait. The source ranks the style separately, so its percentile in the table can differ by a few points.
- Slop and Sycophantic start with the least. Tests of today's `?index=` addresses move to 4.1. Data tests stay.

**Done when:**
- With scripts off, `/personality` shows Expressiveness and 25 models. Each style and trait answers 200 and its page names it; an unknown key answers 404.
- **Pictures:** one style, one trait, Slop and Sycophantic.
- The side list opens the current style's traits, with the red dot on the current one. Its sheet works at 1024 px.
- The sentence under the title names the right leader in both orders, and says less is better only for Slop and Sycophantic.
- Search, company, starred and order work and stay in the address, with no unfiltered row shown first. Back from a model returns to the same style and row.
- A star set on a ranking shows here, "Starred" lists only it, and removing it here empties the list.
- The longest trait name and its sentence fit at 320 px. `/personality` is no heavier than today's.

### Brief 2.3: Full table and export

*Today's big table: every rank, all styles, or everything on one evaluation, with a CSV.*

**Files:** `src/app/table/page.tsx`, `[view]/page.tsx`, `src/atlas/table.tsx`, `src/lib/table-columns.ts`, `src/lib/table-csv.ts`, tests.

**Read:** guide "Pages" (Full table); prototype "full table", `B.what`; `master.ts`, `masterLeaderboardCsv`; `model-speed.ts`; `import-aa-evaluations.ts:219-224`.

- Evaluation views name columns as today's `sort` values do (`cost_usd`, `time_per_task`, `release_date_label`…), so old links carry over. `/table` uses `average`, `cost_usd`, `time_per_task`, `first_answer`, `model` and evaluation slugs.
- `/table` keeps the Index cost. `/table/<evaluation>` shows that evaluation's own.
- Scoring reads "Independent" for "Independently scored", "Estimate" for any estimate, a dash when missing. The prototype calls every label "Independent".
- The 95% interval sorts by its upper number, not as text.
- The CSV holds every row that passes the filters, shown or not.

**Done when:**
- With scripts off, `/table` shows 50 rows with the average rank first.
- For the ranks view, the CSV equals `masterLeaderboardCsv`'s output on the same rows (test), under the same file name. Other views export their own columns.
- For every evaluation, the complete list by cost, time and first answer, both ways, follows the raw values with dashes last (from `check-evaluation-browser.mjs`).
- Tests, for table and CSV: estimated, independent and missing scoring; intervals with a negative number and with two and three digits.
- **Pictures:** all four kinds of view.
- Scrolled fully right and down at 390 px and 1440 px, names and headings stay, nothing overlaps, and the fade is gone at the end.
- A heading sorts, a second tap reverses, and the sideways position holds. Back from a model returns to all three.
- The longest model name, company and evaluation title fit at 320 px and 1440 px.
- A filtered link never shows an unfiltered row first. A cold `/table/nope` answers 404.
- A test shows no trait key equals an evaluation slug or `personality`.
- `/table` is no heavier than today's `/`.

### Brief 2.4: Workflows and About the data

*Each step's pick with its reasons one tap away, and a shorter page on what the numbers mean.*

**Files:** `src/app/workflows/page.tsx`, `[slug]/page.tsx`, `about/data/page.tsx`; `src/atlas/workflow.tsx`, `why-sheet.tsx`, `scroll-spy.ts`;
`tests/workflows.test.ts`, `tests/personality.test.ts:28-32`.

**Read:** guide "Pages" (Workflows, About); prototype "workflows", "about the data", `B.why`; `make-more.mts` (which `src/lib/workflows.ts` functions give each number).

- Picks, runners-up and notes come from `stepPicks`, `rankStep` and `stepNotes`, unchanged.
- Keep `#step-<id>` (the prototype numbers them by position), `#workflow-models` and the 404 for a malformed address in `src/proxy.ts`.
- About's one hand-written sentence, what the last copy added, is a constant at the top of the file; `docs/DATA_DICTIONARY.md` says to update it on each refresh.

**Done when:**
- With scripts off, a workflow page shows every step, pick, runner-up and note.
- For every step, pick, runners-up and the opened longer list equal `stepPicks` and `rankStep`, and both tables in the "why" sheet equal the data (test).
- **Pictures:** the list, `/workflows/sales-proposal`, its "why" sheet and About.
- `workflows.test.ts` keeps its data tests. Its markup tests move to the new page and still cover: no steps, no pick, one runner-up, a skipped evaluation, and a model list with a duplicate and a stale name.
- The longest step title, goal and note in the three workflows fit at 320 px. Back from a model returns to its step.
- `/workflows/sales-proposal#step-3a` opens on that step. The side list follows the scroll. Steps and About's sections open from the phone bar at 1024 px.
- `/workflows/%ZZ`, `/workflows/%FF` and `/workflows/nope` answer 404. A valid address with an encoded letter opens.

### Brief 2.5: Phase 2 check run

*The same machine check, on every page so far.*

A check run of all of `check-site.mjs` and `shoot.mjs --only model,personality,table,workflows,about`, into `phase-2-check.md`.

**Done when:**
- 40 model pages, spread across the list, show the same ranks as the rankings.
- A script follows the imports of every `"use client"` file in `src/atlas` and finds none that reaches `data/`.
- Showing every row of the rankings, table and Personality, opening a workflow, and opening "Other settings" requests no model page.
- One pass in WebKit at 390 px (the engine iPhones use) covers every page so far: colours in both modes, sheets, and the table's fixed names and headings.

### Brief R2: Phase 2 review

As R1, on Phase 2's diff, with `phase-2-check.md` first.

**Done when:**
- R1's first and last lines hold for Phase 2.
- One workflow step, one average rank and one share beaten were worked out by hand and match.

## Phase 3: Compare and Saved

| Phase | Task | Pick | Why | Done |
|---|---|---|---|---|
| 3.1 | **Logic for saving, opening and deleting one comparison** [no look] | Opus 5.6 High | Hardest risky code: saved data, two stores | 23 Dec 2026 |
| 3.2a | **Logic for sharing browser copies and importing backups** [no look] | GPT-6.3 Astra Medium | Risky rotation | 23 Dec 2026 |
| 3.2b | **Logic for order, collapse and categories** [no look] | GPT-6.3 Astra Medium | Split from 3.2a, same pick | 23 Dec 2026 |
| 3.3 | **Compare page** [look] | GPT-6.3 Astra High | Screen rotation | 23 Dec 2026 |
| 3.4a | **Save sheet, one saved comparison and its edit page** [look] | Opus 5.6 High | Screen rotation; writes saved data | 23 Dec 2026 |
| 3.4b | **Its options, delete question and every message** [look] | Opus 5.6 High | Split from 3.4a, same pick | 23 Dec 2026 |
| 3.4c | **Crossed review of the save code** [no look] | GPT-6.3 Astra High | Opus built 3.1, 3.4a and 3.4b, and does R3 | 23 Dec 2026 |
| 3.F1 | **Protect unseen shared edits after reload and restore** [look] Follow the reload decision in `redesign/reviews/phase-3-save-review.md`. Cover `comparison-flows.ts`, `saved-sharing.ts` and the saved page. Done when tests of reload, offline open, restored backup and same-time different titles keep both edits through open, save, share one, share all and retry. Genuine leftovers still clear. On the emulator the existing clash strip opens the other version. | Opus 5.6 High | Two stores, risk of overwriting work | 23 Dec 2026 |
| 3.F2 | **Avoid a duplicate when a tab closes after saving** [no look] In `comparison-flows.ts` and browser storage, handle a different local edit already under the original id. Done when an emulator test closes the saving tab after POST commits but before its reply, then reopens and retries. Each edit in 3.F2 of `redesign/reviews/phase-3-save-review.md` survives exactly once, also when the reply is lost or cleanup fails. | Opus 5.6 High | Crash recovery across two stores | 23 Dec 2026 |
| 3.F3 | **Delete only the versions shown** [look] In `comparison-flows.ts`, `browser-suitability-tasks.ts` and the delete question, protect an unseen browser edit even if older and detect changes during deletion. Done when both 3.F3 cases in `redesign/reviews/phase-3-save-review.md` pass on the emulator. The other edit opens after reload, the message says what remains, and repeating a confirmed delete stays safe. | Opus 5.6 High | Risk of deleting unseen work | 23 Dec 2026 |
| 3.F4 | **Keep late category replies with the action that asked** [no look] In `saved-memory.ts`, `save-sheet.tsx` and the comparison flows, cover category lookup and creation while saving. Done when tests delay those requests as in 3.F4 of `redesign/reviews/phase-3-save-review.md`. Share followed by Delete leaves nothing published after reload, a new draft keeps its own category, and retry never creates two categories. | Opus 5.6 High | Overlapping writes and deletion | 23 Dec 2026 |
| 3.5 | **Saved list** [look] | GPT-6.3 Astra High | Screen rotation | 23 Dec 2026 |
| 3.6 | **Phase 3 check run on the emulator** [no look] | GPT-6.3 Astra Medium | End-to-end run | 23 Dec 2026 |
| R3 | **Phase 3 review** | Opus 5.6 High | Mostly GPT-built | 23 Dec 2026 |
| 3.F5 | **Category changes reach the comparison's page and an open edit** [look] First three findings of `redesign/reviews/phase-3-review.md`. In `saved-list.tsx`, `saved-categories.ts`, `comparison-flows.ts` and `comparison-page.tsx`, make a move from the Saved list go through the flows and carry it into an open edit, only when no one else's change came with it. A pick on a comparison whose category is gone saves it in "No category". Its page shows today's category name. Use or remove `afterAssignment`. Done when tests that failed before cover a move from the list with an unsaved edit open (shared, browser-only, and the browser's newer edit of a shared one): the edit saves over its own comparison, with the new category and no second copy, and someone else's change in between still gives a copy. Emulator checks cover the pick after deleting the category and the name after a rename. Then tick 3.4a under Coverage. | Opus 5.6 High | Saved data, two stores | 23 Dec 2026 |
| 3.F6 | **Compare and Saved on Safari, and four small faults** [look] The 3.F6 findings of `redesign/reviews/phase-3-review.md`, in `compare.tsx`, `use-models.ts`, `saved-list.tsx` and `atlas.css`. Done when `check-saved.mjs --webkit --only compare,list` passes on fresh seed data with both checks as strict as now, and new checks that failed before show: a category chosen in the sheet survives a model and Back on `/compare?category=…`; an evaluation published while the tab is open loads the models again instead of failing; an import says whether the file, today's models or browser storage was the problem; the list tells a newer edit of a shared comparison from one that is only in this browser. Then tick 3.3 and 3.5 under Coverage. | GPT-6.3 Astra High | Screen rotation | 23 Dec 2026 |

**Frozen in this phase:** `savedComparisonSchema`, `pinComparison`, `calculateSuitability`, `buildPlannerData`, every stored shape and storage key, the backup format, and the API
routes. Four exceptions, none of which changes what is stored:
- The save route accepts `expected_updated_at` beside the comparison, and answers 409 if the stored one has another (3.1). `null` means none should exist yet. Without the field it behaves as today.
- Opening a comparison answers 503 if stored chunks are missing (3.1).
- The list adds a derived count (3.2a).
- `browser-suitability-tasks.ts` can replace a record only if its version is the expected one, and says when the old localStorage list is damaged (3.1).

**One rule for clashes.** A save never replaces a version this editor didn't load, on the server or in the browser. The edit is kept in this browser as a
comparison of its own: new id, " (browser copy)" after its name (80 characters in all). Sharing it later adds it instead of overwriting.

### Brief 3.1: Logic for one comparison

*Nothing to see yet: the rules that protect your saved work move out of the old screen and get tests.*

**Files:** new `src/lib/comparison-api.ts` (requests), `comparison-draft.ts` (weights, validity, building, summary, ids), `comparison-flows.ts`
(save, open, set pick, delete), `tests/comparison-*.test.ts`; `src/app/api/suitability/tasks/route.ts`, `browser-suitability-tasks.ts`. The old planner isn't changed.

**Read:** `suitability-planner.tsx:22-244` (helpers and requests), `:621-765` (loading and working copy), `:785-803`, `:897-967` (save), `:1064-1112` (pick, delete);
`suitability-task-deletion.ts:39-48` (delete's version test; saving uses the same one).

Flows take the API and browser store as arguments, for testing. Each returns what happened (`shared`, `browser-only`, `kept-as-copy`,
`deleted-elsewhere`, `not-saved`) with the server's reason, which today's screen drops. Add the 30-second limit to the four requests without one. Make ids with
`crypto.getRandomValues`: `randomUUID` doesn't exist on the phone preview, which isn't HTTPS.

**Done when, each a test:**
- *Order:* the browser copy is written and read back, then the shared save. It's removed only after that succeeds and only if it's still the version sent, and never rewritten in between.
- *Server refuses:* the browser copy stays. The result is `browser-only`, never "saved".
- *A server without its database* answers 503 only after about 4 minutes (measured in 1.1), so the browser needs its own time limit.
- *No clear yes (no answer, a timeout, 409):* one read of the comparison. The same `updated_at` means it was saved: `shared`, with the server's revision, and the next save works.
- *Changed elsewhere, same category:* two edits of one version on the emulator, one a pick change. The second gets 409, the stored one is untouched, and the edit follows the rule for clashes.
- *Changed in another tab, browser copies only:* the same rule. Both are there after a reload.
- *Another tab saves between this tab's browser write and the server's yes:* the newer copy stays.
- *Browser storage full, server fine:* `shared`. *Both fail:* `not-saved`, and the draft is untouched.
- *Keep in this browser:* no request of any kind. If storage fails, `not-saved`.
- *Deleted elsewhere while editing:* the edit is kept here and marked. The deleted one isn't brought back.
- *Save pressed twice:* one request.
- *Editing:* id, creation date and pinned snapshots stay. A newly added evaluation uses the current snapshot.
- *Opening:* a browser copy that says the same as the shared one is a leftover: clear it. One this tab made from that shared version opens in its place. Any other gets its own id and the clash message, whatever its date (3.F1). If the shared one fails to load, a browser copy opens and says so; without one, "didn't load". If there is none, a browser copy opens as browser-only; without one, "not found".
- *Missing chunks* (emulator): 503, never fewer rows.
- *A late reply* for a comparison the user has left changes nothing.
- *Pick:* unsaved in a draft. On a saved comparison it saves at once, and a failure brings back the confirmed one. On a browser-only one it stays in the browser. Removing the picked model clears it.
- *Delete:* shared first, with the version shown. 409 deletes nothing. An edit in this browser that wasn't shown stops it, whatever its date; one saved meanwhile stays, marked, and the message says so (3.F3). Repeating succeeds. A copy kept after a shared delete needs no request. A delete right after sharing in the same tab does send one; today it can skip it.
- *Damaged old localStorage list beside a good browser copy:* the copy opens, shares and is cleaned up, the list is left alone, and the result says so once.
- *Old browser copy with no cost or identity key:* gets both, as `migrateBrowserTask` does today.
- *Weights:* 33.3 × 3 (99.9), empty, negative and text can't be saved. The pick must be one of the models.
- For each recording in `tests/fixtures/old-site/`, the comparison built here equals the one the old site sent, or its backup for the browser-only one, field by field apart from ids and dates.

### Brief 3.2a: Logic for sharing and importing

*Sharing and backups keep working, and a clash or lost reply never loses or doubles a copy.*

**Files:** new `src/lib/saved-sharing.ts` and tests; `tasks/route.ts` and `suitability-storage.ts` (one derived field, optional).

**Read:** `suitability-planner.tsx:804-896` (sync, import), `:969-979` (merged list); `suitability-storage.ts:53-76`; `suitability-task-deletion.ts:69-100`; `tests/suitability-identity.test.ts`.

- "Share it now" sends that one comparison. "Share them now" on the list sends every unshared one. Both send the version they just saw as `expected_updated_at`.
- The list adds `ranked_evaluations` only when it's certain: every snapshot is the published one, and the preview's model has the same id and alternate ids as in today's data. Otherwise it's left out and the list still loads. A browser copy's count comes from its own data.

**Done when, each a test:**
- *One of two:* sharing one comparison leaves the other unsent.
- *Already there:* a shared one that says the same as the copy counts as shared. Nothing is sent, and the leftover is cleared.
- *Clash* (it differs, and this tab doesn't know it was made from that shared version): it takes its new id and name in the browser **before** it's sent. Neither version is lost.
- *Reply lost, page reloaded, shared again:* one new comparison, not two.
- *One bad copy* doesn't stop the rest; its title and reason come back. A 503 stops the run and every unsent copy stays.
- *Shared one was deleted:* the copy stays, marked, and isn't sent again.
- *Copy edited in another tab during sharing:* the newer edit stays in the browser.
- *Category:* matched by id, then by name, else none, and the result says so.
- *Import:* bad JSON, a wrong shape, a missing snapshot, a chosen model missing from the file's models, a weighted evaluation with no rows, or an older copy is refused, and nothing is written. A model no chosen evaluation ranks is fine. A backup from today's site imports.
- *Count:* left out for older matching, no preview, older snapshots and unreadable ranking data. A zero-weight evaluation counts as on the comparison's own page.
- `check-suitability-emulator.ts` passes unchanged. The stored document, browser copies and backups have no `ranked_evaluations`.

### Brief 3.2b: Logic for order, collapse and categories

*Your order and categories stay as you left them, and a failure puts back what you had.*

**Files:** new `src/lib/saved-order.ts`, `saved-categories.ts` and tests.

**Read:** `suitability-planner.tsx:981-1062` (categories), `:1114-1238` (grouping, order, collapse); `suitability-layout.ts`; `suitability-categories.ts`; `layout/route.ts`.

- Groups go by category id and `UNCATEGORIZED_LAYOUT_ID`, never by the name shown. "No category" keeps order and collapse in the browser's layout key.
- On any failure the last confirmed state comes back, with one sentence.

**Done when, each a test:**
- *Order:* a stale revision rolls back and reloads. A second move while one is saving does nothing. A group with browser copies writes both stores. "No category" makes no server call.
- *Collapse* follows the same rules. Both are off during a search.
- *Browser storage full:* the screen goes back to what was stored and says so.
- *Categories didn't load:* comparisons stay grouped under the name each carries, nothing is reassigned, and changing one is off until a retry works. *Order didn't load:* newest first, still usable.
- *Names:* empty, over 60 characters, a duplicate in other capitals and "Uncategorized" show the server's message. Deleting a category moves its comparisons to "No category".
- *A real category called "No category"* is renamed and ordered apart from the group without one.
- *After a move,* the next delete or save uses the new version and revision.

### Brief 3.3: Compare page

*Choose what matters and which models, and the ranking follows every change.*

**Files:** `src/app/compare/page.tsx`, `compare/data/route.ts`; `src/atlas/` `compare.tsx`, `weights.tsx`, `pick-evaluations.tsx`, `pick-models.tsx`, `match-rows.tsx`, `match-why.tsx`; `scripts/check-saved.mjs`.

**Read:** guide "Pages" (Compare); prototype "compare", `B.order`, `B.evals`, `B.models`, `B.why`, and `A.even` to `A.choose`.

- Every number comes from `calculateSuitability`, which refuses blank, negative and all-zero weights. So blank and negative count as 0, and all zero shows the prototype's sentence and no ranking. Any other total ranks live; only saving needs 100.
- Evaluations can be chosen before `/compare/data` arrives. The model sheet says "Loading models…" and offers "Try again".
- `?category=<id>` still preselects a category. "How the match is worked out" has `id="methodology"` and opens for that link.
- `/suitability` stays until 3.5. The Save button opens nothing until 3.4a.

**Done when:**
- For 200 random mixes of evaluations and models, order, match, coverage and points on screen data equal `calculateSuitability` (test).
- Tests cover blank, negative, all-zero and 60% totals; a model missing only a zero-weight evaluation (fully ranked); a model ranked in none (a dash); cheapest first with missing costs.
- **Pictures:** start, step 1 done, live ranking, weights not adding up, all zero, cheapest first, and "Ranked in all of them" with no result.
- Models missing an evaluation come last, with an open dot, a dash for the place, and "Ranked in 2 of 5".
- Changing a weight moves the rows at once and keeps focus and text. Save is off until the sum is 100. "Scale all to 100%" gives exactly 100, also from all zeros.
- The model sheet adds and removes every match of a search, or every model, with no limit. "Use my starred" counts only starred models still in the data.
- With `/compare/data` blocked, the page says so and "Try again" works.
- In a 390 × 420 window (a phone with its keyboard up), the field in use, its result and Done are in view. Sheets scroll to their last item. At 960, 1024 and 1119 px the weights, models and order open from the phone bar.
- An unsaved comparison is still there after opening a model and pressing Back. The "why" sheet's evaluation links open that ranking. No model page is requested before a tap.
- The longest evaluation and model names fit beside their numbers at 320 px.
- `/compare`, with `/compare/data`, is no heavier than today's `/suitability`.

### Brief 3.4a: Save sheet, one saved comparison, edit

*Save, reopen and edit a comparison, always told where it was saved.*

**Files:** `src/app/saved/[id]/page.tsx`, `[id]/edit/page.tsx`; `src/atlas/save-sheet.tsx`, `comparison-page.tsx`; `scripts/seed-saved.ts`.

**Read:** guide "Pages" (One saved comparison); prototype `one`, `B.save`, `store`; the rule for clashes above.

- Only the flows from 3.1 write. `seed-saved.ts` rebuilds the 40 comparisons in `prototype/saved.json` on the current data (`pinComparison`), adds two whose picked model is ranked in only 2 of 5
  evaluations (found at that moment), and posts them to the emulator. It refuses to run without `FIRESTORE_EMULATOR_HOST`.

**Done when:**
- On the emulator, create, edit and change the pick: each is right after a reload.
- Every model against every evaluation saves in this browser and shared, and reopens with the same count and first match.
- With the API failing, saving says it's only in this browser (a toast until 3.4b), and a reload still shows it. "Saved" never shows before the shared save is confirmed.
- "New category…" creates one when saving for everyone. With "Keep in this browser" it asks for an existing one, and no request is sent.
- A missing name or job marks the field, says why and takes focus. What was typed stays after any failure.
- "Leave without saving" returns to the saved version, and Edit opens that one again. `/compare?category=<id>` has it chosen in the sheet.
- A saved comparison's order and "Ranked in all of them" hold after changing the pick and visiting a model.
- An unknown id shows "There's nothing here". A failed load with no browser copy shows "Try again".
- A link, a reload and Back show the same thing.
- **Pictures:** the comparison, edit and the save sheet, plain and with errors. A one-word title, an 80-character title and a 60-character category fit at 320 px, and the sheet fits a turned phone.

### Brief 3.4b: Options, delete and messages

*Back up, move or delete a comparison, with one clear sentence when something needs you.*

**Files:** `src/atlas/strip.tsx`, `options-sheet.tsx`, `delete-sheet.tsx`, `comparison-page.tsx`.

**Read:** guide "States"; prototype `B.options`, `B.ask`, and the strip in "saved comparisons".

- Strip messages, one sentence and one action each: only in this browser; changed elsewhere, kept as a copy; deleted elsewhere, kept here; shared one didn't load; older model matching; categories didn't load; an old list here can't be read.

**Done when:**
- On the emulator: change category, download a backup, download one from the delete question, delete. Each is right after a reload.
- "Share it now" sends that comparison and no other, and it opens as shared once the API is back.
- After a clash, both versions open, the strip links to the shared one, and "Share it now" leaves that one untouched.
- The delete sheet says it's gone for everyone, or only from this browser, whichever is true. Cancel changes nothing.
- "Make it your pick" shows the old pick again if the save fails.
- **Pictures:** options, the delete question and each strip. Every strip sentence fits at 320 px and on a turned phone.

### Brief 3.4c: Crossed review of the save code

Findings and reload decision for R3: [save review](reviews/phase-3-save-review.md). Fixes continue at 3.F5 after the four rows above.

Read the code and tests of 3.1, 3.4a and 3.4b, and the four exceptions, before any commit message. Hunt for a comparison lost, doubled, overwritten or wrongly shown as saved: overlapping saves, late and
lost replies, retries, a page closed right after saving. Fix what's quick; the rest become rows `3.F1`… here, and R3 carries on the numbering.

**Done when:**
- Each finding names the file, line and steps that break it, and is fixed with a test that failed before, or has a row.
- The clash, lost-reply and two-tab cases were run on the emulator, not only read.

### Brief 3.5: Saved list

*Everything you've saved, by category, with its pick, match and cost.*

**Files:** `src/app/saved/page.tsx`; `src/atlas/saved-list.tsx`, `categories-sheet.tsx`; deletions listed for 3.5 above.

**Read:** guide "Pages" (Saved), "States"; prototype "saved comparisons", `B.cats`, `B.askcat`.

- Only the logic from 3.1, 3.2a and 3.2b reads and writes. Make the sharing with `createSavedSharing({ api, startedFrom: flows.startedFrom })`, so an edit made in this tab still replaces the version it started from.
- A comparison with no stored preview shows dashes, not a zero.

**Done when:**
- **Pictures**, seeded: all, one category, one collapsed, search with no result, nothing saved, waiting, list didn't load, copies only in this browser, both category sheets.
- "Ranked in 2 of 5" shows on the two seeded for it and on one browser copy, and matches their pages.
- With nothing saved, on phone and laptop, "Import a backup" restores one with the same match.
- An 80-character title ending " (browser copy)" and a 60-character category fit at 320 px and in the side list. The categories open from the phone bar at 1024 px.
- Search and category stay in the address. A category deleted elsewhere falls back to all.
- Moving, collapsing, changing category, and adding, renaming and deleting one survive a reload. In "No category", order and collapse survive in this browser with no request sent.
- A failed move puts the row back and says so. Categories failing and order failing each show their own sentence, and the list still works.
- Sharing three copies, one clashing and one deleted elsewhere, gives the right rows and one sentence per outcome.
- Opening a comparison and deleting it while “Share them now” is still sending it leaves nothing published after a reload. `createSavedSharing` doesn't wait its turn with `flows.remove` yet (3.F4).
- Opening the list requests no model page. Back from a model returns to the same place.
- `src/components/` and `src/app/suitability/` are gone, and `tsc` passes. Old addresses return in 4.1.

### Brief 3.6: Phase 3 check run

*Saving is tested end to end on a stand-in database, with copies made by the old site.*

A check run of all of `check-saved.mjs`, `check-suitability-emulator.ts`, `tests/comparison-emulator.test.ts` (skipped outside the runner), the saved and suitability unit tests, and `shoot.mjs --only compare,saved,comparison`, into `phase-3-check.md`.

**Done when:**
- Two tabs, one deleting while the other edits, then one sharing while the other moves: nothing is lost or doubled.
- The old site's recordings (1.1b) open, edit, share and delete on the new one: IndexedDB, both localStorage lists, stars, local order and backups.
- **And back,** which makes the rollback safe: browser data and a backup made on the new site open on the old one, built from `git archive 2fb9671` in a temporary folder behind the same runner.
- A backup made in one browser opens in a second with the same match. With storage failing, nothing says "Saved" and the typed text stays.
- One pass in WebKit at 390 px covers Compare, the save sheet and Saved.
- The runner and the test browser logged no refused connection.

### Brief R3: Phase 3 review

As R1, on Phase 3's diff, with `phase-3-check.md` and 3.4c's findings first. Most of the time goes to the GPT-built 3.2a, 3.2b, 3.3 and 3.5.

**Done when:**
- R1's first and last lines hold for Phase 3. Anything that can lose a comparison has a row, never a drop.
- The planner at `2fb9671` was read line by line against 3.1, 3.2a and 3.2b, and each rule in it has a new home or a reason to go.

## Phase 4: Old links, clean-up, full check

| Phase | Task | Pick | Why | Done |
|---|---|---|---|---|
| 4.1 | **Old links and fewer database reads** [no look] | Opus 5.6 High | Risky rotation: routing, a production read | 23 Dec 2026 |
| 4.1b | **Crossed review of the redirects and the shared read** [no look] | GPT-6.3 Astra High | Opus built 4.1 and does R4 | 23 Dec 2026 |
| 4.2 | **Text copies, leftovers, docs** [no look] | GPT-6.3 Astra Medium | Routine | 23 Dec 2026 |
| 4.3a | **Full check run: tests and flows** [no look] | GPT-6.3 Astra Medium | End-to-end run | 23 Dec 2026 |
| 4.3b | **Full check run: every page and state in pictures** [no look] | GPT-6.3 Astra Medium | Split from 4.3a: the slow half | 23 Dec 2026 |
| R4 | **Phase 4 review and last look at every page** [look] | Opus 5.6 High | Mostly GPT-built | 23 Dec 2026 |
| O1 | *owner*: look at it on your phone and laptop. Steps in "Merge" | — | — | |
| O2 | *owner*: merge to `main`. Steps in "Merge" | — | — |  24 Dec 2026 |

### Brief 4.1: Old links, fewer database reads

*Every link you've shared still opens the right thing.*

**Files:** `src/lib/old-addresses.ts` and test, `src/proxy.ts`, `next.config.ts`, `src/lib/data.ts`, `tests/leaderboard-redirects.test.ts`.

**Read:** "Addresses" above; Next docs `proxy.md`, "Matcher" and the order it lists, and `unstable_cache.md`; at `2fb9671`, `master-leaderboard.tsx:77-89`, `leaderboard.tsx:80-93`, `src/lib/personality.ts:60-162`.

One pure function maps an old address to a new one or to nothing. `proxy.ts` runs it only where old keys can appear, so plain visits to `/` skip it. Remove the `/suitability/:taskId` rewrite. Redirects in `next.config.ts` run before
the proxy, so Terminal-Bench 4.0's rule there skips addresses with a `sort` and the function handles those in one step.

- `/?mq=a&mp=X&mf=1&ms=<col>&md=desc` → `/table?q=a&provider=X&starred=1&sort=<col>&direction=desc`. `aggregate-score` is `average`; cost, time and first answer get their new names. No `ms` meant Intelligence Index, so say so. `mi`, `mz` and `mview` are dropped.
- `/leaderboards/<slug>?sort=<col>&…`: rank and `cost_usd`, ascending, stay. Any other column or direction opens `/table/<slug>` with the same keys. `page` and `size` are dropped.
- `/personality?index=…&trait=…&s=…&d=…&p=…&f=1` → `/personality/<key>`: the trait, else the trait or style in `s`, else the index. `p` is `provider`, `f` is `starred`, and `d` becomes `sort=least` (or nothing) to give the same direction. An unknown key opens `/personality`.
- `/suitability?category=…` → `/compare?category=…`
- `/suitability/saved?q=…&category=…` → `/saved` with both. Of several categories, the page uses the first that exists.
- `/suitability/<id>`, with `?edit=1` → `/saved/<id>`, `/saved/<id>/edit`. `returnTo`, `notice`, `edited` and `title` are dropped.

**Orders that don't carry over,** because the new pages don't have them: by company, anywhere; by model name on Personality. Those links open the same page in its own order.

**Database reads:** in `data.ts`, wrap the Firestore read of the evaluation list in `unstable_cache` with one key and a 300-second life. The real read logs one line, so a check can count it.
Keep the fall-back to bundled data on codes 4, 8 and 14.

**Done when:**
- A test covers each line above, every key alone, every valid sort both ways, an index with another index's trait, repeated `provider`, full model names with commas and brackets, unknown values, and a repeated key. For orders that carry, the first five models match on both sides.
- `?index=warmth&s=sincere&d=asc` opens Sincere, least first.
- The first answer, not followed: 307 for a changed address, 200 for one that still works, 308 for `/leaderboards/terminal-bench-4-0?q=opus`, and 307 straight to the 4.1 table with `?sort=time_per_task`. Nothing redirects twice.
- In a browser, `/suitability#methodology` opens Compare with the explanation open. `/workflows/%ZZ` still answers 404.
- With `--firestore`, open 30 model pages at once on a cold server, then 30 others within 300 seconds. The commit body gives the list reads for each; the second is 0.
- Stop the emulator and open 20 more: all answer 200. Start it again: pages load without a restart.
- Seed a complete new snapshot where one evaluation's top two swap places, scores and costs. Within 10 minutes `/`, that ranking, a model page, `/table` and `/compare/data` show it, and a new comparison is pinned to it.

### Brief 4.1b: Crossed review of 4.1

Read 4.1's code and tests before its commit message. Try old addresses the tests don't have, taken from the old code at `2fb9671`. Check what the shared read returns when it fails, expires, or the list has a
retired evaluation. Quick fixes here; the rest become rows `4.F1`…

**Done when:**
- Each finding is fixed with a test that failed before, or has a row.
- The read counts in 4.1's commit were measured again (`node scripts/check-reads.mjs`) and agree.

### Brief 4.2: Text copies, leftovers, docs

*Assistants and search engines get the right links, and later work can't copy the old look.*

**Files:** `src/lib/llms-text.ts`, `sitemap.ts`, `robots.ts`; `README.md`, `AGENTS.md`, `CLAUDE.md`, `docs/`, `design-md/`, `design-migration/`, `design-directions/`, `DESIGN_CONSISTENCY_AUDIT.md`, `scripts/check-new-models-browser.mjs`, `src/lib/contract.ts`.

- `llms.txt` calls `/table` the full table. `robots.txt` disallows `/saved` and `/api/`. The sitemap gains `/table` and `/compare`, not the model pages.
- Delete the three old design folders and the audit. Git keeps them.
- Move `newModelNames`, `newModelsExpectations` and `readNewModelsDataset` to `scripts/new-models-expectations.mjs`, point `tests/new-models-browser-fixture.test.ts` at it, and delete the browser half.
- `README.md`, `docs/DATA_DICTIONARY.md` (addresses, cost columns, check commands), `docs/WORKFLOWS.md`, `docs/IMPLEMENTATION_STATUS.md` and `docs/TASK_SUITABILITY_METHODOLOGY.md` describe the new pages and how shared comparisons move to new data. Older plans and dated reports stay as written.
- `CLAUDE.md`'s "Redesign in progress" becomes a lasting section: the design's home, and the runner, check and shoot commands. The publish rule for `main` stays word for word.
- Remove unused exports in `contract.ts`, `personality.ts` and `suitability-*`; scripts count as use. First move what still matters in `tests/evaluation-speed.test.ts:49-56` (the old address reader) to the redirect test.

**Done when:**
- Every link to this site in `llms.txt`, `llms-full.txt` and the sitemap answers 200 without a redirect. Apart from the links and labels changed above and the generated date, the text copies match those built from `2fb9671`'s code on the same data.
- In `src/`, `scripts/`, `tests/` and the docs named above, outside `old-addresses.ts` and its test, these don't appear: `app-shell`, `suitability-planner`, `Ultramarine`, `Utility grid`, `metric-tag`, `master-table-view`, and `implementor` in text people see.
- No link in those docs points to a deleted file.
- All unit tests, `validate-master.ts`, `tsc` and the build pass. `npm install` changes nothing.

### Brief 4.3a: Full check run, tests and flows

*One complete pass over everything the site does.*

A check run of all unit tests, `check-site.mjs`, `check-saved.mjs` and `check-suitability-emulator.ts`, into `full-check.md`, grouped by page.

**Done when:** every address in "Addresses", old and new, was opened, and the file is complete.

### Brief 4.3b: Full check run, pictures

*One complete pass over how every page looks.*

On 4.3a's commit, without a new merge: `shoot.mjs` on every page and state under "Coverage", at all widths and edges, one WebKit pass at 390 px on every page, and the page weights. Add to `full-check.md`.

**Done when:**
- Every page and state was pictured, with axe run on every page in both modes.
- The file has a table of page weights: old against new for the five pages with a baseline, plain numbers for the rest.

### Brief R4: Phase 4 review and last look

As R1, on Phase 4's diff, with `full-check.md` and 4.1b's findings first. Then look at every page at 390 and 1440, light and dark, beside its prototype at full size.

**Done when:**
- R1's first line holds for every review of the run. No "should fix" is left.
- `LOOKED:` lines exist for each page in both modes.
- O1's list has each default from "Where the design and the code disagree" that shows on screen, with its picture, and any page over its weight limit.
- All coverage lines are ticked.

## Coverage: design → task

Ticked by the phase reviews.

- [x] **1.3b:** frame, menu, page not found, focus after a page change, reduced motion
- [x] **1.4:** ranking, home, side list, filter sheet, cheapest first, empty search, starred with none
- [x] **2.1:** model; one rank; no cost; personality only; traits open
- [x] **2.2:** style, trait, Slop, Sycophantic, least first
- [x] **2.3:** table of ranks, styles, evaluation, trait; export
- [x] **2.4:** Workflows, one workflow, longer list, why sheet, no pick; About
- [x] **3.3:** Compare start, live, weights off, all zero, no models, order, why; bulk add and remove
- [x] **3.4a:** save sheet, missing name, new category; comparison, its order; edit, leave without saving
- [x] **3.4b:** options, backup, delete question, every strip message (`&state=local`)
- [x] **3.5:** Saved, one category, collapsed, empty with import, no result; categories, delete category
- [x] **1.3b, 3.5:** waiting (`&state=loading`)
- [x] **1.3b, 2.1, 3.3, 3.4a, 3.5:** didn't load (`&state=down`)
- [x] **1.3b, 1.4, 2.2, 2.4, 3.3, 3.5:** phone bar and sheets from 960 to 1119 px
- [x] **Every screen row:** light and dark

## Reverse coverage: code → new home

- **1.3b:** `layout.tsx`, `app-shell.tsx`, `ui/drawer.tsx`, page title and description, `loading.tsx`, `error.tsx`, `not-found.tsx`, three spinners.
- **1.4:** `page.tsx` cards and evaluation catalogue (side list and menu); `leaderboard.tsx`, Briefcase component links, `ui/provider-multi-select.tsx`; "Favorites could not be saved" (toast).
- **2.2 and 2.3:** `personality-leaderboard.tsx`. **2.3:** `master-leaderboard.tsx`, CSV, column cues.
- **2.4:** `workflow-view.tsx`, `WorkflowModelsCard`, `workflow-anchor.tsx`, `about/data/page.tsx` with only the last refresh.
- **3.3 and 3.4a:** planner form, preview, methodology, review in place, model details. **3.5:** saved cards.
- **3.4b and 3.5:** three `window.confirm` questions, and about 60 planner messages (in the strip, a sheet or the toast).
- **Unchanged:** `icon.svg`, `/api/*` and text copies, apart from Phase 3's exceptions and 4.2's links.
- **Deleted:** phone cards; timing notes, `evaluation.notes` and AA links on costs (About and the source link cover them); "N favorited models are unavailable" (the stars stay stored); eight counters nothing reads.

## Testing

- **Per task:** `npx tsc --noEmit -p tsconfig.json`, the unit tests of the files it touched (`node --import tsx --test <files>`), its part of `check-site.mjs` or `check-saved.mjs` (`--only`), and one build. There is no linter.
- **All unit tests:** `node --import tsx --test tests/*.test.ts src/lib/*.test.ts`.
- **All widths** means 390, 760, 1024, 1180 and 1440, light and dark. **Pictures** means the named pages and states at all widths, each beside the prototype and matching it.
- **Edges:** `shoot.mjs` also audits, without pictures, 320, 359, 360, 719, 720, 959, 960, 1119, 1120, 1359, 1360 and 1680, and the turned phone (844 × 390).
- **Matching** means same order, sizes, colours and edges within 2 px. Each difference is fixed or gets a `DECISION:` line. Expected: three scores (1.2), estimate labels (2.3), and text that moved with the data.
- **Page weight** is limited only where today has a page to compare with: `/`, CritPt, `/table`, `/personality` and `/compare`. A cold load counts the page, its scripts and the data it fetches.
- **A check run** merges `main` first, runs each thing it names once, and writes every failure with its page, steps, width, mode and picture to its file in `redesign/reviews/`, or "none", and the commit it ran on. It fixes only the check scripts and leaves nothing running.
- **Look check:** `~/.claude/playbooks/catching-bugs.md` §1. Judge 390 and 1440 at full size.
- **Forcing states:** delay or fail requests in the browser. Made-up data goes in a `page.fixture.tsx`, built only with `SITE_FIXTURES=1 npm run site -- …`; `ranking/twelve` in `shoot.mjs` needs it. The error page comes from 2.1's unpublished snapshot; before that, use an uncommitted page that throws.

## Risks

- **A task reaches live Firestore:** 1.1 and Rule 2, checked again in R1 and 3.6.
- **A comparison is lost or doubled:** tests in 3.1 to 3.2b, old-site copies in 3.6, reviews 3.4c and R3.
- **Stars disappear:** same key and identity, checked in 1.4 and 3.6.
- **A refresh on `main` breaks an assumption:** merged at each check row; numbers come from the data.
- **Rolling back loses what was saved since:** 3.6 opens new browser data with the old code.
- **iPhone Safari differs:** WebKit in 2.5, 3.6 and 4.3b; O0 and O1 on the real phone.

## Not in this plan

The owner can ask for any of these. The first six are true today:
- Deleting a shared comparison also deletes a newer unshared edit of it in this browser.
- Sharing an edit kept here while the server was down replaces an earlier shared edit made in between.
- A backup isn't checked for complete rankings.
- Opening a comparison as it's being replaced can need "Try again".
- An order or category change whose reply is lost shows the old state until a reload.
- The server can't store the order in "No category".
- Sign-in or ownership for saved comparisons.
- Removing the unused `firebase` client package.
- A light and dark switch.

## Definition of done

- Every coverage line is ticked, and everything under "Reverse coverage" has its new home.
- Old addresses, stars and browser copies work.
- Any difference from the prototype, or page over its weight limit, is on O1's list.
- All tests, both check scripts, the build and axe pass on the commit that's merged.

## Review points declined

Fable 5.2 High's are in `implementation-redteam.md`, GPT-6.3 Astra Max's in `implementation-review.md`. The rest was taken.
- *Fable, blocking the run on the owner's look:* the unticked line under "Before the run" already does that.
- *Fable, and Astra 27, tracking who owns a model address:* full-text addresses keep collisions apart, and none of 703 models collide.
- *Astra 4, sparing a newer browser copy on delete:* delete means delete, and the sheet says so.
- *Astra 5, complete rankings in a backup:* that only catches hand-edited files.
- *Astra 6, a consistent read during an update:* "Try again" is enough.
- *Astra 19, lost replies for order and category changes:* a reload shows the truth.
- *Astra 26, a bare `/#master-leaderboard`:* the home page links to the table.
- *Astra 33, a second rollback rehearsal:* 3.6 does one, and a refresh doesn't change stored shapes.
- *Astra 41, weight limits on every page:* new pages have nothing to compare with, so they're only reported.

## Merge

**O1.** Run `npm run preview` here and open this server's Tailscale address on port 3180, on phone (Tailscale on) and laptop. It shows sample comparisons, not yours. On the phone, make a
comparison, save it and reopen it. Read [the defaults R4 lists](reviews/phase-4-review.md#for-your-look-o1), each with its picture. What you want changed becomes rows before O2.

**O2.** Say "merge the redesign" in a Claude session here. It:
1. Fetches and merges `origin/main` into `redesign`. If anything came in, it reruns the unit tests, the build, both check scripts, `check-suitability-emulator.ts`, and the pictures and axe for the pages it touched. Then it pushes.
2. Tags the old site: `git tag before-redesign origin/main`, then `git push origin before-redesign`.
3. Runs, or gives the owner, exactly `git push origin redesign:main`. If refused, stop. Never force.
4. Waits for Vercel to show that commit as live, then requests `/`, a model page, `/compare` and `/llms.txt`, and checks the capture date on `/`. For one old `/suitability/<id>` link it reads where the redirect points and stops: opening an old comparison can write to the database.
5. The owner opens Saved and one comparison. No data publish.

**The way back is Vercel's rollback** to the deployment before the merge. It's instant, and safe because stored data keeps today's shapes and the redirects are temporary. New pushes to
`main` don't go live until it's undone. To keep the old site longer, one commit restores the files from `before-redesign`, except `data/`.

Merged 24 Dec 2026: `4a5b54f` → `50864dc`.
- **Back to the old site:** `vercel rollback https://ai-models-jtxwnqu76-gregorykurnia-8729s-projects.vercel.app`
- **To the new one again:** `vercel promote https://ai-models-c1lq19hfz-gregorykurnia-8729s-projects.vercel.app`
