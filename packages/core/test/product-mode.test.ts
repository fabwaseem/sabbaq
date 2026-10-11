import { describe, expect, it } from "vitest";
import { demoSeedEnabled, productMode, schedulerEnabled, sharedDemoPasswordAccepted } from "../src/access/product-mode";

describe("PRODUCT_MODE", () => {
  it("stays off unless the flag is an explicit on value", () => {
    expect(productMode({})).toBe(false);
    expect(productMode({ PRODUCT_MODE: "" })).toBe(false);
    expect(productMode({ PRODUCT_MODE: "0" })).toBe(false);
    expect(productMode({ PRODUCT_MODE: "false" })).toBe(false);
    expect(productMode({ PRODUCT_MODE: "no" })).toBe(false);
    expect(productMode({ PRODUCT_MODE: "off" })).toBe(false);
    expect(productMode({ PRODUCT_MODE: "  " })).toBe(false);
    expect(productMode({ PRODUCT_MODE: "1" })).toBe(true);
    expect(productMode({ PRODUCT_MODE: "true" })).toBe(true);
    expect(productMode({ PRODUCT_MODE: "YES" })).toBe(true);
    expect(productMode({ PRODUCT_MODE: "on" })).toBe(true);
  });

  it("accepts the shared demo password only while product mode is off", () => {
    expect(sharedDemoPasswordAccepted("demo", {})).toBe(true);
    expect(sharedDemoPasswordAccepted("nope", {})).toBe(false);
    expect(sharedDemoPasswordAccepted("desk", { DEMO_PASSWORD: "desk" })).toBe(true);
    expect(sharedDemoPasswordAccepted("demo", { DEMO_PASSWORD: "" })).toBe(true);
    expect(sharedDemoPasswordAccepted("", { DEMO_PASSWORD: "" })).toBe(false);
    expect(sharedDemoPasswordAccepted("demo", { PRODUCT_MODE: "1", DEMO_PASSWORD: "demo" })).toBe(false);
    expect(sharedDemoPasswordAccepted("desk", { PRODUCT_MODE: "true", DEMO_PASSWORD: "desk" })).toBe(false);
  });

  it("keeps the demo seed on unless product mode is on", () => {
    expect(demoSeedEnabled({})).toBe(true);
    expect(demoSeedEnabled({ PRODUCT_MODE: "1" })).toBe(false);
  });
});

describe("SCHEDULER_ENABLED", () => {
  it("defaults on and turns off only for an explicit off value", () => {
    expect(schedulerEnabled({})).toBe(true);
    expect(schedulerEnabled({ SCHEDULER_ENABLED: "" })).toBe(true);
    expect(schedulerEnabled({ SCHEDULER_ENABLED: "1" })).toBe(true);
    expect(schedulerEnabled({ SCHEDULER_ENABLED: "true" })).toBe(true);
    expect(schedulerEnabled({ SCHEDULER_ENABLED: "false" })).toBe(false);
    expect(schedulerEnabled({ SCHEDULER_ENABLED: "0" })).toBe(false);
    expect(schedulerEnabled({ SCHEDULER_ENABLED: "off" })).toBe(false);
    expect(schedulerEnabled({ SCHEDULER_ENABLED: "NO" })).toBe(false);
  });
});
