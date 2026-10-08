import { describe, expect, it } from "vitest";
import { handleTurn } from "../src/engine";
import { matchFaq } from "../src/faq";
import { DEFAULT_QUESTION_STEPS, nextQuestion } from "../src/qualification";
import { emptyQualification, emptyState } from "../src/types";
import { SEED_AGENTS, SEED_LISTINGS } from "../src/seed";

describe("question steps and verbatim FAQs", () => {
  it("keeps today's order when no steps are saved and can reorder or skip", () => {
    const q = emptyQualification();
    q.intent = "buy";
    expect(nextQuestion(q)).toBe("budget");
    expect(nextQuestion(q, null)).toBe("budget");
    const areaFirst = DEFAULT_QUESTION_STEPS.map((step) =>
      step.id === "budget" ? { ...step, enabled: false } : step.id === "area" ? { ...step } : step,
    );
    expect(nextQuestion(q, areaFirst)).toBe("area");
    const withUae = DEFAULT_QUESTION_STEPS.map((step) => (step.id === "uae" ? { ...step, enabled: true } : step));
    q.budgetMaxAed = 1;
    q.area = "JVC";
    q.bedrooms = 1;
    q.timeline = "browsing";
    q.financing = "cash";
    q.purpose = "live";
    expect(nextQuestion(q)).toBeNull();
    expect(nextQuestion(q, withUae)).toBe("uae");
  });

  it("sends the approved answer verbatim and then continues the question", () => {
    const faq = {
      label: "Commission",
      answerEn: "The agent confirms the commission.",
      answerAr: "الوكيل يؤكد العمولة.",
      keywords: ["commission", "عمولة"],
    };
    expect(matchFaq("what is the commission?", [faq])?.label).toBe("Commission");
    expect(matchFaq("hello there", [faq])).toBeNull();
    const turned = handleTurn({
      state: emptyState(),
      input: { text: "what is the commission?" },
      listings: SEED_LISTINGS,
      agents: SEED_AGENTS,
      rrCursor: 0,
      brokerageName: "Palm Crest Properties",
      leadPhone: "+971500000001",
      faq,
    });
    expect(turned.result.lead[0]).toMatchObject({ text: "The agent confirms the commission.", verbatim: true });
    expect(turned.result.lead[1]?.text).toContain("Are you looking to buy or rent?");
    const arabic = handleTurn({
      state: emptyState("ar"),
      input: { text: "كم العمولة؟" },
      listings: SEED_LISTINGS,
      agents: SEED_AGENTS,
      rrCursor: 0,
      brokerageName: "Palm Crest Properties",
      leadPhone: "+971500000001",
      faq,
    });
    expect(arabic.result.lead[0]?.text).toBe("الوكيل يؤكد العمولة.");
  });
});
