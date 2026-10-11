import { describe, expect, it } from "vitest";
import { strictMedian } from "@sabbaq/core";
import { buildRollup, monthlyEquivalentUsd, replaceRollupDay, type RollupSource } from "../src/modules/admin/rollup";

const day = "2026-10-10";
const inside = new Date("2026-10-10T08:00:00+04:00");
const outside = new Date("2026-10-09T08:00:00+04:00");

function source(extra?: Partial<RollupSource>): RollupSource {
  return {
    workspaces: [
      { id: "ws_active", plan: "growth", billingStatus: "active", createdAt: outside },
      { id: "ws_due", plan: "growth", billingStatus: "past_due", createdAt: outside },
    ],
    users: [],
    conversations: [
      { id: "c1", workspaceId: "ws_active", firstInboundAt: inside, firstReplyAt: new Date(inside.getTime() + 60_000), isTest: false },
      { id: "c2", workspaceId: "ws_active", firstInboundAt: inside, firstReplyAt: new Date(inside.getTime() + 180_000), isTest: false },
      { id: "c_test", workspaceId: "ws_active", firstInboundAt: inside, firstReplyAt: inside, isTest: true },
      { id: "c_out", workspaceId: "ws_active", firstInboundAt: outside, isTest: false },
    ],
    messages: [],
    costs: [],
    audits: [],
    ...extra,
  };
}

describe("admin rollup", () => {
  it("counts the leads you can add by hand and ignores test rows", () => {
    const row = buildRollup(day, source());
    expect(row.leads).toBe(2);
    expect(row.medianFirstReplyMs).toBe(strictMedian([60_000, 180_000])?.ms);
    expect(row.mrrUsd).toBe(monthlyEquivalentUsd({ plan: "growth", billingStatus: "active" }));
    expect(monthlyEquivalentUsd({ plan: "growth", billingStatus: "past_due" })).toBe(0);
    expect(row.workspaces.find((item) => item.workspaceId === "ws_due")?.revenueUsd).toBe(0);
  });

  it("replaces a day instead of doubling it", () => {
    const first = buildRollup(day, source());
    const second = buildRollup(day, source());
    const stored = replaceRollupDay(replaceRollupDay([], first), second);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.leads).toBe(2);
  });
});
