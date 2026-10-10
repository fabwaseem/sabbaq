import { describe, expect, it } from "vitest";
import { applySiteNumbers, siteNumbers, type SiteNumbers } from "@/lib/site-numbers";
import { slot } from "@/lib/deck";

describe("site numbers", () => {
  it("reproduces the deck at the default config and rewrites a changed price", () => {
    expect(applySiteNumbers("from AED 790/month")).toBe("from AED 790/month");
    expect(applySiteNumbers("Agent SLA 4:12")).toBe("Agent SLA 4:12");
    expect(applySiteNumbers("alarm at 5:00")).toBe("alarm at 5:00");
    const changed = {
      ...siteNumbers,
      plans: { ...siteNumbers.plans, starter: { ...siteNumbers.plans.starter, price: 890 } },
      sla: "4:00",
    } as unknown as SiteNumbers;
    expect(applySiteNumbers("from AED 790/month and AED 790", changed)).toBe("from AED 890/month and AED 890");
    expect(applySiteNumbers("alarm at 5:00 and Agent SLA 4:12", changed)).toBe("alarm at 4:00 and Agent SLA 4:12");
    expect(slot("en", "home.s03.h1")).toBe("Stop losing leads to slow replies.");
    expect(slot("ar", "home.s03.h1")).toBe("لا تخسروا عميلاً بسبب ردٍّ متأخر.");
    expect(slot("en", "home.s03.mock.b5")).toContain("4:12");
    expect(slot("en", "home.s07.badge.soon")).toBe("");
  });
});
