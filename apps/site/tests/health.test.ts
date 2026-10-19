import { afterEach, describe, expect, it } from "vitest";
import { healthResponse } from "@/lib/health";

afterEach(() => {
  delete (globalThis as { __sabbaqDraining?: boolean }).__sabbaqDraining;
});

describe("health", () => {
  it("returns ok, then draining, and does not cache", async () => {
    const ok = await healthResponse();
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("no-store");
    expect(await ok.json()).toEqual({ status: "ok" });
    (globalThis as { __sabbaqDraining?: boolean }).__sabbaqDraining = true;
    const draining = await healthResponse();
    expect(draining.status).toBe(503);
    expect(await draining.json()).toEqual({ status: "draining" });
  });
});
