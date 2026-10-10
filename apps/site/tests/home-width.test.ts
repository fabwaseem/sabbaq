import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("home width at 1280", () => {
  it("stacks the revamp guarantee card so a long line cannot widen the page", () => {
    const css = readFileSync(path.join(__dirname, "../src/styles/revamp.css"), "utf8");
    const block = css.match(/\.guarantee\s*\{[^}]*\}/)?.[0] ?? "";
    expect(block).toContain("display: block");
    expect(block).not.toContain("grid-template-columns: auto");
  });
});
