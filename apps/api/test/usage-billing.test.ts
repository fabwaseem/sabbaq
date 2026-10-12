import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BillingService } from "../src/modules/billing/billing";
import { usageNoticeMail } from "../src/modules/mail/mailer";
import { PaddleClient, PaddleError } from "../src/modules/billing/paddle";
import { parsePaddleEvent } from "../src/modules/billing/paddle-webhook";
import type { PrismaService } from "../src/modules/common/prisma.service";

const ENV_KEYS = ["PADDLE_API_KEY", "PADDLE_PRICE_OVERAGE", "RESEND_API_KEY", "EMAIL_FROM"] as const;
const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

beforeEach(() => {
  process.env.PADDLE_API_KEY = "pdl_sdbx_apikey_test";
  process.env.PADDLE_PRICE_OVERAGE = "pri_overage";
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_FROM;
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

type Msg = { audience: string; direction: string; createdAt: Date };
type Conv = { id: string; workspaceId: string; channel: string; isTest: boolean; systemThread: boolean; messages: Msg[] };
type Ws = {
  id: string;
  plan: string | null;
  billingStatus: string | null;
  timezone: string;
  brandName: string;
  paddleSubscriptionId: string | null;
  paidUntil: Date | null;
  trialEndsAt: Date | null;
  shadowForced: boolean;
  founding: boolean;
};
type Charge = {
  id: string;
  workspaceId: string;
  kind: string;
  month: string;
  blocks: number;
  usage: number;
  cap: number;
  amountUsd: number;
  status: string;
  attempts: number;
  error: string | null;
  paddleTransactionId: string | null;
  chargedAt: Date | null;
  createdAt: Date;
};

function unique(field: string) {
  return Object.assign(new Error("Unique constraint failed"), { code: "P2002", meta: { target: ["workspaceId", "kind", field] } });
}

function fieldMatches(value: unknown, condition: unknown): boolean {
  if (condition && typeof condition === "object" && !(condition instanceof Date)) {
    const c = condition as Record<string, unknown>;
    if ("in" in c) return (c.in as unknown[]).includes(value);
    if ("not" in c) return value !== c.not;
    if ("gte" in c || "lt" in c) {
      const time = (value as Date).getTime();
      return (!("gte" in c) || time >= (c.gte as Date).getTime()) && (!("lt" in c) || time < (c.lt as Date).getTime());
    }
  }
  return value === condition;
}

function matches(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, condition]) => fieldMatches(row[key], condition));
}

function usageDb(workspaces: Ws[], conversations: Conv[]) {
  const charges: Charge[] = [];
  const notices: Array<{ id: string; workspaceId: string; month: string; threshold: number }> = [];
  let next = 1;
  return {
    workspaces,
    conversations,
    charges,
    notices,
    workspace: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const row = workspaces.find((item) => item.id === where.id);
        return row ? { ...row } : null;
      },
      findFirst: async ({ where }: { where: Record<string, unknown> }) => workspaces.find((row) => matches(row, where)) ?? null,
      findMany: async ({ where }: { where: Record<string, unknown> }) => workspaces.filter((row) => matches(row, where)).map((row) => ({ ...row })),
    },
    conversation: {
      count: async ({ where }: { where: Record<string, unknown> & { messages: { some: Record<string, unknown> } } }) => {
        const { messages, ...rest } = where;
        return conversations.filter((row) => matches(row, rest) && row.messages.some((message) => matches(message, messages.some))).length;
      },
    },
    membership: { findMany: async () => [{ user: { email: "owner@example.com" } }] },
    usageNotice: {
      findMany: async () => notices,
      create: async ({ data }: { data: { workspaceId: string; month: string; threshold: number } }) => {
        if (notices.some((row) => row.workspaceId === data.workspaceId && row.month === data.month && row.threshold === data.threshold)) {
          throw Object.assign(new Error("Unique"), { code: "P2002", meta: { target: ["workspaceId", "month", "threshold"] } });
        }
        const row = { id: `n${next++}`, ...data };
        notices.push(row);
        return { id: row.id };
      },
      deleteMany: async ({ where }: { where: { id: string } }) => {
        const index = notices.findIndex((row) => row.id === where.id);
        if (index >= 0) notices.splice(index, 1);
        return { count: index >= 0 ? 1 : 0 };
      },
    },
    billingCharge: {
      findMany: async () => charges,
      create: async ({ data }: { data: Omit<Charge, "id" | "status" | "error" | "paddleTransactionId" | "chargedAt" | "createdAt"> }) => {
        if (charges.some((row) => row.workspaceId === data.workspaceId && row.kind === data.kind && row.month === data.month)) throw unique("month");
        const row: Charge = { id: `c${next++}`, status: "pending", error: null, paddleTransactionId: null, chargedAt: null, createdAt: new Date(), ...data };
        charges.push(row);
        return { id: row.id, blocks: row.blocks };
      },
      findFirst: async ({ where }: { where: Record<string, unknown> }) => charges.find((row) => matches(row, where)) ?? null,
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const hit = charges.filter((row) => matches(row, where));
        for (const row of hit) {
          for (const [key, value] of Object.entries(data)) {
            if (value && typeof value === "object" && "increment" in value) (row as Record<string, unknown>)[key] = (row[key as keyof Charge] as number) + (value as { increment: number }).increment;
            else (row as Record<string, unknown>)[key] = value;
          }
        }
        return { count: hit.length };
      },
    },
  };
}

