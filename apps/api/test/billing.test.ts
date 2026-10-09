import { HttpException } from "@nestjs/common";
import { goLiveReport, type GoLiveFacts } from "@sabbaq/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BillingService } from "../src/billing";
import { DeskService } from "../src/desk.service";
import { GeminiService } from "../src/gemini";
import type { OnboardingService } from "../src/onboarding";
import type { PrismaService } from "../src/prisma.service";
import type { ResolvedWorkspace } from "../src/tenancy";
import { fromWorkspace } from "../src/tenancy";
import type { WhatsAppService } from "../src/whatsapp";

const DAY = 24 * 60 * 60 * 1000;
const previousMode = process.env.PRODUCT_MODE;

afterEach(() => {
  vi.restoreAllMocks();
  if (previousMode === undefined) delete process.env.PRODUCT_MODE;
  else process.env.PRODUCT_MODE = previousMode;
});

type Row = {
  id: string;
  plan: string | null;
  billingStatus: string | null;
  paidUntil: Date | null;
  trialEndsAt: Date | null;
  shadowForced: boolean;
  shadowMode: boolean;
  llmMonthlyCapUsd: number | null;
};

function billingDb(rows: Row[]) {
  const matches = (row: Row, where: Record<string, unknown>) =>
    Object.entries(where).every(([key, value]) => {
      const field = row[key as keyof Row];
      if (value && typeof value === "object" && "lte" in value) return field instanceof Date && field.getTime() <= (value as { lte: Date }).lte.getTime();
      return field === value;
    });
  return {
    rows,
    workspace: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const row = rows.find((item) => item.id === where.id);
        return row ? { ...row } : null;
      },
      findMany: async ({ where }: { where: Record<string, unknown> }) => rows.filter((row) => matches(row, where)).map((row) => ({ id: row.id })),
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<Row> }) => {
        const hit = rows.filter((row) => matches(row, where));
        for (const row of hit) Object.assign(row, data);
        return { count: hit.length };
      },
    },
  };
}

function row(id: string, fields: Partial<Row> = {}): Row {
  return { id, plan: null, billingStatus: null, paidUntil: null, trialEndsAt: null, shadowForced: false, shadowMode: false, llmMonthlyCapUsd: null, ...fields };
}

describe("shadow trial", () => {
  it("sets the trial columns once, and refuses a second trial after it ended", async () => {
    const db = billingDb([row("ws-1", { llmMonthlyCapUsd: 200 }), row("ws-2", { billingStatus: "canceled", plan: "trial" })]);
    const billing = new BillingService(db as unknown as PrismaService);
    const now = new Date("2026-10-09T10:00:00Z");

    const started = await billing.startTrial("ws-1", now);
    expect(started).toMatchObject({ plan: "trial", status: "trialing", trialEndsAt: "2026-10-23T10:00:00.000Z", trialDaysLeft: 14, checkoutEnabled: false });
    expect(started.limits).toMatchObject({ agents: 5, numbers: 1, conversations: 100 });
    expect(db.rows[0]).toMatchObject({ plan: "trial", billingStatus: "trialing", llmMonthlyCapUsd: 10, shadowMode: true });
    expect(db.rows[0].paidUntil?.toISOString()).toBe("2026-10-23T10:00:00.000Z");

    const again = await billing.startTrial("ws-1", new Date(now.getTime() + 3 * DAY));
    expect(again.trialEndsAt).toBe("2026-10-23T10:00:00.000Z");
    expect(again.trialDaysLeft).toBe(11);

    const used = await failure(() => billing.startTrial("ws-2", now));
    expect(used.getStatus()).toBe(409);
    expect(used.getResponse()).toMatchObject({ code: "trial_used" });
  });

  it("ends a lapsed trial as canceled with shadow forced, and leaves paid and running ones alone", async () => {
    const now = new Date("2026-10-30T00:00:00Z");
    const db = billingDb([
      row("lapsed", { plan: "trial", billingStatus: "trialing", trialEndsAt: new Date(now.getTime() - DAY) }),
      row("running", { plan: "trial", billingStatus: "trialing", trialEndsAt: new Date(now.getTime() + DAY) }),
      row("paid", { plan: "starter", billingStatus: "active", trialEndsAt: new Date(now.getTime() - 10 * DAY) }),
    ]);
    const billing = new BillingService(db as unknown as PrismaService);
    expect(await billing.expireTrials(now)).toBe(1);
    expect(db.rows[0]).toMatchObject({ billingStatus: "canceled", shadowForced: true, plan: "trial" });
    expect(db.rows[1]).toMatchObject({ billingStatus: "trialing", shadowForced: false });
    expect(db.rows[2]).toMatchObject({ billingStatus: "active", shadowForced: false });
    expect(await billing.expireTrials(now)).toBe(0);
  });

  it("starts the trial from the desk and closes the billing step", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = billingDb([row("ws-1")]);
    const desk = new DeskService(db as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
    const complete = vi.fn(async () => ({ completed: ["billing"] }));
    Object.assign(desk as unknown as { progress: unknown }, { progress: { complete } });
    const result = await desk.startTrial("ws-1");
    expect(result).toMatchObject({ status: "trialing", onboarding: { completed: ["billing"] } });
    expect(complete).toHaveBeenCalledWith("ws-1", "billing");
  });
});

