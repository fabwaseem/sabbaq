import { describe, expect, it } from "vitest";
import {
  KNOWLEDGE_CAPS,
  PLAN_LIMITS,
  knowledgeCapsFor,
  addMonths,
  billingActive,
  foundingSignupOpen,
  foundingSpotsLeft,
  pastDueGraceOver,
  trialDraftGraceOver,
  billingStarted,
  effectiveShadow,
  overageBlocks,
  conversationAllowance,
  planLimits,
  planOf,
  workspacePlanLimits,
  previousMonthLabel,
  trialDaysLeft,
  trialEndFrom,
  trialExpired,
  usageThresholdsReached,
} from "../src";

describe("founding and dunning", () => {
  it("counts spots down from the table and closes after 31 Dec 2026 in Dubai", () => {
    const before = new Date("2026-12-31T19:59:00Z");
    expect(foundingSpotsLeft(0, before)).toBe(10);
    expect(foundingSpotsLeft(7, before)).toBe(3);
    expect(foundingSpotsLeft(12, before)).toBe(0);
    expect(foundingSpotsLeft(0, new Date("2026-12-31T20:00:00Z"))).toBe(0);
  });

  it("flags a self-serve workspace founding while fewer than 10 exist, through 31 Dec 2026 in Dubai", () => {
    const open = new Date("2026-12-31T19:59:59Z");
    const closed = new Date("2026-12-31T20:00:00Z");
    expect(foundingSignupOpen(0, open)).toBe(true);
    expect(foundingSignupOpen(9, open)).toBe(true);
    expect(foundingSignupOpen(10, open)).toBe(false);
    expect(foundingSignupOpen(0, closed)).toBe(false);
    expect(foundingSignupOpen(3, new Date("2026-10-10T12:00:00Z"))).toBe(true);
  });

  it("adds calendar months without overflowing short months", () => {
    expect(addMonths(new Date("2026-11-15T10:00:00Z"), 12).toISOString()).toBe("2027-11-15T10:00:00.000Z");
    expect(addMonths(new Date("2027-01-31T00:00:00Z"), 1).toISOString()).toBe("2027-02-28T00:00:00.000Z");
    expect(addMonths(new Date("2026-12-10T00:00:00Z"), 24).toISOString()).toBe("2028-12-10T00:00:00.000Z");
  });

  it("forces shadow from day 3 of past_due, not day 2", () => {
    const since = new Date("2026-11-01T00:00:00Z");
    expect(pastDueGraceOver(since, new Date("2026-11-03T00:00:00Z"))).toBe(false);
    expect(pastDueGraceOver(since, new Date("2026-11-04T00:00:00Z"))).toBe(true);
    expect(pastDueGraceOver(null)).toBe(false);
  });

  it("keeps trial drafts for 7 days after the trial ends", () => {
    const end = new Date("2026-10-16T00:00:00Z");
    expect(trialDraftGraceOver(end, new Date("2026-10-22T23:59:59Z"))).toBe(false);
    expect(trialDraftGraceOver(end, new Date("2026-10-23T00:00:00Z"))).toBe(true);
    expect(trialDraftGraceOver(null)).toBe(false);
  });
});

describe("usage and overage", () => {
  it("rounds extra conversations up to whole blocks of 100", () => {
    expect(overageBlocks(150, 300)).toBe(0);
    expect(overageBlocks(300, 300)).toBe(0);
    expect(overageBlocks(301, 300)).toBe(1);
    expect(overageBlocks(350, 300)).toBe(1);
    expect(overageBlocks(401, 300)).toBe(2);
    expect(overageBlocks(10_000, null)).toBe(0);
  });

  it("reports the 80% and 100% thresholds, and only 100% on a trial", () => {
    expect(usageThresholdsReached(239, 300)).toEqual([]);
    expect(usageThresholdsReached(240, 300)).toEqual([80]);
    expect(usageThresholdsReached(300, 300)).toEqual([80, 100]);
    expect(usageThresholdsReached(5, null)).toEqual([]);
    expect(usageThresholdsReached(80, 100, true)).toEqual([]);
    expect(usageThresholdsReached(100, 100, true)).toEqual([100]);
  });

  it("steps back a month across the year", () => {
    expect(previousMonthLabel("2027-01")).toBe("2026-12");
    expect(previousMonthLabel("2026-11")).toBe("2026-10");
  });
});