function ws(id: string, fields: Partial<Ws> = {}): Ws {
  return {
    id,
    plan: "starter",
    billingStatus: "active",
    timezone: "Asia/Dubai",
    brandName: "Desk Realty",
    paddleSubscriptionId: "sub_01",
    paidUntil: null,
    trialEndsAt: null,
    shadowForced: false,
    founding: false,
    ...fields,
  };
}

function leads(workspaceId: string, count: number, at: string, fields: Partial<Conv> = {}): Conv[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${workspaceId}-${at}-${index}`,
    workspaceId,
    channel: "whatsapp",
    isTest: false,
    systemThread: false,
    messages: [{ audience: "lead", direction: "in", createdAt: new Date(at) }],
    ...fields,
  }));
}

class FakePaddle {
  calls: Array<{ subscriptionId: string; priceId: string; quantity: number }> = [];
  failWith: Error | null = null;

  async chargeSubscription(subscriptionId: string, item: { priceId: string; quantity: number }) {
    this.calls.push({ subscriptionId, ...item });
    if (this.failWith) throw this.failWith;
  }
}

describe("usage meter", () => {
  it("counts a lead once a month, again the next month, and never test or system threads", async () => {
    const conversation: Conv = {
      id: "lead-1",
      workspaceId: "ws-1",
      channel: "whatsapp",
      isTest: false,
      systemThread: false,
      messages: [
        { audience: "lead", direction: "in", createdAt: new Date("2026-11-03T08:00:00Z") },
        { audience: "lead", direction: "in", createdAt: new Date("2026-11-20T08:00:00Z") },
        { audience: "lead", direction: "out", createdAt: new Date("2026-12-02T08:00:00Z") },
        { audience: "lead", direction: "in", createdAt: new Date("2026-12-05T08:00:00Z") },
      ],
    };
    const db = usageDb(
      [ws("ws-1")],
      [
        conversation,
        ...leads("ws-1", 1, "2026-11-04T08:00:00Z", { id: "test", isTest: true }),
        ...leads("ws-1", 1, "2026-11-04T08:00:00Z", { id: "system", systemThread: true }),
        ...leads("ws-1", 1, "2026-11-04T08:00:00Z", { id: "sim", channel: "simulator" }),
        ...leads("ws-2", 1, "2026-11-04T08:00:00Z"),
      ],
    );
    const billing = new BillingService(db as unknown as PrismaService);
    expect(await billing.usage("ws-1", "starter", "Asia/Dubai", new Date("2026-11-25T00:00:00Z"))).toEqual({ month: "2026-11", usage: 1, cap: 300, overageBlocks: 0 });
    expect((await billing.usage("ws-1", "starter", "Asia/Dubai", new Date("2026-12-25T00:00:00Z"))).usage).toBe(1);
  });

  it("uses the Dubai calendar: 22:00 UTC on 31 October is already November", async () => {
    const db = usageDb([ws("ws-1")], leads("ws-1", 1, "2026-10-31T22:00:00Z"));
    const billing = new BillingService(db as unknown as PrismaService);
    expect((await billing.usage("ws-1", "starter", "Asia/Dubai", new Date("2026-11-02T00:00:00Z"))).usage).toBe(1);
    expect((await billing.usage("ws-1", "starter", "Asia/Dubai", new Date("2026-10-30T00:00:00Z"))).usage).toBe(0);
  });

  it("keeps both trials soft past 100, then uses the paid cap after go-live", async () => {
    const row = ws("ws-1", { plan: "trial", billingStatus: "trialing", founding: false, paddleSubscriptionId: null });
    const db = usageDb([row], leads("ws-1", 350, "2026-11-04T08:00:00Z"));
    const billing = new BillingService(db as unknown as PrismaService);
    const now = new Date("2026-11-20T00:00:00Z");
    expect(await billing.summary("ws-1", now)).toMatchObject({
      usage: 350,
      cap: 100,
      overageBlocks: 0,
      limits: { agents: 5, numbers: 1, conversations: 100 },
    });
    row.founding = true;
    expect((await billing.summary("ws-1", now)).limits).toMatchObject({ agents: 5, numbers: 1, conversations: 100 });
    row.plan = "starter";
    row.billingStatus = "active";
    expect(await billing.summary("ws-1", now)).toMatchObject({
      usage: 350,
      cap: 300,
      overageBlocks: 1,
      limits: { agents: 5, numbers: 1, conversations: 300 },
    });
    row.plan = "scale";
    expect((await billing.summary("ws-1", now)).limits).toMatchObject({ agents: null, numbers: 3, conversations: 3000 });
  });

  it("puts usage, cap, and blocks on the billing summary", async () => {
    const db = usageDb([ws("ws-1", { plan: "starter" })], leads("ws-1", 350, "2026-11-04T08:00:00Z"));
    const summary = await new BillingService(db as unknown as PrismaService).summary("ws-1", new Date("2026-11-20T00:00:00Z"));
    expect(summary).toMatchObject({ month: "2026-11", usage: 350, cap: 300, overageBlocks: 1, plan: "starter" });
  });
});

describe("overage charge", () => {
  const closed = new Date("2026-12-01T06:00:00Z");

  it("charges nothing for 150 conversations on Starter", async () => {
    const db = usageDb([ws("ws-1")], leads("ws-1", 150, "2026-11-10T08:00:00Z"));
    const paddle = new FakePaddle();
    const billing = new BillingService(db as unknown as PrismaService, paddle as unknown as PaddleClient);
    expect(await billing.runOverageCharges(closed)).toEqual({ charged: 0, failed: 0 });
    expect(paddle.calls).toHaveLength(0);
    expect(db.charges).toHaveLength(0);
  });

  it("charges one block for 350, once, however many passes run", async () => {
    const db = usageDb([ws("ws-1")], leads("ws-1", 350, "2026-11-10T08:00:00Z"));
    const paddle = new FakePaddle();
    const billing = new BillingService(db as unknown as PrismaService, paddle as unknown as PaddleClient);
    const [first, second] = await Promise.all([billing.runOverageCharges(closed), billing.runOverageCharges(closed)]);
    expect(first.charged + second.charged).toBe(1);
    await billing.runOverageCharges(new Date(closed.getTime() + 86_400_000));
    expect(paddle.calls).toEqual([{ subscriptionId: "sub_01", priceId: "pri_overage", quantity: 1 }]);
    expect(db.charges).toHaveLength(1);
    expect(db.charges[0]).toMatchObject({ kind: "overage", month: "2026-11", usage: 350, cap: 300, blocks: 1, amountUsd: 13.61, status: "charged" });
  });

  it("retries a refused charge on the next pass and leaves an unknown outcome alone", async () => {
    const db = usageDb([ws("ws-1"), ws("ws-2", { paddleSubscriptionId: "sub_02" })], [...leads("ws-1", 420, "2026-11-10T08:00:00Z"), ...leads("ws-2", 301, "2026-11-10T08:00:00Z")]);
    const paddle = new FakePaddle();
    const billing = new BillingService(db as unknown as PrismaService, paddle as unknown as PaddleClient);
    paddle.failWith = new PaddleError(400, "subscription_locked_pending_changes", "locked");
    expect(await billing.runOverageCharges(closed)).toEqual({ charged: 0, failed: 2 });
    expect(db.charges.map((row) => row.status)).toEqual(["failed", "failed"]);
    db.charges[1].status = "pending";

    paddle.failWith = null;
    expect(await billing.runOverageCharges(closed)).toEqual({ charged: 1, failed: 0 });
    expect(db.charges[0]).toMatchObject({ status: "charged", blocks: 2, attempts: 2 });
    expect(db.charges[1].status).toBe("pending");
    expect(paddle.calls.filter((call) => call.subscriptionId === "sub_02")).toHaveLength(1);
  });

  it("does nothing while the overage price or API key is missing, and skips unpaid workspaces", async () => {
    const db = usageDb(
      [ws("ws-1"), ws("trial", { plan: "trial", billingStatus: "trialing" }), ws("gone", { billingStatus: "canceled" })],
      [...leads("ws-1", 500, "2026-11-10T08:00:00Z"), ...leads("trial", 500, "2026-11-10T08:00:00Z"), ...leads("gone", 500, "2026-11-10T08:00:00Z")],
    );
    const paddle = new FakePaddle();
    const billing = new BillingService(db as unknown as PrismaService, paddle as unknown as PaddleClient);
    delete process.env.PADDLE_PRICE_OVERAGE;
    expect(await billing.runOverageCharges(closed)).toEqual({ charged: 0, failed: 0 });
    process.env.PADDLE_PRICE_OVERAGE = "pri_overage";
    await billing.runOverageCharges(closed);
    expect(paddle.calls.map((call) => call.subscriptionId)).toEqual(["sub_01"]);
  });

  it("records the Paddle transaction id from transaction.completed", async () => {
    const db = usageDb([ws("ws-1")], leads("ws-1", 350, "2026-11-10T08:00:00Z"));
    const billing = new BillingService(db as unknown as PrismaService, new FakePaddle() as unknown as PaddleClient);
    await billing.runOverageCharges(closed);
    const event = parsePaddleEvent({
      event_id: "evt_txn",
      event_type: "transaction.completed",
      occurred_at: "2026-12-01T06:01:00Z",
      data: { id: "txn_overage", subscription_id: "sub_01", customer_id: "ctm_01", status: "completed", items: [{ price: { id: "pri_overage" }, quantity: 1 }] },
    });
    expect(await billing.applyPaddleEvent(event!)).toMatchObject({ applied: true, status: "overage_linked" });
    expect(db.charges[0].paddleTransactionId).toBe("txn_overage");
    expect(await billing.applyPaddleEvent(event!)).toMatchObject({ applied: false });
  });
});

describe("usage notices", () => {
  it("emails a trial once at 100 conversations and does not bill the extra", async () => {
    const db = usageDb(
      [ws("ws-1", { plan: "trial", billingStatus: "trialing", founding: true, paddleSubscriptionId: "sub_trial" })],
      leads("ws-1", 100, "2026-11-10T08:00:00Z"),
    );
    const billing = new BillingService(db as unknown as PrismaService, new FakePaddle() as unknown as PaddleClient);
    const now = new Date("2026-11-20T00:00:00Z");
    await billing.runUsageNotices(now);
    await billing.runUsageNotices(now);
    expect(db.notices.map((row) => row.threshold)).toEqual([100]);
    db.conversations.push(...leads("ws-1", 40, "2026-11-18T08:00:00Z").map((row, index) => ({ ...row, id: `more-${index}` })));
    await billing.runUsageNotices(now);
    expect(db.notices.map((row) => row.threshold)).toEqual([100]);
    expect(await billing.runOverageCharges(new Date("2026-12-01T06:00:00Z"))).toEqual({ charged: 0, failed: 0 });
    expect(db.charges).toHaveLength(0);
    expect(usageNoticeMail({ brand: "Desk", threshold: 100, usage: 140, cap: 100, trial: true, link: "https://app.example/billing" }).text).toMatch(/Replies continue/);
  });

  it("stays quiet at 80 of a trial's 100 conversations", async () => {
    const db = usageDb([ws("ws-1", { plan: "trial", billingStatus: "trialing" })], leads("ws-1", 80, "2026-11-10T08:00:00Z"));
    await new BillingService(db as unknown as PrismaService).runUsageNotices(new Date("2026-11-20T00:00:00Z"));
    expect(db.notices).toHaveLength(0);
  });

  it("claims the 80% notice once a month, then the 100% one", async () => {
    const db = usageDb([ws("ws-1")], leads("ws-1", 240, "2026-11-10T08:00:00Z"));
    const billing = new BillingService(db as unknown as PrismaService);
    const now = new Date("2026-11-20T00:00:00Z");
    await billing.runUsageNotices(now);
    await billing.runUsageNotices(now);
    expect(db.notices.map((row) => [row.month, row.threshold])).toEqual([["2026-11", 80]]);
    db.conversations.push(...leads("ws-1", 60, "2026-11-15T08:00:00Z").map((row, index) => ({ ...row, id: `more-${index}` })));
    await billing.runUsageNotices(now);
    expect(db.notices.map((row) => row.threshold)).toEqual([80, 100]);
    await billing.runUsageNotices(new Date("2026-12-20T00:00:00Z"));
    expect(db.notices).toHaveLength(2);
  });

  it("releases the claim when mail is configured but nothing was sent", async () => {
    process.env.RESEND_API_KEY = "re_test";
    process.env.EMAIL_FROM = "Sabbaq <hello@example.com>";
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response("down", { status: 503 })) as typeof fetch;
    try {
      const db = usageDb([ws("ws-1")], leads("ws-1", 300, "2026-11-10T08:00:00Z"));
      await new BillingService(db as unknown as PrismaService).runUsageNotices(new Date("2026-11-20T00:00:00Z"));
      expect(db.notices).toHaveLength(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