describe("billing gates", () => {
  const ready: GoLiveFacts = {
    emailVerified: true,
    termsAccepted: true,
    areas: 1,
    licenceNumber: true,
    licenceDeferred: false,
    activeAgents: 1,
    fallbackAgents: 1,
    managerPhone: true,
    approverPhone: true,
    whatsappReady: true,
    billingActive: false,
    billingStarted: true,
    listings: 1,
    missingPermits: 0,
    faqs: 1,
    logo: true,
  };

  it("a trial cannot turn shadow mode off", async () => {
    process.env.PRODUCT_MODE = "1";
    const { desk, update } = settingsDesk({ billingStatus: "trialing", plan: "trial", shadowMode: true }, ready);
    const error = await failure(() => desk.updateSettings({ shadowMode: false }, "ws-1"));
    expect(error.getStatus()).toBe(403);
    expect(error.getResponse()).toMatchObject({ code: "billing_required", field: "shadowMode" });
    expect(update).not.toHaveBeenCalled();
  });

  it("forced shadow refuses going live and keeps the owner's own choice when the form echoes it", async () => {
    process.env.PRODUCT_MODE = "1";
    const forced = settingsDesk({ billingStatus: "canceled", plan: "trial", shadowMode: false, shadowForced: true }, ready);
    expect((await failure(() => forced.desk.updateSettings({ shadowMode: false }, "ws-1"))).getResponse()).toMatchObject({ code: "billing_required" });

    await forced.desk.updateSettings({ shadowMode: true, slaMinutes: 5 }, "ws-1");
    expect(forced.update).toHaveBeenCalledTimes(1);
    expect(forced.update.mock.calls[0][0].data).toMatchObject({ shadowMode: undefined, slaMinutes: 5 });
  });

  it("an owner cannot raise the LLM cost cap from Settings in product mode", async () => {
    process.env.PRODUCT_MODE = "1";
    const { desk, update } = settingsDesk({ billingStatus: "trialing", plan: "trial", shadowMode: true }, ready);
    await desk.updateSettings({ llmMonthlyCapUsd: 500 }, "ws-1");
    expect(update.mock.calls[0][0].data.llmMonthlyCapUsd).toBeUndefined();
  });

  it("the sixth active agent on the trial returns plan_limit, and Scale has no cap", async () => {
    process.env.PRODUCT_MODE = "1";
    for (const [plan, expectLimit] of [
      ["trial", true],
      [null, true],
      ["scale", false],
    ] as const) {
      const agents = Array.from({ length: 5 }, (_, index) => ({ id: `a${index}`, phone: `+97150000000${index}`, active: true, sortOrder: index, isFallback: false }));
      const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "a-new", ...data }));
      const prisma = { agent: { findMany: async () => agents, create, update: vi.fn() } };
      const desk = new DeskService(prisma as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
      vi.spyOn(desk, "getSettings").mockResolvedValue(workspace({ plan }));
      const attempt = desk.createAgent({ name: "Sixth", phone: "+971509999999", languages: ["en"], areas: [] }, "ws-1");
      if (expectLimit) {
        const error = await failure(() => attempt);
        expect(error.getStatus()).toBe(402);
        expect(error.getResponse()).toMatchObject({ code: "plan_limit", field: "agents", limit: 5 });
        expect(create).not.toHaveBeenCalled();
      } else {
        await attempt;
        expect(create).toHaveBeenCalledTimes(1);
      }
    }
  });

  function settingsDesk(fields: Record<string, unknown>, facts: GoLiveFacts) {
    const update = vi.fn(async (_args: { where: unknown; data: Record<string, unknown> }) => ({}));
    const prisma = { workspace: { update } };
    const desk = new DeskService(prisma as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
    vi.spyOn(desk, "getSettings").mockResolvedValue(workspace(fields));
    Object.assign(desk as unknown as { progress: unknown }, {
      progress: { goLive: async () => goLiveReport(facts), trackLiveBlocked: async () => undefined, trackLive: async () => undefined },
    });
    return { desk, update };
  }
});

function workspace(fields: Record<string, unknown>): ResolvedWorkspace {
  return fromWorkspace({
    id: "ws-1",
    slug: "ws-1",
    name: "Desk",
    brandName: "Desk",
    languages: ["en"],
    timezone: "Asia/Dubai",
    businessHours: null,
    slotRules: null,
    slaMinutes: 10,
    shadowMode: true,
    managerName: "Sara",
    managerPhone: "+971501112222",
    rrCursor: 0,
    beforeMedianMinutes: 0,
    beforeUnansweredPct: 0,
    beforeSlowPct: 0,
    beforeLeadsPerMonth: 0,
    beforeCostPerLeadAed: 0,
    areas: [{ name: "Marina", slug: "marina" }],
    fixedDemoSlots: false,
    simulatorEnabled: false,
    webhookOverride: false,
    ...fields,
  } as Parameters<typeof fromWorkspace>[0]);
}

async function failure(run: () => Promise<unknown>): Promise<HttpException> {
  try {
    await run();
  } catch (error) {
    if (error instanceof HttpException) return error;
    throw error;
  }
  throw new Error("expected the call to fail");
}
