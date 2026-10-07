import { describe, expect, it } from "vitest";
import { classifyGuardrail } from "../src/guardrails";
import { EVAL_CASES } from "./eval-set";

describe("guardrails", () => {
  it("matches every eval case", () => {
    expect(EVAL_CASES.length).toBeGreaterThanOrEqual(30);
    for (const row of EVAL_CASES) {
      expect(classifyGuardrail(row.text), row.id).toBe(row.guardrail);
    }
  });

  it("does not treat a button tap as a guardrail hit", () => {
    expect(classifyGuardrail("Can you do 1.1m?", { selectionId: "intent:buy" })).toBe("ok");
  });

  it("leaves a plain price question on the listing path", () => {
    expect(classifyGuardrail("What's the price of the 2-bed in Palm Vista Tower?")).toBe("ok");
  });
});
