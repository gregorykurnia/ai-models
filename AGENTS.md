# Repository agent instructions

To add or change a workflow (the Workflows section), follow docs/WORKFLOWS.md.

## Commit and push after every change

After making each change in this repository:

1. Inspect the working tree and review the diff. Keep unrelated user changes out of the commit.
2. Create a commit immediately with a concise message that states what changed, such as `docs: add leaderboard product plan`.
3. Push the commit to the current branch's configured upstream.
4. If the workspace is not a Git repository, the branch has no upstream, the remote is missing, or authentication is unavailable, report the exact blocker instead of guessing a remote or forcing a push.
5. Never force-push, rewrite history, or include unrelated changes to satisfy this rule.

Commit messages should describe the actual change in the files being committed. If a push fails after a successful commit, keep the commit and report the push failure and its cause.

## UI/Visual Consistency Rule

The design is `redesign/design-guide.md` and `redesign/prototype/`. Where they differ, the prototype wins. The old
screens are being replaced: never take layout, class names, styles or wording from them.

For any change that affects the UI:

1. Find the part in `redesign/prototype/atlas.js` and its rules in `redesign/prototype/atlas.css`, and build from those.
2. Add no new styles, patterns or components. Where the prototype has no answer, use its closest existing piece and say so.
3. Check for misalignment, uneven spacing, overflow, poor contrast and missing states, in light and dark, from 390 to 1440 px.
4. Afterwards, compare the result with the prototype at the same width. Looks the design intends are in `docs/approved-looks.md`.
