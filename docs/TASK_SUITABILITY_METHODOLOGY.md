# Task suitability methodology v1

The task request is saved context. Only selected evaluations, weights, and exact candidate model IDs affect the calculation. Compare (`/compare`) shows the match score. The full table (`/table`) shows original ranks.

For source rank r in a pinned evaluation with N accepted model rows, the component is `clamp(100 × (1 − (r − 1) / max(1, N − 1)), 0, 100)`. Rank 1 scores 100, including a one-row evaluation. Source ties retain equal components. Duplicate model entries retain the best source rank, then source row, then entry ID, following the existing duplicate priority. Cohort size counts the retained rows, independently of candidate selection.

Suitability is the weighted average of available components, from 0–100; higher is better. Weighted average source rank uses the same available weights; lower is better. With equal weights, ranks 5 and 20 in two 100-row cohorts yield average rank 12.5 and suitability approximately 88.4. Breakdown contributions are score points after normalization over the candidate's available weight; they sum to its suitability.

Missing ranks display “Not ranked” and contribute neither rank nor component. Coverage shows both ranked evaluation count and percentage of selected weight covered. No available positive weight produces “No score”. Zero-weight evaluations remain visible but do not affect scoring or complete weight coverage. Saves require finite nonnegative weights totaling 100%, within 0.000001 percentage points for rounding.

Results sort by complete weight coverage first, suitability descending, coverage descending, weighted average rank ascending, model name, provider, and model ID. Missing scores and averages sort last within their coverage group. Known alternate sheet labels match using the master leaderboard's identity rules. A selectable variant retains a representative existing model ID, with equivalent source IDs recorded in `source_model_ids`; actual reasoning effort and fallback variants remain distinct. Source model labels and scoring status remain visible in breakdowns and source links.

## Shared comparisons

Open `/saved` to find a comparison, `/saved/<id>` to read it and `/saved/<id>/edit` to change it. Saved comparisons use schema version 1, method `rank_percentile_v1`, and policy `exclude_and_show_coverage`. They store task context, evaluation weights, immutable snapshot IDs and capture dates, candidate IDs, and creation/update/calculation timestamps. Results derive from full pinned cohorts. Tasks save through a server route to a shared Firestore collection without sign-in. Anyone who visits the site can read and update shared task records. Missing snapshot data must produce an explicit unavailable state, never silently substitute a newer snapshot. The data loader must explicitly identify available snapshots, including empty cohorts.

Pinned rows also retain the variant grouping key, original model label, and source scoring status; pinned candidates retain their source alias IDs. These optional fields extend the save format without rewriting earlier tasks. Earlier saves without the fields keep their exact-ID matching and original scores. Creating a new task opts into known-label matching. The rank formula and missing-data policy remain unchanged.

On `main`, `npm run publish:data` publishes rankings first. It then refreshes shared comparisons using the latest published cohorts, matching models and settings by identity and mapping retired evaluation IDs where a replacement exists. It keeps the weights and pick, recalculates results and switches the active version only if nobody has edited or deleted it in the meantime. Browser-only copies stay local.

Deleted records are skipped. A missing model or evaluation blocks the affected comparison. A refresh failure leaves the new rankings published and the affected comparison on its prior version. Review the publisher’s report. From the production maintenance clone, `npm run refresh:saved-tasks` previews outstanding changes and `npm run refresh:saved-tasks -- --apply` retries them after corrections. Current records are skipped.
