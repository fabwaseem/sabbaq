import { describe, expect, it } from "vitest";
import {
  PLAN_LIMITS,
  billingActive,
  billingStarted,
  effectiveShadow,
  planLimits,
  planOf,
  trialDaysLeft,
  trialEndFrom,
  trialExpired,
} from "../src";

describe("plan limits", () => {
  it("matches the approved plan table", () => {
    expect(PLAN_LIMITS.trial).toEqual({ agents: 5, numbers: 1, conversations: 100, llmMonthlyCapUsd: 10 });
    expect(PLAN_LIMITS.starter).toMatchObject({ agents: 5, numbers: 1, conversations: 300 });
    expect(PLAN_LIMITS.growth).toMatchObject({ agents: 20, numbers: 1, conversations: 1000 });
    expect(PLAN_LIMITS.scale).toMatchObject({ agents: null, numbers: 3, conversations: 3000 });
  });

  it("treats an unknown or missing plan as the trial", () => {
    expect(planOf(null)).toBe("trial");
    expect(planOf(" Growth ")).toBe("growth");
    expect(planOf("constructor")).toBe("trial");
    expect(planLimits("toString")).toBe(PLAN_LIMITS.trial);
  });

  it("only lets an active subscription reply without approval", () => {
    expect(billingActive("active")).toBe(true);
    for (const status of ["trialing", "past_due", "paused", "canceled", null]) expect(billingActive(status)).toBe(false);
    expect(billingStarted("trialing")).toBe(true);
    expect(billingStarted(null)).toBe(false);
    expect(billingStarted("free")).toBe(false);
  });

  it("runs the trial for 14 days and reports days left", () => {
    const start = new Date("2026-10-09T10:00:00Z");
    const end = trialEndFrom(start);
    expect(end.toISOString()).toBe("2026-10-23T10:00:00.000Z");
    expect(trialDaysLeft(end, start)).toBe(14);
    expect(trialDaysLeft(end, new Date("2026-10-23T09:00:00Z"))).toBe(1);
    expect(trialDaysLeft(end, new Date("2026-10-24T00:00:00Z"))).toBe(0);
    expect(trialDaysLeft(null)).toBeNull();
    expect(trialExpired({ billingStatus: "trialing", trialEndsAt: end }, new Date("2026-10-23T10:00:00Z"))).toBe(true);
    expect(trialExpired({ billingStatus: "trialing", trialEndsAt: end }, start)).toBe(false);
    expect(trialExpired({ billingStatus: "active", trialEndsAt: end }, new Date("2027-01-01"))).toBe(false);
  });

  it("forces shadow without overwriting the owner's choice", () => {
    expect(effectiveShadow({ shadowMode: false, shadowForced: true })).toBe(true);
    expect(effectiveShadow({ shadowMode: false, shadowForced: false })).toBe(false);
    expect(effectiveShadow({ shadowMode: true })).toBe(true);
  });
});
