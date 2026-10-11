import assert from "node:assert/strict";
import { test } from "node:test";
import { REPLY_BURST_FOR_MS, REPLY_BURST_MS, pollInterval } from "../src/lib/poll-pace.ts";

test("simulator polls quickly only inside the post-send window", () => {
  const now = 1_000_000;
  assert.equal(pollInterval(now, 0, 1200), 1200);
  assert.equal(pollInterval(now, now, 1200), 1200);
  assert.equal(pollInterval(now, now + REPLY_BURST_FOR_MS, 1200), REPLY_BURST_MS);
  assert.equal(pollInterval(now + REPLY_BURST_FOR_MS, now + REPLY_BURST_FOR_MS, 1200), 1200);
  assert.ok(REPLY_BURST_MS >= 250 && REPLY_BURST_MS <= 300);
});
