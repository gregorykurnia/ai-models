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
- **Direction picked:** D, waiting for the owner's final yes on D3.
- **At build time:** `AGENTS.md`'s "UI/Visual Consistency Rule" must point at the new design, or it pulls work back to
  the old look. Short model names ("Claude Opus 5.6" + "Max") are unique across all 703
  models today (checked 2026-12-23); keep a check, since some names differ only by fallback.
