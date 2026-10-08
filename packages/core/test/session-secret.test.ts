import { describe, expect, it } from "vitest";
import { resolveSessionSecret } from "../src";

describe("session secret", () => {
  it("refuses a short or missing secret in production and keeps the local fallback otherwise", () => {
    expect(() => resolveSessionSecret({ NODE_ENV: "production", SESSION_SECRET: "" })).toThrow(/32 characters/);
    expect(() => resolveSessionSecret({ NODE_ENV: "production", SESSION_SECRET: "too-short" })).toThrow(/32 characters/);
    const long = "x".repeat(32);
    expect(resolveSessionSecret({ NODE_ENV: "production", SESSION_SECRET: long })).toBe(long);
    expect(resolveSessionSecret({ NODE_ENV: "development", SESSION_SECRET: "" })).toBe("dev-session-secret");
  });
});
