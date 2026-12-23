import assert from "node:assert/strict";
import test from "node:test";
import { scoreFormat } from "../src/lib/score-format";

test("only fractional percentages scale, and gaps subtract the displayed scores", () => {
  const pct = scoreFormat("percentage", [.001, 1]);
  assert.equal(pct.score(.001), "0.1%");
  assert.equal(pct.gap(.5006, .5004), "0.1");
  assert.equal(pct.gap(.5004, .5003), "less than 0.1");
  assert.equal(scoreFormat("percentage", [2, .1]).score(.1), "0.1%");
  assert.equal(scoreFormat("signed_index", [.1]).score(-.1), "−0.1");
  const elo = scoreFormat("elo", [1200.5]);
  assert.equal(elo.score(1200.5), "1,201");
  assert.equal(elo.gap(1200.5, 1200.4), "1");
});
