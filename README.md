# Model Atlas

Start at `/` for the Artificial Analysis Intelligence Index. Choose another ranking at `/leaderboards/<slug>`
or open a model and its setting at `/models/<slug>`. The [data dictionary](docs/DATA_DICTIONARY.md) explains
the sources, costs and missing values.

- Full table (`/table`) puts each model’s ranks side by side. Select one evaluation for scores, costs and timing.
- Personality (`/personality`) starts with Expressiveness. Open a style or trait to see its ranking.
- Picks (`/picks`) shows the model the owner chose for each task, with its scores. See [how to add one](docs/PICKS.md).
- Compare (`/compare`) scores the models you choose against weighted evaluations. Reopen a comparison in Saved
  (`/saved`) or edit it at `/saved/<id>/edit`. Anyone with access to the site can change a shared comparison.
  Saved also lets you share browser copies and import backups.
- About the data (`/about/data`) explains the sources. For Markdown rankings start at `/llms.txt`.

## Local development

Use Node.js 20.9 or later, install with `npm install` and run `npm run preview`. Open http://127.0.0.1:3180.
The runner uses bundled rankings and a Firestore emulator for saves. See [local checks](CLAUDE.md#design-and-local-checks)
for the build, tests and screenshots.

## Published data

The [deployed site](https://ai-models-nine-livid.vercel.app/) reads published rankings through `src/lib/data.ts`.
On `main`, `npm run publish:data` publishes the snapshots, then moves eligible shared comparisons to those snapshots.
A blocked comparison keeps its previous data. See [how comparisons refresh](docs/TASK_SUITABILITY_METHODOLOGY.md#shared-comparisons)
and the [publication checks](CLAUDE.md#publish-data-to-production).

## Trusted Firestore import

Project: `ai-models-72d27`. The default database is confirmed as Firestore Native mode in `asia-southeast1` (Singapore).

Provide Application Default Credentials through `GOOGLE_APPLICATION_CREDENTIALS`, pointing to a service account JSON outside the repository, or your environment's managed identity. Never commit credentials.

```sh
FIREBASE_PROJECT_ID=ai-models-72d27 npm run import:workbook -- '/path/to/snapshot.xlsx' --publish
```

For future snapshots specify `CAPTURED_AT=YYYY-MM-DD`. The initial capture defaults to `2026-09-29`.

Production reads use the Admin SDK with `DATA_SOURCE=firestore` and `FIREBASE_PROJECT_ID=ai-models-72d27`.

The publisher uses deterministic IDs for snapshots and entries. Already published snapshots are skipped on re-import. Entries are staged before all evaluation pointers are published in one transaction; a failed staging operation leaves existing published pointers intact. Publication rejects a capture older than the currently visible snapshot. Concurrent staging of the same workbook requires operator coordination.

`firestore.rules` permits anonymous reads of published evaluations and snapshots, denies client writes, and keeps ingestion logs private. Shared comparisons are written by a server route with the Admin SDK to a shared collection. These rules are configuration only until explicitly deployed. No deployment is performed by the importer.

## Data contract

See [docs/DATA_DICTIONARY.md](docs/DATA_DICTIONARY.md). The importer and publisher live in `scripts/`; the application reads through `src/lib/data.ts`. Source workbooks remain outside this repository. Generated local data and the validation report are under `data/`.

The current catalog combines the evaluation captures with Briefcase components, profile overlays and rubric updates.
The original workbook importer remains available for historical captures. See the [implementation status](docs/IMPLEMENTATION_STATUS.md)
for the current routes and compatibility checks.
