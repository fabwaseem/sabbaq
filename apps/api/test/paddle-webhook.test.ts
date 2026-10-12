import { createHmac } from "crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BillingService } from "../src/modules/billing/billing";
import { DeskController } from "../src/modules/desk/desk.controller";
import type { DeskService } from "../src/modules/desk/desk.service";
import { configuredPaddlePriceIds, ignoredPaddleEvent, parsePaddleEvent, paddleFacts, paddleStateAt, verifyPaddleSignature, type PaddleEvent } from "../src/modules/billing/paddle-webhook";
import type { PrismaService } from "../src/modules/common/prisma.service";
import { permissionFor } from "../src/modules/auth/product-auth";
import {
  WebhookInbox,
  type NewPaddleRow,
  type TransitionPatch,
  type WebhookDesk,
  type WebhookEventRow,
  type WebhookEventStore,
  type WebhookStatus,
} from "../src/modules/whatsapp/webhook-inbox";
import type { WebhookJobs } from "../src/modules/whatsapp/webhook-jobs";
import type { WhatsAppService } from "../src/modules/whatsapp/whatsapp";

const SECRET = "pdl_ntfset_test_secret";
const ENV_KEYS = ["PADDLE_WEBHOOK_SECRET", "PADDLE_PRICE_STARTER_MONTH", "PADDLE_PRICE_GROWTH_MONTH", "PADDLE_PRICE_GROWTH_YEAR", "PADDLE_PRICE_OVERAGE"] as const;
const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

