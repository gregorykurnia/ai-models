# Redesign decisions

- **2026-12-23, approach:** new design directions first, then a rebuild on a `redesign` branch. No separate studio.
  Calculations, data and saving stay as they are.
- **2026-12-23, owner's answers:** the site is mostly for browsing rankings and mainly for the owner, but should look
  nice. No reference sites. The Model Atlas name and logo stay.
- **2026-12-23, round 1:** three directions by GPT-6.3 Astra Max from `brief.md` and `sample-data.json`:
  A Trace, B Podium, C Matrix. Page: https://claude.ai/artifact/PzQMezZ8AoA5vLjzZbtVLj
  Claude loosened the letter and word spacing and fixed one overlapping label in A on phones.
- **Direction picked:** waiting for the owner. Claude suggests B with A's evaluation list and cost in each row.
- **At build time:** `AGENTS.md`'s "UI/Visual Consistency Rule" must point at the new design, or it pulls work back to
  the old look. Short model names ("Claude Opus 5.6" + "Max") must stay unique: some names differ only by fallback.
