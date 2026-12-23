# Meridian, round 3
Round 2 with its two open weaknesses fixed: names line up in one column, and far more models show a cost.
The strip between the red line and the names has one fixed width. Only the dot moves in it, so the slope is still there.
From 1360 px wide, companies share a column too. Below that they sit under the name.
A ranking shows the cost its own evaluation measured, never a mix: 480 of 703 models have one (189 before).
The Briefcase sub-scores use Briefcase's cost (same run), Omniscience Business uses Omniscience's, and SWE-Atlas QnA has
none, so it shows the Intelligence Index task cost. The page says so for the last two.
Cheapest first puts models without a cost under one line at the end. A cost of zero reads "Free".
`make-data.mjs` builds `data.js` from round 2's file and `data/leaderboards.json`. Light mode only.
