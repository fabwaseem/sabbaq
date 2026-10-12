import { HttpException } from "@nestjs/common";
import { goLiveReport, type GoLiveFacts } from "@sabbaq/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BillingService } from "../src/modules/billing/billing";
import { DeskService } from "../src/modules/desk/desk.service";
import { GeminiService } from "../src/modules/llm/gemini";
import type { OnboardingService } from "../src/modules/onboarding/onboarding";
import type { PrismaService } from "../src/modules/common/prisma.service";
import type { ResolvedWorkspace } from "../src/modules/workspace/tenancy";
import { fromWorkspace } from "../src/modules/workspace/tenancy";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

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
  paddleSubscriptionId?: string | null;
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
  it("refuses a cardless trial and leaves the workspace untouched", async () => {
    const db = billingDb([row("ws-1", { llmMonthlyCapUsd: 200 }), row("ws-2", { billingStatus: "canceled", plan: "trial" })]);
    const billing = new BillingService(db as unknown as PrismaService);
    const used = await failure(() => billing.startTrial("ws-1", new Date("2026-10-09T10:00:00Z")));
    expect(used.getStatus()).toBe(409);
    expect(used.getResponse()).toMatchObject({ code: "card_required" });
    expect(db.rows[0]).toMatchObject({ plan: null, billingStatus: null, llmMonthlyCapUsd: 200 });
    expect(db.rows[1]).toMatchObject({ plan: "trial", billingStatus: "canceled" });
  });

  it("keeps drafts for 7 days after a trial ends, then cancels, and leaves paid and running ones alone", async () => {
    const now = new Date("2026-10-30T00:00:00Z");
    const db = billingDb([
      row("recent", { plan: "trial", billingStatus: "trialing", trialEndsAt: new Date(now.getTime() - DAY) }),
      row("lapsed", { plan: "trial", billingStatus: "trialing", trialEndsAt: new Date(now.getTime() - 8 * DAY) }),
      row("running", { plan: "trial", billingStatus: "trialing", trialEndsAt: new Date(now.getTime() + DAY) }),
      row("paid", { plan: "starter", billingStatus: "active", trialEndsAt: new Date(now.getTime() - 10 * DAY) }),
      row("card", {
        plan: "growth",
        billingStatus: "trialing",
        trialEndsAt: new Date(now.getTime() - DAY),
        paddleSubscriptionId: "sub_card",
      }),
    ]);
    const billing = new BillingService(db as unknown as PrismaService);
    expect(await billing.expireTrials(now)).toBe(2);
    expect(db.rows[0]).toMatchObject({ billingStatus: "trialing", shadowForced: true, plan: "trial" });
    expect(db.rows[1]).toMatchObject({ billingStatus: "canceled", shadowForced: true, plan: "trial" });
    expect(db.rows[2]).toMatchObject({ billingStatus: "trialing", shadowForced: false });
    expect(db.rows[3]).toMatchObject({ billingStatus: "active", shadowForced: false });
    expect(db.rows[4]).toMatchObject({ billingStatus: "trialing", shadowForced: false, paddleSubscriptionId: "sub_card" });
    expect(await billing.expireTrials(now)).toBe(0);
  });

  it("does not start a cardless trial from the desk", async () => {
    process.env.PRODUCT_MODE = "1";
    const db = billingDb([row("ws-1")]);
    const desk = new DeskService(db as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
    const complete = vi.fn(async () => ({ completed: ["billing"] }));
    Object.assign(desk as unknown as { progress: unknown }, { progress: { complete } });
    const used = await failure(() => desk.startTrial("ws-1"));
    expect(used.getStatus()).toBe(409);
    expect(used.getResponse()).toMatchObject({ code: "card_required" });
    expect(complete).not.toHaveBeenCalled();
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

describe("Paddle checkout", () => {
  const keys = [
    "BILLING_CHECKOUT_ENABLED",
    "PADDLE_ENV",
    "PADDLE_API_KEY",
    "PADDLE_CLIENT_TOKEN",
    "PADDLE_PRICE_GROWTH_MONTH",
    "PADDLE_PRICE_GROWTH_YEAR",
    "APP_ORIGIN",
  ] as const;
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  function enable() {
    process.env.BILLING_CHECKOUT_ENABLED = "true";
    process.env.PADDLE_ENV = "sandbox";
    process.env.PADDLE_API_KEY = "pdl_sdbx_apikey_test";
    process.env.PADDLE_CLIENT_TOKEN = "test_client_token";
    process.env.PADDLE_PRICE_GROWTH_MONTH = "pri_growth_month";
    process.env.PADDLE_PRICE_GROWTH_YEAR = "pri_growth_year";
    process.env.APP_ORIGIN = "https://app.example.com";
  }

  function checkoutDb(fields: Record<string, unknown> = {}) {
    const row: Record<string, unknown> = { id: "ws-1", plan: "trial", billingStatus: "trialing", paddleCustomerId: null, paddleSubscriptionId: null, brandName: "Desk Realty", ...fields };
    const checkouts: Array<{ transactionId: string; workspaceId: string }> = [];
    return {
      row,
      checkouts,
      paddleCheckout: {
        create: async ({ data }: { data: { transactionId: string; workspaceId: string } }) => {
          checkouts.push(data);
          return data;
        },
      },
      workspace: {
        findUnique: async () => ({ ...row }),
        updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          const hit = Object.entries(where).every(([key, value]) => key === "id" || row[key] === value);
          if (hit) Object.assign(row, data);
          return { count: hit ? 1 : 0 };
        },
      },
      membership: { findMany: async () => [{ user: { email: "Owner@Example.com" } }] },
    };
  }

  function paddleFetch() {
    const calls: Array<{ url: string; method: string; body: Record<string, unknown>; auth: string | null }> = [];
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      calls.push({ url, method, body, auth: new Headers(init?.headers).get("authorization") });
      if (url.endsWith("/customers")) return Response.json({ data: { id: "ctm_01new" } }, { status: 201 });
      if (url.includes("/prices/")) {
        const ready = url.endsWith("pri_growth_year");
        return Response.json({
          data: {
            id: url.split("/").pop(),
            trial_period: ready ? { interval: "day", frequency: 7, requires_payment_method: true, unit_price: null } : null,
          },
        });
      }
      if (url.endsWith("/transactions")) return Response.json({ data: { id: "txn_01abc" } }, { status: 201 });
      return Response.json({ error: { code: "not_found" } }, { status: 404 });
    }) as typeof fetch;
    return calls;
  }

  it("picks the price id on the server and ignores one sent by the client", async () => {
    enable();
    const db = checkoutDb();
    const calls = paddleFetch();
    const billing = new BillingService(db as unknown as PrismaService);
    const session = await billing.checkout("ws-1", { plan: "growth", interval: "month", priceId: "pri_free" } as never, "admin@sabbaq.com");
    expect(session).toMatchObject({
      transactionId: "txn_01abc",
      plan: "growth",
      interval: "month",
      price: { aed: 1490, usd: 406 },
      clientToken: "test_client_token",
      environment: "sandbox",
      successUrl: "https://app.example.com/billing?checkout=return",
    });
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      "POST https://sandbox-api.paddle.com/customers",
      "GET https://sandbox-api.paddle.com/prices/pri_growth_month",
      "PATCH https://sandbox-api.paddle.com/prices/pri_growth_month",
      "POST https://sandbox-api.paddle.com/transactions",
    ]);
    expect(calls[0].body).toMatchObject({ email: "owner@example.com", name: "Desk Realty" });
    expect(calls[2].body).toEqual({
      trial_period: { interval: "day", frequency: 7, requires_payment_method: true, unit_price: null },
    });
    expect(calls[3].body).toEqual({
      items: [{ price_id: "pri_growth_month", quantity: 1 }],
      customer_id: "ctm_01new",
      custom_data: { workspaceId: "ws-1" },
      collection_mode: "automatic",
    });
    expect(calls[3].auth).toBe("Bearer pdl_sdbx_apikey_test");
    expect(db.row.paddleCustomerId).toBe("ctm_01new");
    expect(db.row.billingStatus).toBe("trialing");
    expect(db.checkouts).toEqual([{ transactionId: "txn_01abc", workspaceId: "ws-1" }]);

    await billing.checkout("ws-1", { plan: "growth", interval: "year" });
    expect(calls.slice(4).map((call) => `${call.method} ${call.url}`)).toEqual([
      "GET https://sandbox-api.paddle.com/prices/pri_growth_year",
      "POST https://sandbox-api.paddle.com/transactions",
    ]);
    expect(calls[5].body.items).toEqual([{ price_id: "pri_growth_year", quantity: 1 }]);
  });

  it("reuses the customer Paddle already has for that email", async () => {
    enable();
    const db = checkoutDb();
    globalThis.fetch = (async (input: unknown) => {
      if (String(input).endsWith("/customers")) {
        return Response.json(
          { error: { type: "request_error", code: "customer_already_exists", detail: "customer email conflicts with customer of id ctm_01existing" } },
          { status: 409 },
        );
      }
      return Response.json({ data: { id: "txn_01abc" } }, { status: 201 });
    }) as typeof fetch;
    await new BillingService(db as unknown as PrismaService).checkout("ws-1", { plan: "growth" });
    expect(db.row.paddleCustomerId).toBe("ctm_01existing");
  });

  it("returns 503 rather than a checkout when the flag, key, or price is missing", async () => {
    const calls = paddleFetch();
    const billing = new BillingService(checkoutDb() as unknown as PrismaService);
    const off = await failure(() => billing.checkout("ws-1", { plan: "growth" }));
    expect(off.getStatus()).toBe(503);
    expect(off.getResponse()).toMatchObject({ code: "checkout_unavailable" });

    enable();
    delete process.env.PADDLE_PRICE_GROWTH_MONTH;
    expect((await failure(() => billing.checkout("ws-1", { plan: "growth" }))).getStatus()).toBe(503);
    enable();
    delete process.env.PADDLE_API_KEY;
    expect((await failure(() => billing.checkout("ws-1", { plan: "growth" }))).getStatus()).toBe(503);
    enable();
    expect((await failure(() => billing.checkout("ws-1", { plan: "scale" }))).getStatus()).toBe(503);
    expect(calls).toHaveLength(0);
  });

  it("refuses an unknown plan, enterprise, and a workspace that already pays", async () => {
    enable();
    const calls = paddleFetch();
    const fresh = new BillingService(checkoutDb() as unknown as PrismaService);
    expect((await failure(() => fresh.checkout("ws-1", { plan: "enterprise" }))).getResponse()).toMatchObject({ code: "invalid_plan" });
    expect((await failure(() => fresh.checkout("ws-1", { plan: "growth", interval: "week" }))).getResponse()).toMatchObject({ field: "interval" });
    const enterprise = new BillingService(checkoutDb({ plan: "enterprise", billingStatus: "active" }) as unknown as PrismaService);
    expect((await failure(() => enterprise.checkout("ws-1", { plan: "growth" }))).getResponse()).toMatchObject({ code: "enterprise_plan" });
    const paying = new BillingService(checkoutDb({ plan: "starter", billingStatus: "active", paddleSubscriptionId: "sub_1" }) as unknown as PrismaService);
    expect((await failure(() => paying.checkout("ws-1", { plan: "growth" }))).getResponse()).toMatchObject({ code: "already_subscribed" });
    expect(calls).toHaveLength(0);
  });

  it("turns a Paddle failure into checkout_failed without leaking the response", async () => {
    enable();
    globalThis.fetch = (async () => Response.json({ error: { code: "forbidden", detail: "invalid api key pdl_sdbx_apikey_test" } }, { status: 403 })) as typeof fetch;
    const error = await failure(() => new BillingService(checkoutDb() as unknown as PrismaService).checkout("ws-1", { plan: "growth" }));
    expect(error.getStatus()).toBe(503);
    expect(JSON.stringify(error.getResponse())).not.toContain("pdl_");
  });

  it("only exposes the client token while checkout is on", async () => {
    const db = billingDb([row("ws-1", { billingStatus: "trialing", plan: "trial", trialEndsAt: new Date(Date.now() + DAY) })]);
    const billing = new BillingService(db as unknown as PrismaService);
    expect((await billing.summary("ws-1")).checkout).toBeNull();
    enable();
    expect(await billing.summary("ws-1")).toMatchObject({ checkoutEnabled: true, checkout: { clientToken: "test_client_token", environment: "sandbox" } });
  });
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
