import { HttpException } from "@nestjs/common";
import { canPerform } from "@sabbaq/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BillingService } from "../src/billing";
import { DeskService } from "../src/desk.service";
import { GeminiService } from "../src/gemini";
import type { OnboardingService } from "../src/onboarding";
import type { PaddleClient } from "../src/paddle";
import { parsePaddleEvent, type PaddleEvent } from "../src/paddle-webhook";
import type { PrismaService } from "../src/prisma.service";
import { permissionFor } from "../src/product-auth";
import { fromWorkspace } from "../src/tenancy";
import type { WhatsAppService } from "../src/whatsapp";

const DAY = 24 * 60 * 60 * 1000;
const ENV_KEYS = ["PADDLE_API_KEY", "PADDLE_PRICE_GROWTH_MONTH", "PADDLE_PRICE_GROWTH_YEAR", "PRODUCT_MODE"] as const;
const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

beforeEach(() => {
  process.env.PADDLE_API_KEY = "pdl_sdbx_apikey_test";
  process.env.PADDLE_PRICE_GROWTH_MONTH = "pri_growth_m";
  process.env.PADDLE_PRICE_GROWTH_YEAR = "pri_growth_y";
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

type Ws = {
  id: string;
  plan: string | null;
  billingStatus: string | null;
  paidUntil: Date | null;
  pastDueSince: Date | null;
  shadowForced: boolean;
  shadowMode: boolean;
  founding: boolean;
  priceLockedUntil: Date | null;
  llmMonthlyCapUsd: number | null;
  paddleCustomerId: string | null;
  paddleSubscriptionId: string | null;
  paddlePriceId: string | null;
  paddleEventAt: Date | null;
};

function ws(id: string, fields: Partial<Ws> = {}): Ws {
  return {
    id,
    plan: "trial",
    billingStatus: "trialing",
    paidUntil: null,
    pastDueSince: null,
    shadowForced: false,
    shadowMode: true,
    founding: false,
    priceLockedUntil: null,
    llmMonthlyCapUsd: 10,
    paddleCustomerId: null,
    paddleSubscriptionId: null,
    paddlePriceId: null,
    paddleEventAt: null,
    ...fields,
  };
}

function matches(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, condition]) => {
    if (key === "OR") return (condition as Array<Record<string, unknown>>).some((branch) => matches(row, branch));
    const value = row[key];
    if (condition && typeof condition === "object" && !(condition instanceof Date) && "lte" in condition) {
      return value instanceof Date && value.getTime() <= (condition as { lte: Date }).lte.getTime();
    }
    return value === condition;
  });
}

function checkoutTxn(workspaceId: string): string {
  return `txn_${workspaceId.replace(/\W/g, "")}`;
}

function db(rows: Ws[], spots: Array<{ workspaceId: string; number: number }> = []) {
  const queries: string[] = [];
  const checkouts: Array<{ transactionId: string; workspaceId: string }> = [];
  const client = {
    rows,
    spots,
    queries,
    checkouts,
    bindCheckout(workspaceId: string) {
      checkouts.push({ transactionId: checkoutTxn(workspaceId), workspaceId });
    },
    paddleCheckout: {
      findUnique: async ({ where }: { where: { transactionId: string } }) =>
        checkouts.find((row) => row.transactionId === where.transactionId) ?? null,
    },
    workspace: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const row = rows.find((item) => item.id === where.id);
        return row ? { ...row } : null;
      },
      findFirst: async ({ where }: { where: Record<string, unknown> }) => rows.find((row) => matches(row, where)) ?? null,
      findMany: async ({ where }: { where: Record<string, unknown> }) => rows.filter((row) => matches(row, where)).map((row) => ({ ...row })),
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<Ws> }) => {
        const hit = rows.filter((row) => matches(row, where));
        for (const row of hit) Object.assign(row, data);
        return { count: hit.length };
      },
    },
    foundingSpot: {
      count: async () => spots.length,
      findUnique: async ({ where }: { where: { workspaceId: string } }) => spots.find((spot) => spot.workspaceId === where.workspaceId) ?? null,
      create: async ({ data }: { data: { workspaceId: string; number: number } }) => {
        if (spots.some((spot) => spot.number === data.number || spot.workspaceId === data.workspaceId)) {
          throw Object.assign(new Error("Unique"), { code: "P2002" });
        }
        spots.push({ workspaceId: data.workspaceId, number: data.number });
        return data;
      },
    },
    $queryRawUnsafe: async (query: string) => {
      queries.push(query);
      return [{ locked: "" }];
    },
    $transaction: async <T>(run: (tx: unknown) => Promise<T>) => await run(client),
  };
  return client;
}

