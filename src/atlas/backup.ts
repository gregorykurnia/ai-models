import { savedComparisonSchema, type SavedComparison } from "@/lib/suitability-storage";
import { withoutDeletedMarker } from "@/lib/suitability-task-deletion";

/** Gives the browser one comparison as a file, which "Import a backup" reads. */
export function downloadBackup(comparison: SavedComparison) {
  const text = JSON.stringify(withoutDeletedMarker(savedComparisonSchema.parse(comparison)), null, 2);
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" })), link = document.createElement("a");
  link.href = url;
  link.download = `task-comparison-${comparison.task.id}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
