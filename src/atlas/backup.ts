import { savedComparisonSchema, TASK_STORAGE_KEY, type SavedComparison } from "@/lib/suitability-storage";
import { withoutDeletedMarker } from "@/lib/suitability-task-deletion";

/** Gives the browser one comparison as a file, which "Import a backup" reads. */
export function downloadBackup(comparison: SavedComparison) {
  download(JSON.stringify(withoutDeletedMarker(savedComparisonSchema.parse(comparison)), null, 2), `task-comparison-${comparison.task.id}.json`);
}

/** The old list as it is, for when it can't be read. */
export function downloadOldList() { download(localStorage.getItem(TASK_STORAGE_KEY) ?? "", "old-comparisons.txt"); }

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" })), link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
