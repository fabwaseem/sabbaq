import { describe, expect, it } from "vitest";
import { detectLanguage } from "../src/leads/language";
import { extractFromText } from "../src/leads/extract";
import { EVAL_CASES } from "./eval-set";

describe("eval set", () => {
  it("covers at least 30 bilingual messages", () => {
    expect(EVAL_CASES.length).toBeGreaterThanOrEqual(30);
    expect(EVAL_CASES.some((row) => row.language === "ar")).toBe(true);
    expect(EVAL_CASES.some((row) => row.guardrail === "negotiate")).toBe(true);
    expect(EVAL_CASES.some((row) => row.guardrail === "off_topic")).toBe(true);
  });

  it("extracts the fields each sample is labelled with", () => {
    for (const row of EVAL_CASES) {
      expect(detectLanguage(row.text), row.id).toBe(row.language);
      const extracted = extractFromText(row.text);
      if (row.intent) expect(extracted.intent, row.id).toBe(row.intent);
      if (row.area) expect(extracted.area, row.id).toBe(row.area);
      if (row.bedrooms != null) expect(extracted.bedrooms, row.id).toBe(row.bedrooms);
      if (row.financing) expect(extracted.financing, row.id).toBe(row.financing);
    }
  });
});
