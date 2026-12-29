# Implementation status

The redesign branch implements the following pages. The [plan](../redesign/ui-implementation-plan.md) tracks review and release separately.

| Page | Address | What works |
| --- | --- | --- |
| Rankings | `/`, `/leaderboards/<slug>` | Intelligence Index, evaluation rankings, search, company filters and stars |
| Model | `/models/<slug>` | One model setting across evaluations |
| Full table | `/table`, `/table/<view>` | All ranks, one evaluation, personality or one trait |
| Personality | `/personality`, `/personality/<key>` | Style and trait rankings |
| Picks | `/picks` | The owner's model for each task, its scores and the order |
| Compare | `/compare` | Weighted scores, coverage and a model pick |
| Saved | `/saved`, `/saved/<id>`, `/saved/<id>/edit` | Categories, ordering, sharing, editing, backup import and deletion |
| Sources | `/about/data`, `/llms.txt`, `/llms-full.txt`, `/llms/leaderboards/<slug>` | Source notes, text index, combined data and complete rankings |

Old table filters, personality selections and comparison links redirect to their new pages. See
[redirect cases](../tests/old-addresses.test.ts). Publishing refreshes eligible shared comparisons after
the rankings change. [Refresh rules](TASK_SUITABILITY_METHODOLOGY.md#shared-comparisons) explain what stays pinned.

Run the [local checks](../CLAUDE.md#design-and-local-checks) with bundled data or the seeded emulator.
