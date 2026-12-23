# Redesign decisions

- **2026-12-23, approach:** new design directions first, then a rebuild on a `redesign` branch. No separate studio.
  Calculations, data and saving stay as they are.
- **2026-12-23, owner's answers:** the site is mostly for browsing rankings and mainly for the owner, but should look
  nice. No reference sites. The Model Atlas name and logo stay.
- **2026-12-23, round 1:** three directions by GPT-6.3 Astra Max from `brief.md` and `sample-data.json`:
  A Trace, B Podium, C Matrix. Page: https://claude.ai/artifact/PzQMezZ8AoA5vLjzZbtVLj
  Claude loosened the letter and word spacing and fixed one overlapping label in A on phones.
- **2026-12-23, two more directions:** the owner asked for two by Claude Opus 5.6 Max (a one-off exception to the
  High cap), from the same brief and blind to A, B and C: D Meridian, E Lineup. Same page. Claude loosened E's word
  spacing.
- **2026-12-23, round 2:** the owner leaned to D with cost and a star in each row and asked for its weaknesses to be
  fixed. Built as `directions/d2-meridian`, a working page on all 703 models and 21 evaluations (same Artifact page).
  - The steps cover 1st to 25th place, set per evaluation; past that a number shows the gap to the leader.
  - Gaps are worked out from the scores as shown, so the sums agree on screen.
  - A model's page places each evaluation by the share of models it beats, not by raw rank.
  - Search and filters keep true distances and pin the leader; ordering by cost drops the steps.
  - Known limits: names don't line up in a column; 514 of 703 models have no cost (mostly older ones).
- **2026-12-23, round 3:** the owner asked how to solve D2's two known limits. Built as `directions/d3-meridian` (same page).
  - Names: the strip beside the red line has a fixed width and only the dot moves, so all names share one column.
  - Costs: each ranking shows its own evaluation's cost instead of the Intelligence Index task cost. That covers 480 of
    703 models (was 189) and 4,170 of 4,885 ranking rows (was 3,160). Costs of different evaluations are never mixed.
  - Checked and dropped: Artificial Analysis token prices add only 2 of the 223 models still without a cost; 153 of those
    are open models. No costs are estimated.
  - At build time this changes what the live evaluation pages show: today all but Terminal-Bench 4.1 use the Index cost.
- **2026-12-23, direction picked: D3** ("Go D3"). Every page is now designed in it: `prototype/` (working, real data, light
  and dark) with `design-guide.md`, on the same Artifact page. The guide lists where each of today's features went.
  - Changes the owner still has to see: the site opens on the Intelligence Index ranking and today's big table becomes
    "Full table"; Compare is one live page instead of four steps; "implementor" becomes "Your pick"; Saved shows one
    category at a time; Personality opens on one style; dark mode follows the device, with no switch.
  - Checked: the match equals `calculateSuitability` on 1,676 rows; every flow on laptop and phone; 28 pages and states at
    18 widths; AA contrast. A blind look by GPT-6.3 Astra xHigh on 25 pictures led to about 20 wording and label fixes.
  - `prototype/saved.json` holds 40 comparisons the live site already shows everyone. Browser copies and the two about the
    owner's own portfolio are left out.
- **2026-12-23, build plan:** `ui-implementation-plan.md`, written by Opus 5.6 xHigh in its own session, then reviewed by Fable 5.2 High
  (`implementation-redteam.md`) and GPT-6.3 Astra Max with the code open (`implementation-review.md`, 46 findings). 30 tasks in four
  phases. What was declined and why is in the plan. The review also led to prototype fixes: the phone bar stays until 1120 px, an
  empty library can import a backup, all-zero percentages say so, and the wording on what a data update does to saved comparisons.
- **2026-12-23, approved:** the owner said "Go" to the finished pages and the plan, with no changes. The `redesign` branch exists,
  Vercel doesn't build it (`vercel.json`), and the owner starts `autorun all`. `main` stays production until O2.
- **At build time:** `AGENTS.md`'s "UI/Visual Consistency Rule" must point at the new design, or it pulls work back to
  the old look. Short model names ("Claude Opus 5.6" + "Max") are unique across all 703
  models today (checked 2026-12-23); keep a check, since some names differ only by fallback.
