# Picks

`/picks` shows what the owner uses AI for, the model they chose for each task, an optional alternative, and how both score
in the evaluations that matter. Everything on it comes from `picks/picks.json`. Scores and ranks follow each data update.

## Add or change a task

The owner says in chat what they want to do and which models they pick. **The owner chooses the models. You choose the
evaluations.** If they didn't name a pick, ask. Don't swap their pick for a better-scoring one; the page says so itself
when the alternative scores higher.

1. Write the task into `picks/picks.json`:

```json
{ "items": [
  { "id": "client-meetings", "category": "Client meetings", "tasks": [
    { "id": "analyse-meeting", "title": "Analyse the meeting", "goal": "What the client cares about, the risks and the next moves.",
      "pick": "claude-opus-5-6-max", "alternative": "claude-fable-5-2-max",
      "evaluations": [{ "slug": "strategy-ops-index", "why": "Closest to business judgement" }] }
  ] },
  { "id": "read-long-pdf", "title": "Read a long PDF", "goal": "…", "pick": "gpt-6-3-astra-max", "evaluations": [] }
] }
```

- An item is a single task, or a category with its tasks. You may create a category, or move a single task into one, when
  two or more tasks clearly belong together. Tell the owner when you do.
- `pick` and `alternative` are the end of the model's address on the site: `/models/claude-opus-5-6-max`. Include the effort.
  Leave out `alternative` when there is none.
- `partner` instead of `alternative`: a second model that works on the task together with the pick. The page then says
  "Main" and "Partner", and doesn't say which scores higher.
- `checker`: a further model that looks for gaps in the finished work (red team, gap check). It fits next to a `partner` or an
  `alternative`, so a task has up to three models. The page says "Checker".
- `evaluations`: one to four, the most important first, each with a `why` of a few words. Only ones that test this kind of
  work. Leave the list empty when none does, and the page says so. `npm run -s pick -- --keys` lists the slugs.
- Keep an `id` once it's used. The saved order and links depend on it.

2. Look up the model addresses and evaluation slugs in the data. Don't run the tests: the owner wants picks live at once
   (2026-12-29). A wrong slug fails the build; a wrong model shows no scores.
3. Commit, push to `redesign`, then release straight away with `git push origin redesign:main`, without asking. Check that
   the pick shows on the live `/picks`.

This covers changes to `picks/picks.json` only. Before releasing, run `git fetch` and `git log origin/main..redesign`. If
other unreleased work is waiting, tell the owner and don't release it with the pick. Code and data changes keep their
usual checks; for those, run `node --import tsx --test tests/picks.test.ts` when Picks is affected.

## Order

The owner moves tasks and categories on the page with "Change order". Firestore keeps that order, for every device and
every visitor (`sharedSuitabilityLayouts/picks`). The order in the file is only the starting point: new items come last.

## Overall

In each evaluation a rank becomes points, 100 for first place and 0 for last. Overall is their plain average, the same as
a Compare match with even weights. A missing score is left out, and the page says how many evaluations Overall covers.
