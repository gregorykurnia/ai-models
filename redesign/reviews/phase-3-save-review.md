# 3.4c save review

Findings against `e7114ec`. Line numbers refer to that revision.

| Where | How to break it | Result |
|---|---|---|
| `src/lib/comparison-flows.ts:117` | Two devices edit one version in the same millisecond. The second POST gets 409, then reads the first title and claims its own was shared. | Fixed. Compare the content before accepting the reply. |
| `src/lib/comparison-flows.ts:226` | Leave a form open during saves of A, B, then A. The first receipt says A while the server still holds B. | Fixed. Reuse only the latest receipt. |
| `src/atlas/saved-memory.ts:36` | Leave an unsaved job, rename elsewhere, move the comparison here, then save the job. Carrying the new version into the old draft silently reverses the rename. | Fixed. Only carry a change the flow traced to this draft. |
| `src/lib/comparison-flows.ts:58–64,274` | A category move returns the previous timestamp with a new revision. The next pick follows the same version forever. | Fixed. Include the category revision in the tab's history key. |
| `src/lib/comparison-flows.ts:90–91,311` | Another device shares A, then an older editor keeps B locally. Reload or open offline and reconnect. Sharing B replaces A without ever editing A. | Fixed in 3.F1. |
| `src/lib/saved-sharing.ts:104–116` | Restore a later-dated backup with the same category revision as a changed remote comparison. Share all replaces the remote edit. | Fixed in 3.F1. |
| `src/lib/comparison-flows.ts:313–314`, `src/lib/saved-sharing.ts:104–116` | Give two different titles the same id and time. Opening or sharing all clears the only browser copy as an already shared version. | Fixed in 3.F1. |
| `src/lib/comparison-flows.ts:165,181–186` | A second tab has saved a browser edit. Save another edit for everyone and close just after the POST lands. Its temporary browser copy has a different id and survives alongside the shared edit. | Fixed in 3.F2. |
| `src/lib/comparison-flows.ts:327–328,353–359` | Save a browser edit, then a newer remote edit. Delete the remote one. The unseen local edit goes too. Instead write a local edit during DELETE and it survives, but the page says Deleted. | Fixed in 3.F3. |
| `src/atlas/saved-memory.ts:45–48` | Share a categorized browser comparison, delay the category list, then delete. Releasing the list publishes the comparison after deletion. | Fixed in 3.F4. |
| `src/atlas/save-sheet.tsx:61–72`, `src/atlas/compare.tsx:50–53` | Close the sheet while a new category is being created and press Start over. The old response sets its category on the new draft. | Fixed in 3.F4. |

**Reload decision.** A later date cannot establish which version an editor saw. With no known starting version, keep different content as a separate comparison using the existing browser-copy name and clash message. Sharing must leave the original accessible. Identical leftovers from a confirmed write should still clear. Keep the stored formats and keys frozen.

The four fixed cases failed first in `tests/comparison-flows.test.ts`. The emulator suite covers lost replies, closing after commit, two devices, two tabs, missing chunks and concurrent reads. The open cases above are the regression checks for the fix rows.
