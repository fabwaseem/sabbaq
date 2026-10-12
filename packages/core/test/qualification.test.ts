import { describe, expect, it } from "vitest";
import { nextQuestion } from "../src/leads/qualification";
import { emptyQualification } from "../src/shared/types";

describe("qualification state machine", () => {
  it("asks buyers live or invest after financing, and skips fields already answered", () => {
    const q = emptyQualification();
    expect(nextQuestion(q)).toBe("intent");
    q.intent = "buy";
    expect(nextQuestion(q)).toBe("budget");
    q.budgetMaxAed = 1_500_000;
    q.area = "JVC";
    q.bedrooms = 2;
    expect(nextQuestion(q)).toBe("timeline");
    q.timeline = "this_month";
    expect(nextQuestion(q)).toBe("financing");
    q.financing = "cash";
    expect(nextQuestion(q)).toBe("purpose");
    q.purpose = "live";
    expect(nextQuestion(q)).toBeNull();
  });

  it("asks renters about purpose instead of a mortgage", () => {
    const q = emptyQualification();
    q.intent = "rent";
    q.budgetMaxAed = 90_000;
    q.area = "Business Bay";
    q.bedrooms = 0;
    q.timeline = "1_3_months";
    expect(nextQuestion(q)).toBe("purpose");
    q.purpose = "invest";
    expect(nextQuestion(q)).toBeNull();
  });

  it("does not add a seventh question when a buyer already gave purpose", () => {
    const q = emptyQualification();
    q.intent = "buy";
    q.budgetMaxAed = 2_000_000;
    q.area = "Dubai Marina";
    q.bedrooms = 1;
    q.timeline = "browsing";
    q.purpose = "invest";
    expect(nextQuestion(q)).toBe("financing");
    q.financing = "mortgage";
    expect(nextQuestion(q)).toBeNull();
  });
});
