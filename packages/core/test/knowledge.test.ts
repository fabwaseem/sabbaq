import { describe, expect, it } from "vitest";
import {
  chunkKnowledge,
  documentLanguage,
  embeddingCostUsd,
  estimateTokens,
  faqKnowledgeText,
  normalize,
  searchText,
  stripTatweel,
} from "../src";

describe("knowledge text", () => {
  it("strips tatweel for search without changing normalize", () => {
    expect(stripTatweel("مـــرحبا")).toBe("مرحبا");
    expect(searchText("مـــرحبـا بكم")).toBe("مرحبا بكم");
    expect(normalize("مـرحبا")).toBe("مـرحبا");
  });

  it("labels the language, with mixed when both scripts carry weight", () => {
    expect(documentLanguage("Service charge is AED 18")).toBe("en");
    expect(documentLanguage("رسوم الخدمة ١٨ درهم للقدم")).toBe("ar");
    expect(documentLanguage("Service charge رسوم الخدمة")).toBe("mixed");
    expect(documentLanguage("12345")).toBe("en");
  });

  it("estimates tokens and embedding cost", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("one two three")).toBe(4);
    expect(estimateTokens("رسوم الخدمة")).toBeGreaterThanOrEqual(2);
    expect(embeddingCostUsd(1_000_000)).toBeCloseTo(0.13);
    expect(embeddingCostUsd(-5)).toBe(0);
  });
});

describe("chunkKnowledge", () => {
  it("keeps a short note as one chunk with its search form", () => {
    const [chunk, ...rest] = chunkKnowledge("Viewings run every day from 9am.\n\nCall us to book.");
    expect(rest).toEqual([]);
    expect(chunk).toMatchObject({ ordinal: 0, text: "Viewings run every day from 9am.\n\nCall us to book." });
    expect(chunk?.textNorm).toBe("viewings run every day from 9am. call us to book.");
  });

  it("starts each chunk with its heading", () => {
    const text = ["# Payment plan", "70/30 with 70% during construction.", "## Fees", "Service charge is AED 18 per sq ft."].join("\n\n");
    const chunks = chunkKnowledge(text);
    expect(chunks.map((chunk) => chunk.text)).toEqual([
      "Payment plan\n70/30 with 70% during construction.",
      "Fees\nService charge is AED 18 per sq ft.",
    ]);
  });

  it("splits long text under the target with overlap, and never inside a number", () => {
    const sentence = "The two bedroom unit on the twelfth floor is priced at AED 1 150 000 with a sea view";
    const text = `# Marina tower\n\n${Array.from({ length: 40 }, () => sentence).join(" ")}`;
    const chunks = chunkKnowledge(text, { targetTokens: 80, overlapTokens: 20 });
    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks) {
      expect(chunk.text.startsWith("Marina tower\n")).toBe(true);
      expect(chunk.tokenCount).toBeLessThanOrEqual(80 + 25);
      const body = chunk.text.split("\n").slice(1).join(" ");
      expect(body).not.toMatch(/^(1 )?150 000|^000\b|AED 1 150$|AED 1$|AED$/);
    }
    const second = chunks[1]!.text.split("\n").slice(1).join(" ");
    const firstBody = chunks[0]!.text.split("\n").slice(1).join(" ");
    expect(firstBody.endsWith(second.split(" ").slice(0, 3).join(" ")) || firstBody.includes(second.split(" ").slice(0, 3).join(" "))).toBe(true);
  });

  it("keeps a giant unbroken number run in one piece rather than cutting it", () => {
    const run = Array.from({ length: 300 }, (_, index) => String(index % 10)).join(" ");
    const chunks = chunkKnowledge(`Prices ${run} end`, { targetTokens: 60, overlapTokens: 0 });
    const joined = chunks.map((chunk) => chunk.text).join(" ");
    expect(joined).toContain(run);
  });

  it("drops tatweel from the shown text too, and returns nothing for blank input", () => {
    expect(chunkKnowledge("رسـوم الخدمة ١٨ درهم")[0]?.text).toBe("رسوم الخدمة ١٨ درهم");
    expect(chunkKnowledge("  \n\n ")).toEqual([]);
  });
});

describe("faqKnowledgeText", () => {
  it("makes one chunk per answered FAQ with the label as heading", () => {
    const text = faqKnowledgeText([
      { label: "Service charge", answerEn: "Depends on the building.", answerAr: "تختلف حسب المبنى.", keywords: [] },
      { label: "Empty", answerEn: " ", answerAr: "", keywords: [] },
      { label: "Viewings", answerEn: "Every day.", answerAr: "", keywords: ["viewing"] },
    ]);
    const chunks = chunkKnowledge(text);
    expect(chunks.map((chunk) => chunk.text)).toEqual([
      "Service charge\nDepends on the building.\n\nتختلف حسب المبنى.",
      "Viewings\nEvery day.",
    ]);
    expect(faqKnowledgeText(null)).toBe("");
  });
});