describe("plan limits", () => {
  it("matches the approved plan table", () => {
    expect(PLAN_LIMITS.trial).toEqual({ agents: 5, numbers: 1, conversations: 100, llmMonthlyCapUsd: 10 });
    expect(PLAN_LIMITS.starter).toMatchObject({ agents: 5, numbers: 1, conversations: 300 });
    expect(PLAN_LIMITS.growth).toMatchObject({ agents: 20, numbers: 1, conversations: 1000 });
    expect(PLAN_LIMITS.scale).toMatchObject({ agents: null, numbers: 3, conversations: 3000 });
  });

  it("keeps trial caps until go-live, then uses the paid plan", () => {
    expect(workspacePlanLimits({ plan: "trial", founding: false, billingStatus: "trialing" })).toEqual(PLAN_LIMITS.trial);
    expect(workspacePlanLimits({ plan: "trial", founding: true, billingStatus: "trialing" })).toEqual({
      agents: null,
      numbers: 1,
      conversations: 100,
      llmMonthlyCapUsd: 10,
    });
    expect(workspacePlanLimits({ plan: "starter", founding: true, billingStatus: "active" })).toEqual(PLAN_LIMITS.starter);
    expect(workspacePlanLimits({ plan: "growth", billingStatus: "active" })).toMatchObject({ agents: 20, numbers: 1, conversations: 1000 });
    expect(workspacePlanLimits({ plan: "scale", founding: true, billingStatus: "active" })).toMatchObject({
      agents: null,
      numbers: 3,
      conversations: 3000,
    });
  });

  it("counts a trial past 100 without an overage charge, and bills a paid plan", () => {
    expect(conversationAllowance(150, { plan: "trial", billingStatus: "trialing" })).toEqual({ cap: 100, overageBlocks: 0, soft: true });
    expect(conversationAllowance(150, { plan: "trial", founding: true, billingStatus: "trialing" })).toEqual({
      cap: 100,
      overageBlocks: 0,
      soft: true,
    });
    expect(conversationAllowance(301, { plan: "starter", billingStatus: "active" })).toEqual({ cap: 300, overageBlocks: 1, soft: false });
    expect(conversationAllowance(1000, { plan: "growth", founding: true, billingStatus: "active" }).overageBlocks).toBe(0);
    expect(conversationAllowance(1001, { plan: "growth", billingStatus: "active" }).overageBlocks).toBe(1);
  });

  it("gives a trial the small knowledge caps and a paid plan its own, with every feature still on", () => {
    expect(KNOWLEDGE_CAPS.trial).toEqual({ sources: 10, chunks: 500, filePages: 20, crawlPages: 20 });
    expect(KNOWLEDGE_CAPS.starter.chunks).toBeGreaterThan(KNOWLEDGE_CAPS.trial.chunks);
    expect(KNOWLEDGE_CAPS.growth.chunks).toBeGreaterThan(KNOWLEDGE_CAPS.starter.chunks);
    expect(KNOWLEDGE_CAPS.scale.chunks).toBeGreaterThan(KNOWLEDGE_CAPS.growth.chunks);
    expect(KNOWLEDGE_CAPS.enterprise.chunks).toBeGreaterThan(KNOWLEDGE_CAPS.scale.chunks);
    expect(knowledgeCapsFor({ plan: "growth", billingStatus: "trialing", founding: true })).toEqual(KNOWLEDGE_CAPS.trial);
    expect(knowledgeCapsFor({ plan: "growth", billingStatus: "active", founding: true })).toEqual(KNOWLEDGE_CAPS.growth);
    expect(knowledgeCapsFor({ plan: "scale", billingStatus: "active" })).toEqual(KNOWLEDGE_CAPS.scale);
    expect(knowledgeCapsFor({})).toEqual(KNOWLEDGE_CAPS.trial);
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