function activation(workspaceId: string, occurredAt: string, price = "pri_growth_m"): PaddleEvent {
  return parsePaddleEvent({
    event_id: `evt_${workspaceId}_${occurredAt}`.replace(/[^A-Za-z0-9_-]/g, ""),
    event_type: "subscription.activated",
    occurred_at: occurredAt,
    data: {
      id: `sub_${workspaceId.replace(/\W/g, "")}`,
      status: "active",
      customer_id: `ctm_${workspaceId.replace(/\W/g, "")}`,
      transaction_id: checkoutTxn(workspaceId),
      custom_data: { workspaceId },
      items: [{ price: { id: price } }],
      current_billing_period: { starts_at: occurredAt, ends_at: new Date(new Date(occurredAt).getTime() + 30 * DAY).toISOString() },
    },
  })!;
}

function statusEvent(id: string, type: string, status: string, occurredAt: string): PaddleEvent {
  return parsePaddleEvent({
    event_id: id,
    event_type: type,
    occurred_at: occurredAt,
    data: { id: "sub_ws1", status, customer_id: "ctm_ws1", items: [{ price: { id: "pri_growth_m" } }] },
  })!;
}

describe("dunning", () => {
  it("keeps the shadow flag on day 2 of past_due and forces shadow on day 4", async () => {
    const store = db([ws("ws-1", { plan: "growth", billingStatus: "active", shadowMode: false, paddleSubscriptionId: "sub_ws1", paddleCustomerId: "ctm_ws1" })]);
    const billing = new BillingService(store as unknown as PrismaService);
    await billing.applyPaddleEvent(statusEvent("pd1", "subscription.past_due", "past_due", "2026-11-01T00:00:00Z"));
    expect(store.rows[0]).toMatchObject({ billingStatus: "past_due", shadowForced: false, shadowMode: false });
    expect(store.rows[0].pastDueSince?.toISOString()).toBe("2026-11-01T00:00:00.000Z");

    await billing.applyPaddleEvent(statusEvent("pd2", "subscription.updated", "past_due", "2026-11-02T00:00:00Z"));
    expect(store.rows[0].pastDueSince?.toISOString()).toBe("2026-11-01T00:00:00.000Z");

    expect(await billing.enforceDunning(new Date("2026-11-03T00:00:00Z"))).toBe(0);
    expect(store.rows[0].shadowForced).toBe(false);
    expect(await billing.enforceDunning(new Date("2026-11-05T00:00:00Z"))).toBe(1);
    expect(store.rows[0].shadowForced).toBe(true);
    expect(await billing.enforceDunning(new Date("2026-11-06T00:00:00Z"))).toBe(0);
  });

  it("a recovered payment lifts the force and leaves the owner's own shadow choice", async () => {
    const store = db([
      ws("ws-1", { plan: "growth", billingStatus: "past_due", shadowForced: true, shadowMode: true, pastDueSince: new Date("2026-11-01T00:00:00Z"), paddleSubscriptionId: "sub_ws1", paddleCustomerId: "ctm_ws1" }),
    ]);
    const billing = new BillingService(store as unknown as PrismaService);
    await billing.applyPaddleEvent(statusEvent("ok1", "subscription.updated", "active", "2026-11-06T00:00:00Z"));
    expect(store.rows[0]).toMatchObject({ billingStatus: "active", shadowForced: false, shadowMode: true, pastDueSince: null });
  });

  it("refuses to send an approval once billing has forced shadow", async () => {
    process.env.PRODUCT_MODE = "1";
    const update = vi.fn();
    const prisma = {
      conversation: { findUnique: async () => ({ id: "c1", workspaceId: "ws-1", channel: "whatsapp", state: {}, phoneNumberId: null }) },
      message: { findFirst: async () => ({ id: "m1", body: "Hello", meta: {}, phone: "+971500000001" }), update },
    };
    const desk = new DeskService(prisma as unknown as PrismaService, {} as WhatsAppService, new GeminiService(), {} as OnboardingService);
    vi.spyOn(desk, "getSettings").mockResolvedValue(resolved({ shadowForced: true, billingStatus: "past_due", plan: "growth" }));
    const error = await failure(() => desk.approve("c1", "m1", undefined, "ws-1"));
    expect(error.getStatus()).toBe(409);
    expect(error.getResponse()).toMatchObject({ code: "billing_inactive" });
    expect(update).not.toHaveBeenCalled();
  });
});

