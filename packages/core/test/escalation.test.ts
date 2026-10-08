import { describe, expect, it } from "vitest";
import { escalationUpdate } from "../src";

describe("manager escalation", () => {
  it("matches default complaint words in English and Arabic and stays quiet the second time", () => {
    const first = escalationUpdate({
      text: "I have a complaint",
      keywords: null,
      budgetMinAed: null,
      budgetMaxAed: null,
      vipBudgetAed: null,
      already: null,
    });
    expect(first.notify).toBe("complaint: complaint");
    const again = escalationUpdate({
      text: "still a complaint",
      keywords: null,
      budgetMinAed: null,
      budgetMaxAed: null,
      vipBudgetAed: null,
      already: first.reason,
    });
    expect(again.notify).toBeNull();
    const arabic = escalationUpdate({
      text: "عندي شكوى",
      keywords: null,
      budgetMinAed: null,
      budgetMaxAed: null,
      vipBudgetAed: null,
      already: null,
    });
    expect(arabic.notify).toContain("شكوى");
  });

  it("uses a saved list and a VIP ceiling, and leaves the threshold off at null", () => {
    expect(
      escalationUpdate({
        text: "I have a complaint",
        keywords: ["zebra"],
        budgetMinAed: null,
        budgetMaxAed: 500_000,
        vipBudgetAed: null,
        already: null,
      }).notify,
    ).toBeNull();
    const vip = escalationUpdate({
      text: "budget noted",
      keywords: [],
      budgetMinAed: 4_000_000,
      budgetMaxAed: null,
      vipBudgetAed: 3_000_000,
      already: null,
    });
    expect(vip.notify).toBe("vip budget");
    expect(
      escalationUpdate({
        text: "fine",
        keywords: [],
        budgetMinAed: null,
        budgetMaxAed: 1_000_000,
        vipBudgetAed: 3_000_000,
        already: null,
      }).notify,
    ).toBeNull();
  });
});
