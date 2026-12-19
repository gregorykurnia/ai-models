import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeIndexCosts } from "../scripts/aa-index-costs";

test("fresh prices win by slug and missing prices retain their last capture date across imports", () => {
  const cost = (slug: string, cost_usd: number) => ({
    slug, name: slug, provider: "Test", url: `https://artificialanalysis.ai/models/${slug}`, cost_usd,
  });
  const older = { ...cost("removed", 2), profile_captured_at: "2026-11-01" };
  const previous = {
    captured_at: "2026-12-11T12:00:00Z",
    records: [older, cost("unpriced", 3), cost("updated", 4)],
  };
  const current = { captured_at: "2026-12-19T12:00:00Z", records: [cost("updated", 0), cost("new", 5)] };
  const slugs = ["updated", "new", "unpriced", "never-priced"];
  const merged = mergeIndexCosts(current, slugs, previous);
  assert.deepEqual(merged, {
    model_count: 5, cost_count: 4, carried_forward_count: 2,
    records: [
      { ...cost("updated", 0), profile_captured_at: "2026-12-19" },
      { ...cost("new", 5), profile_captured_at: "2026-12-19" },
      older,
      { ...cost("unpriced", 3), profile_captured_at: "2026-12-11" },
    ],
  });
  assert.deepEqual(mergeIndexCosts(current, slugs, { ...merged, captured_at: current.captured_at }), merged);
});
