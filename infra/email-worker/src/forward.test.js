import assert from "node:assert/strict";
import test from "node:test";
import { inboundForwardDecision } from "./index.js";

test("only HTTP 400 is a permanent bounce", () => {
  assert.equal(inboundForwardDecision(200), "done");
  assert.equal(inboundForwardDecision(204), "done");
  assert.equal(inboundForwardDecision(400), "reject");
  for (const status of [401, 404, 413, 429, 500, 502, 503]) {
    assert.equal(inboundForwardDecision(status), "retry", String(status));
  }
});
