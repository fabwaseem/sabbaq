import assert from "node:assert/strict";
import test from "node:test";
import { healthResponse } from "../src/lib/health.ts";
import { isOpenAppPath } from "../src/lib/open-paths.ts";

test("api health is public and reports draining without a store", async () => {
  assert.equal(isOpenAppPath("/api/health"), true);
  delete (globalThis as { __sabbaqDraining?: boolean }).__sabbaqDraining;
  const ok = await healthResponse();
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("cache-control"), "no-store");
  assert.deepEqual(await ok.json(), { status: "ok" });
  (globalThis as { __sabbaqDraining?: boolean }).__sabbaqDraining = true;
  const draining = await healthResponse();
  assert.equal(draining.status, 503);
  assert.deepEqual(await draining.json(), { status: "draining" });
  delete (globalThis as { __sabbaqDraining?: boolean }).__sabbaqDraining;
});