beforeEach(() => {
  process.env.PADDLE_WEBHOOK_SECRET = SECRET;
  process.env.PADDLE_PRICE_STARTER_MONTH = "pri_starter_m";
  process.env.PADDLE_PRICE_GROWTH_MONTH = "pri_growth_m";
  process.env.PADDLE_PRICE_GROWTH_YEAR = "pri_growth_y";
  process.env.PADDLE_PRICE_OVERAGE = "pri_overage";
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

function sign(raw: string, secret = SECRET, ts = Math.floor(Date.now() / 1000)): string {
  return `ts=${ts};h1=${createHmac("sha256", secret).update(`${ts}:${raw}`).digest("hex")}`;
}

function subscriptionEvent(
  eventId: string,
  eventType: string,
  status: string,
  occurredAt: string,
  fields: { sub?: string; customer?: string; price?: string; workspaceId?: string | null; endsAt?: string; transaction?: string; updatedAt?: string } = {},
) {
  return {
    event_id: eventId,
    event_type: eventType,
    occurred_at: occurredAt,
    notification_id: `ntf_${eventId}`,
    data: {
      id: fields.sub ?? "sub_01",
      status,
      customer_id: fields.customer ?? "ctm_01",
      ...(fields.updatedAt ? { updated_at: fields.updatedAt } : {}),
      ...(fields.transaction ? { transaction_id: fields.transaction } : {}),
      custom_data: fields.workspaceId === null ? null : { workspaceId: fields.workspaceId ?? "ws-1" },
      items: [{ price: { id: fields.price ?? "pri_growth_m" }, quantity: 1 }],
      current_billing_period: { starts_at: "2026-11-01T00:00:00Z", ends_at: fields.endsAt ?? "2026-12-01T00:00:00Z" },
    },
  };
}

function transactionEvent(eventId: string, price: string, workspaceId: string | null) {
  return {
    event_id: eventId,
    event_type: "transaction.completed",
    occurred_at: "2026-11-01T00:00:00Z",
    data: {
      id: "txn_01",
      status: "completed",
      subscription_id: "sub_01",
      customer_id: "ctm_01",
      custom_data: workspaceId === null ? null : { workspaceId },
      items: [{ price: { id: price }, quantity: 1 }],
    },
  };
}

function captureDebug(controller: DeskController): string[] {
  const notes: string[] = [];
  (controller as unknown as { log: { debug: (message: unknown) => void } }).log.debug = (message) => notes.push(String(message));
  return notes;
}

function parsed(body: unknown): PaddleEvent {
  const event = parsePaddleEvent(body);
  if (!event) throw new Error("fixture did not parse");
  return event;
}

describe("Paddle signature", () => {
  const raw = JSON.stringify(subscriptionEvent("evt_01", "subscription.activated", "active", "2026-11-01T00:00:00Z"));

  it("accepts the documented ts:body HMAC and refuses tampering, other secrets, and stale timestamps", () => {
    const now = Date.now();
    expect(verifyPaddleSignature(Buffer.from(raw), sign(raw), SECRET, now)).toBe(true);
    expect(verifyPaddleSignature(Buffer.from(`${raw} `), sign(raw), SECRET, now)).toBe(false);
    expect(verifyPaddleSignature(Buffer.from(raw), sign(raw, "other"), SECRET, now)).toBe(false);
    expect(verifyPaddleSignature(Buffer.from(raw), sign(raw, SECRET, Math.floor(now / 1000) - 3600), SECRET, now)).toBe(false);
    expect(verifyPaddleSignature(Buffer.from(raw), undefined, SECRET, now)).toBe(false);
    expect(verifyPaddleSignature(Buffer.from(raw), "ts=abc;h1=zz", SECRET, now)).toBe(false);
    expect(verifyPaddleSignature(Buffer.from(raw), sign(raw), "", now)).toBe(false);
  });

  it("accepts either h1 while Paddle rotates the secret", () => {
    const ts = Math.floor(Date.now() / 1000);
    const good = createHmac("sha256", SECRET).update(`${ts}:${raw}`).digest("hex");
    const old = createHmac("sha256", "previous").update(`${ts}:${raw}`).digest("hex");
    expect(verifyPaddleSignature(Buffer.from(raw), `ts=${ts};h1=${old};h1=${good}`, SECRET)).toBe(true);
  });

  it("reads the subscription facts and the customData hint", () => {
    const facts = paddleFacts(parsed(JSON.parse(raw)));
    expect(facts).toMatchObject({ subscriptionId: "sub_01", customerId: "ctm_01", status: "active", priceIds: ["pri_growth_m"], workspaceId: "ws-1" });
    expect(facts.periodEnd?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(facts.updatedAt).toBeNull();
    expect(paddleStateAt(facts)?.toISOString()).toBe("2026-11-01T00:00:00.000Z");
    const versioned = paddleFacts(parsed(subscriptionEvent("evt_02", "subscription.created", "trialing", "2026-11-01T00:00:05Z", { updatedAt: "2026-11-01T00:00:00Z" })));
    expect(versioned.updatedAt?.toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect(paddleStateAt(versioned)?.toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect(parsePaddleEvent({ event_type: "subscription.updated", data: {} })).toBeNull();
  });

  it("is a public route only for POST", () => {
    expect(permissionFor("POST", "/v1/webhooks/paddle")).toBe("public");
    expect(permissionFor("GET", "/v1/webhooks/paddle")).not.toBe("public");
  });
});

describe("Paddle webhook route", () => {
  it("answers a bad signature with 401 and writes nothing", async () => {
    const store = new PaddleStore();
    const enqueued: string[][] = [];
    const controller = controllerFor(new WebhookInbox(store, desk()), enqueued);
    const body = subscriptionEvent("evt_bad", "subscription.activated", "active", "2026-11-01T00:00:00Z");
    const res = mockRes();
    await post(controller, body, sign(JSON.stringify(body), "wrong"), res);
    expect(res.state.status).toBe(401);
    expect(store.rows).toHaveLength(0);
    expect(enqueued).toHaveLength(0);
  });

  it("stores one row per Paddle event id; a redelivery re-queues the same row", async () => {
    const store = new PaddleStore();
    const enqueued: string[][] = [];
    const controller = controllerFor(new WebhookInbox(store, desk()), enqueued);
    const body = subscriptionEvent("evt_01", "subscription.activated", "active", "2026-11-01T00:00:00Z");
    const signature = sign(JSON.stringify(body));
    const first = mockRes();
    await post(controller, body, signature, first);
    const second = mockRes();
    await post(controller, body, signature, second);
    expect([first.state.status, second.state.status]).toEqual([200, 200]);
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toMatchObject({ provider: "paddle", dedupeKey: "paddle:evt_01", workspaceId: "ws-1", lane: "paddle:sub_01" });
    expect(enqueued).toEqual([[store.rows[0].id], [store.rows[0].id]]);
    store.rows[0].status = "done";
    const third = mockRes();
    await post(controller, body, signature, third);
    expect(third.state.status).toBe(200);
    expect(enqueued[2]).toEqual([]);
  });

  it("does not move paidUntil twice when the same event is delivered again", async () => {
    const db = workspaceDb([workspace("ws-1", { billingStatus: "trialing", plan: "trial" })]);
    db.checkouts.push({ transactionId: "txn_bind", workspaceId: "ws-1" });
    const billing = new BillingService(db as unknown as PrismaService);
    const store = new PaddleStore();
    const inbox = new WebhookInbox(store, desk({ applyPaddleEvent: (event) => billing.applyPaddleEvent(event) }));
    const body = subscriptionEvent("evt_01", "subscription.activated", "active", "2026-11-01T00:00:00Z", { transaction: "txn_bind" });
    const ids = await inbox.stagePaddle(parsed(body), "ws-1");
    await inbox.process(ids[0]);
    expect(db.rows[0].paidUntil?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(await inbox.stagePaddle(parsed(body), "ws-1")).toEqual([]);
    await billing.applyPaddleEvent(parsed(body));
    expect(db.rows[0].paidUntil?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(store.rows[0].status).toBe("done");
  });

  it("returns 200 and stores nothing when a subscription or transaction names no Sabbaq price", async () => {
    const store = new PaddleStore();
    const enqueued: string[][] = [];
    const controller = controllerFor(new WebhookInbox(store, desk()), enqueued);
    const notes = captureDebug(controller);
    const subscription = subscriptionEvent("evt_cladly_sub", "subscription.activated", "active", "2026-11-01T00:00:00Z", { price: "pri_cladly", workspaceId: "ws-1" });
    const transaction = transactionEvent("evt_cladly_txn", "pri_cladly", "ws-1");
    const subRes = mockRes();
    await post(controller, subscription, sign(JSON.stringify(subscription)), subRes);
    const txnRes = mockRes();
    await post(controller, transaction, sign(JSON.stringify(transaction)), txnRes);
    expect([subRes.state.status, txnRes.state.status]).toEqual([200, 200]);
    expect(store.rows).toHaveLength(0);
    expect(enqueued).toHaveLength(0);
    expect(notes.join("\n")).toContain("evt_cladly_sub");
    expect(notes.join("\n")).toContain("evt_cladly_txn");
    expect(notes.join("\n")).toMatch(/price/i);
  });

  it("returns 200 and stores nothing when custom_data has no Sabbaq workspace id", async () => {
    const store = new PaddleStore();
    const enqueued: string[][] = [];
    const controller = controllerFor(new WebhookInbox(store, desk()), enqueued);
    const notes = captureDebug(controller);
    const body = subscriptionEvent("evt_nows", "subscription.updated", "active", "2026-11-01T00:00:00Z", { price: "pri_growth_m", workspaceId: null });
    const res = mockRes();
    await post(controller, body, sign(JSON.stringify(body)), res);
    const other = { event_id: "evt_addr", event_type: "address.created", occurred_at: "2026-11-01T00:00:00Z", data: { id: "add_01" } };
    const otherRes = mockRes();
    await post(controller, other, sign(JSON.stringify(other)), otherRes);
    expect([res.state.status, otherRes.state.status]).toEqual([200, 200]);
    expect(store.rows).toHaveLength(0);
    expect(enqueued).toHaveLength(0);
    expect(notes.join("\n")).toContain("evt_nows");
    expect(notes.join("\n")).toContain("evt_addr");
    expect(notes.join("\n")).toMatch(/workspace/i);
  });

  it("does not apply a shared-account event when the inbox is off", async () => {
    const applied: string[] = [];
    const controller = new DeskController({ applyPaddleEvent: async (event: PaddleEvent) => void applied.push(event.eventId) } as unknown as DeskService, {} as WhatsAppService);
    const notes = captureDebug(controller);
    const body = subscriptionEvent("evt_shared", "subscription.activated", "active", "2026-11-01T00:00:00Z", { price: "pri_cladly" });
    const res = mockRes();
    await post(controller, body, sign(JSON.stringify(body)), res);
    expect(res.state.status).toBe(200);
    expect(applied).toEqual([]);
    expect(notes.join("\n")).toContain("evt_shared");
  });

  it("leaves an unpriced activation failed so it shows in the admin list", async () => {
    const db = workspaceDb([workspace("ws-1", { billingStatus: "trialing", plan: "trial" })]);
    db.checkouts.push({ transactionId: "txn_bind", workspaceId: "ws-1" });
    const billing = new BillingService(db as unknown as PrismaService);
    const store = new PaddleStore();
    const inbox = new WebhookInbox(store, desk({ applyPaddleEvent: (event) => billing.applyPaddleEvent(event) }));
    const ids = await inbox.stagePaddle(parsed(subscriptionEvent("evt_x", "subscription.activated", "active", "2026-11-01T00:00:00Z", { price: "pri_unknown", transaction: "txn_bind" })), "ws-1");
    await expect(inbox.process(ids[0])).rejects.toThrow(/not a configured plan/);
    expect(store.rows[0]).toMatchObject({ status: "failed", provider: "paddle" });
    expect(db.rows[0].billingStatus).toBe("trialing");
    expect((await inbox.list()).events[0]).toMatchObject({ provider: "paddle" });
  });
});

describe("shared Paddle account filter", () => {
  const ours = ["pri_starter_m", "pri_growth_m", "pri_growth_y", "pri_overage"];

  it("reads the configured PADDLE_PRICE_* ids", () => {
    expect(configuredPaddlePriceIds()).toEqual(expect.arrayContaining(ours));
    expect(configuredPaddlePriceIds()).not.toContain("");
  });

  it("keeps a subscription or transaction that names a configured price and a workspace id", () => {
    const subscription = parsed(subscriptionEvent("evt_keep", "subscription.activated", "active", "2026-11-01T00:00:00Z", { price: "pri_overage" }));
    expect(ignoredPaddleEvent(subscription, ours)).toBeNull();
    const mixed = parsed({
      event_id: "evt_mix",
      event_type: "transaction.completed",
      occurred_at: "2026-11-01T00:00:00Z",
      data: {
        id: "txn_mix",
        status: "completed",
        custom_data: { workspaceId: "ws-1" },
        items: [{ price_id: "pri_cladly" }, { price: { id: "pri_growth_y" } }],
      },
    });
    expect(ignoredPaddleEvent(mixed, ours)).toBeNull();
  });

  it("ignores billable events with no configured price, and any event without a workspace id", () => {
    const foreign = parsed(subscriptionEvent("evt_f", "subscription.updated", "active", "2026-11-01T00:00:00Z", { price: "pri_cladly" }));
    expect(ignoredPaddleEvent(foreign, ours)).toMatch(/price/i);
    const blank = parsed(subscriptionEvent("evt_b", "transaction.completed", "completed", "2026-11-01T00:00:00Z", { price: "pri_growth_m", workspaceId: null }));
    expect(ignoredPaddleEvent(blank, ours)).toMatch(/workspace/i);
    const both = parsed(subscriptionEvent("evt_both", "subscription.canceled", "canceled", "2026-11-01T00:00:00Z", { price: "pri_cladly", workspaceId: null }));
    expect(ignoredPaddleEvent(both, ours)).toMatch(/price/i);
    expect(ignoredPaddleEvent(both, ours)).toMatch(/workspace/i);
    const other = parsed({ event_id: "evt_addr", event_type: "address.created", occurred_at: "2026-11-01T00:00:00Z", data: { id: "add_01", custom_data: { product: "cladly" } } });
    expect(ignoredPaddleEvent(other, ours)).toMatch(/workspace/i);
    const keptOther = parsed({ event_id: "evt_addr_ok", event_type: "address.created", occurred_at: "2026-11-01T00:00:00Z", data: { id: "add_02", custom_data: { workspaceId: "ws-1" } } });
    expect(ignoredPaddleEvent(keptOther, ours)).toBeNull();
  });
});

describe("Paddle state machine", () => {
  it("records the chosen plan and a 7-day trial end when the subscription is trialing", async () => {
    const db = workspaceDb([workspace("ws-1", { billingStatus: null, plan: null, shadowMode: false, llmMonthlyCapUsd: null })]);
    db.checkouts.push({ transactionId: "txn_bind", workspaceId: "ws-1" });
    const billing = new BillingService(db as unknown as PrismaService);
    const applied = await billing.applyPaddleEvent(
      parsed(subscriptionEvent("t1", "subscription.created", "trialing", "2026-11-01T00:00:00Z", { transaction: "txn_bind", endsAt: "2026-11-08T00:00:00Z" })),
    );
    expect(applied).toMatchObject({ applied: true, status: "trialing" });
    expect(db.rows[0]).toMatchObject({
      billingStatus: "trialing",
      plan: "growth",
      paddlePriceId: "pri_growth_m",
      paddleSubscriptionId: "sub_01",
      shadowMode: true,
      shadowForced: false,
      llmMonthlyCapUsd: 10,
    });
    expect(db.rows[0].trialEndsAt?.toISOString()).toBe("2026-11-08T00:00:00.000Z");
    expect(db.rows[0].paidUntil?.toISOString()).toBe("2026-11-08T00:00:00.000Z");
  });

  it("walks trialing → active → past_due → active → canceled on one workspace", async () => {
    const db = workspaceDb([workspace("ws-1", { billingStatus: "trialing", plan: "trial", shadowMode: true, llmMonthlyCapUsd: 10 })]);
    db.checkouts.push({ transactionId: "txn_bind", workspaceId: "ws-1" });
    const billing = new BillingService(db as unknown as PrismaService);
    const ws = db.rows[0];

    expect(await billing.applyPaddleEvent(parsed(subscriptionEvent("e1", "subscription.created", "active", "2026-11-01T00:00:00Z", { transaction: "txn_bind" })))).toMatchObject({ applied: true, status: "active" });
    expect(ws).toMatchObject({
      billingStatus: "active",
      plan: "growth",
      paddlePriceId: "pri_growth_m",
      paddleSubscriptionId: "sub_01",
      paddleCustomerId: "ctm_01",
      shadowForced: false,
      shadowMode: true,
      llmMonthlyCapUsd: 60,
    });
    expect(ws.paidUntil?.toISOString()).toBe("2026-12-01T00:00:00.000Z");

    await billing.applyPaddleEvent(parsed(subscriptionEvent("e2", "subscription.past_due", "past_due", "2026-12-01T01:00:00Z", { workspaceId: null })));
    expect(ws).toMatchObject({ billingStatus: "past_due", plan: "growth", shadowForced: false });
    expect(ws.paidUntil?.toISOString()).toBe("2026-12-01T00:00:00.000Z");

    await billing.applyPaddleEvent(parsed(subscriptionEvent("e3", "subscription.updated", "active", "2026-12-02T09:00:00Z", { endsAt: "2027-01-01T00:00:00Z" })));
    expect(ws).toMatchObject({ billingStatus: "active", shadowForced: false });
    expect(ws.paidUntil?.toISOString()).toBe("2027-01-01T00:00:00.000Z");

    await billing.applyPaddleEvent(parsed(subscriptionEvent("e4", "subscription.canceled", "canceled", "2027-01-01T00:00:00Z")));
    expect(ws).toMatchObject({ billingStatus: "canceled", plan: "growth", shadowForced: true, shadowMode: true });
    expect(ws.paidUntil?.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("forces shadow on pause and lifts it on resume without touching the owner's own shadow choice", async () => {
    const db = workspaceDb([workspace("ws-1", { billingStatus: "active", plan: "starter", paddleSubscriptionId: "sub_01", paddleCustomerId: "ctm_01", shadowMode: false })]);
    const billing = new BillingService(db as unknown as PrismaService);
    await billing.applyPaddleEvent(parsed(subscriptionEvent("p1", "subscription.paused", "paused", "2026-11-05T00:00:00Z", { price: "pri_starter_m" })));
    expect(db.rows[0]).toMatchObject({ billingStatus: "paused", shadowForced: true, shadowMode: false });
    await billing.applyPaddleEvent(parsed(subscriptionEvent("p2", "subscription.resumed", "active", "2026-11-06T00:00:00Z", { price: "pri_starter_m" })));
    expect(db.rows[0]).toMatchObject({ billingStatus: "active", plan: "starter", shadowForced: false, shadowMode: false });
  });

  it("keeps trialing when subscription.created arrives after the trialing event", async () => {
    const db = workspaceDb([workspace("ws-1", { billingStatus: null, plan: null, shadowMode: false })]);
    db.checkouts.push({ transactionId: "txn_bind", workspaceId: "ws-1" });
    const billing = new BillingService(db as unknown as PrismaService);
    const trialing = await billing.applyPaddleEvent(
      parsed(
        subscriptionEvent("t-trial", "subscription.updated", "trialing", "2026-11-01T00:00:02Z", {
          transaction: "txn_bind",
          endsAt: "2026-11-08T00:00:00Z",
          updatedAt: "2026-11-01T00:00:02Z",
        }),
      ),
    );
    expect(trialing).toMatchObject({ applied: true, status: "trialing" });
    expect(db.rows[0].billingStatus).toBe("trialing");

    const created = await billing.applyPaddleEvent(
      parsed(
        subscriptionEvent("t-created", "subscription.created", "trialing", "2026-11-01T00:00:05Z", {
          transaction: "txn_bind",
          endsAt: "2026-11-08T00:00:00Z",
          updatedAt: "2026-11-01T00:00:00Z",
        }),
      ),
    );
    expect(created).toMatchObject({ applied: false, reason: "stale" });
    expect(db.rows[0]).toMatchObject({ billingStatus: "trialing", plan: "growth", shadowMode: true });

    const later = await billing.applyPaddleEvent(
      parsed(
        subscriptionEvent("t-created-again", "subscription.created", "trialing", "2026-11-01T00:00:06Z", {
          transaction: "txn_bind",
          endsAt: "2026-11-08T00:00:00Z",
          updatedAt: "2026-11-01T00:00:06Z",
        }),
      ),
    );
    expect(later).toMatchObject({ applied: true, status: "trialing" });
    expect(db.rows[0].billingStatus).toBe("trialing");
  });

  it("skips an older event that arrives after a newer one", async () => {
    const db = workspaceDb([workspace("ws-1", { billingStatus: "trialing", plan: "trial" })]);
    db.checkouts.push({ transactionId: "txn_bind", workspaceId: "ws-1" });
    const billing = new BillingService(db as unknown as PrismaService);
    await billing.applyPaddleEvent(parsed(subscriptionEvent("n1", "subscription.updated", "active", "2026-11-10T00:00:00Z", { transaction: "txn_bind" })));
    const late = await billing.applyPaddleEvent(parsed(subscriptionEvent("o1", "subscription.past_due", "past_due", "2026-11-09T00:00:00Z")));
    expect(late).toMatchObject({ applied: false, reason: "stale" });
    expect(db.rows[0].billingStatus).toBe("active");
  });

  it("ignores client customData and links the checkout this server stored", async () => {
    const db = workspaceDb([
      workspace("ws-1", { billingStatus: "trialing", plan: "trial" }),
      workspace("ws-2", { billingStatus: "trialing", plan: "trial" }),
    ]);
    const billing = new BillingService(db as unknown as PrismaService);
    const forged = await billing.applyPaddleEvent(parsed(subscriptionEvent("f1", "subscription.created", "active", "2026-11-01T00:00:00Z", { workspaceId: "ws-1", customer: "ctm_attacker" })));
    expect(forged).toMatchObject({ applied: false, reason: "no_workspace" });
    expect(db.rows[0].paddleSubscriptionId).toBeNull();

    db.checkouts.push({ transactionId: "txn_real", workspaceId: "ws-1" });
    const bound = await billing.applyPaddleEvent(
      parsed(subscriptionEvent("f2", "subscription.created", "active", "2026-11-01T00:01:00Z", { workspaceId: "ws-2", sub: "sub_real", customer: "ctm_attacker", transaction: "txn_real" })),
    );
    expect(bound).toMatchObject({ applied: true, workspaceId: "ws-1" });
    expect(db.rows[0].paddleSubscriptionId).toBe("sub_real");
    expect(db.rows[1].paddleSubscriptionId).toBeNull();
  });

  it("links by the Paddle customer once that id is already on one workspace", async () => {
    const db = workspaceDb([workspace("ws-1", { billingStatus: "trialing", plan: "trial", paddleCustomerId: "ctm_owner" })]);
    const billing = new BillingService(db as unknown as PrismaService);
    const forged = await billing.applyPaddleEvent(parsed(subscriptionEvent("c1", "subscription.created", "active", "2026-11-01T00:00:00Z", { customer: "ctm_attacker" })));
    expect(forged).toMatchObject({ applied: false, reason: "no_workspace" });
    const real = await billing.applyPaddleEvent(parsed(subscriptionEvent("c2", "subscription.created", "active", "2026-11-01T00:00:00Z", { customer: "ctm_owner", sub: "sub_real" })));
    expect(real).toMatchObject({ applied: true, workspaceId: "ws-1" });
    expect(db.rows[0]).toMatchObject({ billingStatus: "active", paddleSubscriptionId: "sub_real" });
  });

  it("does not let a second subscription take over a workspace that already pays", async () => {
    const db = workspaceDb([workspace("ws-1", { billingStatus: "active", plan: "growth", paddleSubscriptionId: "sub_first", paddleCustomerId: "ctm_01" })]);
    const billing = new BillingService(db as unknown as PrismaService);
    const outcome = await billing.applyPaddleEvent(parsed(subscriptionEvent("d1", "subscription.canceled", "canceled", "2026-11-02T00:00:00Z", { sub: "sub_second" })));
    expect(outcome).toMatchObject({ applied: false, reason: "other_subscription" });
    expect(db.rows[0]).toMatchObject({ billingStatus: "active", paddleSubscriptionId: "sub_first" });
  });

  it("takes a new subscription after a cancellation", async () => {
    const db = workspaceDb([workspace("ws-1", { billingStatus: "canceled", plan: "growth", paddleSubscriptionId: "sub_old", paddleCustomerId: "ctm_01", shadowForced: true })]);
    const billing = new BillingService(db as unknown as PrismaService);
    await billing.applyPaddleEvent(parsed(subscriptionEvent("r1", "subscription.created", "active", "2027-02-01T00:00:00Z", { sub: "sub_new", price: "pri_growth_y", endsAt: "2028-02-01T00:00:00Z" })));
    expect(db.rows[0]).toMatchObject({ billingStatus: "active", paddleSubscriptionId: "sub_new", paddlePriceId: "pri_growth_y", shadowForced: false });
  });

  it("stores transaction and unknown events without touching the workspace", async () => {
    const db = workspaceDb([workspace("ws-1", { billingStatus: "trialing", plan: "trial" })]);
    const billing = new BillingService(db as unknown as PrismaService);
    const before = { ...db.rows[0] };
    const failed = parsed({ event_id: "t1", event_type: "transaction.payment_failed", occurred_at: "2026-11-01T00:00:00Z", data: { id: "txn_01", subscription_id: "sub_01", customer_id: "ctm_01", status: "past_due" } });
    expect(await billing.applyPaddleEvent(failed)).toMatchObject({ applied: false, reason: "ignored_type" });
    expect(await billing.applyPaddleEvent(parsed({ event_id: "u1", event_type: "address.created", data: { id: "add_01" } }))).toMatchObject({ applied: false });
    expect(db.rows[0]).toEqual(before);
  });
});

type Ws = {
  id: string;
  plan: string | null;
  billingStatus: string | null;
  paidUntil: Date | null;
  trialEndsAt: Date | null;
  shadowForced: boolean;
  shadowMode: boolean;
  llmMonthlyCapUsd: number | null;
  paddleCustomerId: string | null;
  paddleSubscriptionId: string | null;
  paddlePriceId: string | null;
  paddleEventAt: Date | null;
};

function workspace(id: string, fields: Partial<Ws> = {}): Ws {
  return {
    id,
    plan: null,
    billingStatus: null,
    paidUntil: null,
    trialEndsAt: null,
    shadowForced: false,
    shadowMode: false,
    llmMonthlyCapUsd: null,
    paddleCustomerId: null,
    paddleSubscriptionId: null,
    paddlePriceId: null,
    paddleEventAt: null,
    ...fields,
  };
}

function workspaceDb(rows: Ws[]) {
  const checkouts: Array<{ transactionId: string; workspaceId: string }> = [];
  const matches = (row: Ws, where: Record<string, unknown>): boolean =>
    Object.entries(where).every(([key, value]) => {
      if (key === "OR") return (value as Array<Record<string, unknown>>).some((branch) => matches(row, branch));
      const field = row[key as keyof Ws];
      if (value && typeof value === "object" && "lte" in value) return field instanceof Date && field.getTime() <= (value as { lte: Date }).lte.getTime();
      return field === value;
    });
  return {
    rows,
    checkouts,
    paddleCheckout: {
      findUnique: async ({ where }: { where: { transactionId: string } }) =>
        checkouts.find((row) => row.transactionId === where.transactionId) ?? null,
    },
    workspace: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const row = rows.find((item) => item.id === where.id);
        return row ? { ...row } : null;
      },
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const row = rows.find((item) => matches(item, where));
        return row ? { ...row } : null;
      },
      findMany: async ({ where }: { where: Record<string, unknown> }) => rows.filter((row) => matches(row, where)).map((row) => ({ ...row })),
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<Ws> }) => {
        const hit = rows.filter((row) => matches(row, where));
        for (const row of hit) Object.assign(row, data);
        return { count: hit.length };
      },
    },
  };
}

function desk(overrides: Partial<WebhookDesk> = {}): WebhookDesk {
  return {
    workspaceForWebhook: async () => null,
    inboundAlreadyStored: async () => false,
    alertUnrepliedInbound: async () => undefined,
    ingest: async () => undefined,
    ingestEcho: async () => undefined,
    ingestHistory: async () => undefined,
    ingestStateSync: async () => undefined,
    applyStatus: async () => undefined,
    ...overrides,
  };
}

function controllerFor(inbox: WebhookInbox, enqueued: string[][]) {
  const jobs = { enqueue: async (ids: string[]) => void enqueued.push(ids) } as unknown as WebhookJobs;
  return new DeskController({} as DeskService, {} as WhatsAppService, undefined, undefined, undefined, inbox, jobs);
}

function mockRes() {
  const state = { status: 0 };
  const res = {
    state,
    status(code: number) {
      state.status = code;
      return res;
    },
    json() {
      return res;
    },
    send() {
      return res;
    },
    setHeader() {
      return res;
    },
  };
  return res;
}

async function post(controller: DeskController, body: unknown, signature: string, res: ReturnType<typeof mockRes>) {
  const raw = JSON.stringify(body);
  await controller.paddleWebhook(
    { rawBody: Buffer.from(raw), body: JSON.parse(raw), ip: "203.0.113.9", header: () => undefined } as never,
    signature,
    res as never,
  );
}

class PaddleStore implements WebhookEventStore {
  rows: WebhookEventRow[] = [];
  private next = 1;

  async insertMany(): Promise<void> {}

  async insertPaddle(row: NewPaddleRow): Promise<void> {
    if (this.rows.some((stored) => stored.dedupeKey === row.dedupeKey)) return;
    const now = new Date(Date.now() + this.next);
    this.rows.push({
      id: `evt-${this.next++}`,
      provider: "paddle",
      dedupeKey: row.dedupeKey,
      workspaceId: row.workspaceId,
      payload: row.payload,
      status: "pending",
      attempts: 0,
      lastError: null,
      receivedAt: now,
      processedAt: null,
      nextAttemptAt: now,
      lane: row.lane,
    });
  }

  async listByDedupeKeys(keys: string[]) {
    return this.rows.filter((row) => keys.includes(row.dedupeKey)).map((row) => ({ id: row.id, dedupeKey: row.dedupeKey, status: row.status }));
  }

  async findById(id: string) {
    return this.rows.find((row) => row.id === id) ?? null;
  }

  async transition(id: string, from: WebhookStatus[], patch: TransitionPatch) {
    const row = this.rows.find((item) => item.id === id);
    if (!row || !from.includes(row.status)) return null;
    if (patch.status) row.status = patch.status;
    if (patch.incrementAttempts) row.attempts += 1;
    else if (patch.attempts !== undefined) row.attempts = patch.attempts;
    if (patch.lastError !== undefined) row.lastError = patch.lastError;
    if (patch.processedAt !== undefined) row.processedAt = patch.processedAt;
    if (patch.nextAttemptAt) row.nextAttemptAt = patch.nextAttemptAt;
    if (patch.workspaceId !== undefined) row.workspaceId = patch.workspaceId;
    if (patch.lane !== undefined) row.lane = patch.lane;
    return row;
  }

  async earlierOpen() {
    return null;
  }

  async nextReady() {
    return null;
  }

  async listOpen() {
    return [];
  }

  async listDueFailed() {
    return [];
  }

  async listStale() {
    return [];
  }

  async listUnresolved() {
    return this.rows
      .filter((row) => row.status === "failed" || row.status === "dead")
      .map((row) => ({
        id: row.id,
        provider: row.provider,
        workspaceId: row.workspaceId,
        status: row.status,
        attempts: row.attempts,
        lastError: row.lastError,
        receivedAt: row.receivedAt,
        processedAt: row.processedAt,
        nextAttemptAt: row.nextAttemptAt,
      }));
  }
}