describe("founding spots", () => {
  it("gives spots 1 to 10 in order, and the 11th activation still activates without one", async () => {
    const rows = Array.from({ length: 11 }, (_, index) => ws(`ws-${index + 1}`));
    const store = db(rows);
    const billing = new BillingService(store as unknown as PrismaService);
    for (let index = 0; index < 11; index++) {
      store.bindCheckout(`ws-${index + 1}`);
      await billing.applyPaddleEvent(activation(`ws-${index + 1}`, `2026-11-${String(index + 1).padStart(2, "0")}T08:00:00Z`));
    }
    expect(store.spots.map((spot) => spot.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(rows[10]).toMatchObject({ billingStatus: "active", plan: "growth", founding: false, priceLockedUntil: null });
    expect(rows[0]).toMatchObject({ founding: true });
    expect(rows[0].priceLockedUntil?.toISOString()).toBe("2027-11-01T08:00:00.000Z");
    expect(store.queries.every((query) => query.includes("pg_advisory_xact_lock"))).toBe(true);
  });

  it("locks an annual founding price for 24 months and keeps the spot across a later renewal", async () => {
    const store = db([ws("ws-1")]);
    const billing = new BillingService(store as unknown as PrismaService);
    store.bindCheckout("ws-1");
    await billing.applyPaddleEvent(activation("ws-1", "2026-11-10T00:00:00Z", "pri_growth_y"));
    expect(store.rows[0].priceLockedUntil?.toISOString()).toBe("2028-11-10T00:00:00.000Z");
    await billing.applyPaddleEvent(activation("ws-1", "2027-11-10T00:00:00Z", "pri_growth_y"));
    expect(store.spots).toHaveLength(1);
    expect(store.rows[0].priceLockedUntil?.toISOString()).toBe("2028-11-10T00:00:00.000Z");
  });

  it("is closed after 31 December 2026 in Dubai", async () => {
    const store = db([ws("ws-1")]);
    store.bindCheckout("ws-1");
    await new BillingService(store as unknown as PrismaService).applyPaddleEvent(activation("ws-1", "2026-12-31T20:30:00Z"));
    expect(store.spots).toHaveLength(0);
    expect(store.rows[0]).toMatchObject({ billingStatus: "active", founding: false });
  });

  it("reads the spots left from the table", async () => {
    const store = db([ws("ws-1")], [{ workspaceId: "a", number: 1 }, { workspaceId: "b", number: 2 }, { workspaceId: "c", number: 3 }]);
    const summary = await new BillingService(store as unknown as PrismaService).summary("ws-1", new Date("2026-11-01T00:00:00Z"));
    expect(summary.foundingSpotsLeft).toBe(7);
  });
});

describe("billing portal", () => {
  it("opens a session for the workspace's own Paddle customer only", async () => {
    const store = db([ws("ws-a", { paddleCustomerId: "ctm_a", paddleSubscriptionId: "sub_a" }), ws("ws-b", { paddleCustomerId: "ctm_b", paddleSubscriptionId: "sub_b" })]);
    const createPortalSession = vi.fn(async () => ({ url: "https://sandbox-customer-portal.paddle.com/cpl_01" }));
    const billing = new BillingService(store as unknown as PrismaService, { createPortalSession } as unknown as PaddleClient);
    expect(await billing.portal("ws-a")).toEqual({ url: "https://sandbox-customer-portal.paddle.com/cpl_01" });
    expect(createPortalSession).toHaveBeenCalledWith("ctm_a", ["sub_a"]);
  });

  it("refuses before checkout, for enterprise, and when Paddle is not configured", async () => {
    const store = db([ws("new"), ws("ent", { plan: "enterprise", paddleCustomerId: "ctm_e" }), ws("paid", { paddleCustomerId: "ctm_p" })]);
    const billing = new BillingService(store as unknown as PrismaService, { createPortalSession: vi.fn() } as unknown as PaddleClient);
    expect((await failure(() => billing.portal("new"))).getResponse()).toMatchObject({ code: "no_billing_account" });
    expect((await failure(() => billing.portal("ent"))).getResponse()).toMatchObject({ code: "enterprise_plan" });
    delete process.env.PADDLE_API_KEY;
    expect((await failure(() => billing.portal("paid"))).getStatus()).toBe(503);
  });

  it("is an owner action", () => {
    expect(permissionFor("POST", "/v1/billing/portal")).toBe("billing");
    expect(canPerform({ role: "owner" }, "billing")).toBe(true);
    expect(canPerform({ role: "manager" }, "billing")).toBe(false);
    expect(canPerform({ role: "agent" }, "billing")).toBe(false);
  });
});

function resolved(fields: Record<string, unknown>) {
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
