import { readFileSync } from "fs";
import { BadRequestException } from "@nestjs/common";
import { adminCan, foundingSpotsLeft } from "@sabbaq/core";
import { describe, expect, it } from "vitest";
import { parseRefund } from "../src/admin-console";
import { AdminBillingController } from "../src/admin/billing-admin.controller";
import { presentBillingWorkspace, presentDunning, projectBillingTransaction, saveBillingTransaction } from "../src/admin/billing-transactions";
import { paddleConfig } from "../src/config";
import { parsePaddleEvent } from "../src/paddle-webhook";

function transaction(eventId: string, price: string) {
  return parsePaddleEvent({
    event_id: eventId,
    event_type: "transaction.completed",
    occurred_at: "2026-10-02T00:00:00Z",
    data: {
      id: "txn_01",
      status: "completed",
      subscription_id: "sub_01",
      items: [{ price: { id: price } }],
    },
  });
}

describe("billing transactions", () => {
  it("inserts one completed transaction, ignores a duplicate event, and leaves an unknown price blank", async () => {
    process.env.PADDLE_PRICE_GROWTH_MONTH = "pri_growth_m";
    const config = paddleConfig();
    const shown = presentBillingWorkspace({ plan: "growth", billingStatus: "active", paddlePriceId: "pri_growth_m" }, config);
    expect(shown.usd).toBe(406);
    expect(shown.aed).toBe(1490);
    const known = transaction("evt_01", "pri_growth_m");
    const unknown = transaction("evt_02", "pri_mystery");
    if (!known || !unknown) throw new Error("fixture");
    expect(projectBillingTransaction(unknown, "evt_02", config)?.amountUsd).toBeNull();
    const created: string[] = [];
    const store = {
      findUnique: async ({ where }: { where: { id: string } }) => (created.includes(where.id) ? { id: where.id } : null),
      create: async (args: { data: { id: string } }) => {
        created.push(args.data.id);
        return args.data;
      },
    };
    const row = projectBillingTransaction(known, "evt_01", config);
    if (!row) throw new Error("projection");
    expect(await saveBillingTransaction(store, row, "ws_1")).toBe("created");
    expect(await saveBillingTransaction(store, row, "ws_1")).toBe("duplicate");
    expect(created).toEqual(["txn_01"]);
  });

  it("rejects an adjustment id that does not start with adj_ and keeps billing writes off support", async () => {
    expect(adminCan("support", "billing.write")).toBe(false);
    expect(adminCan("finance", "billing.write")).toBe(true);
    expect(parseRefund({ workspaceId: "ws-1", month: "2026-10", adjustmentId: "not-adj", medianMs: null }).ok).toBe(false);
    const controller = new AdminBillingController(
      {} as never,
      { record: async () => undefined } as never,
      { guarantee: { recordGuaranteeRefund: async () => ({ adjustmentId: "adj_0123456789" }) } } as never,
    );
    await expect(
      controller.recordRefund({ adminActor: { email: "finance@getsabbaq.com" } } as never, {
        workspaceId: "ws-1",
        month: "2026-10",
        adjustmentId: "not-adj",
        medianMs: null,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("lists a day-4 past-due workspace with shadow forced and does not add a founding write", async () => {
    const now = new Date("2026-10-10T00:00:00.000Z");
    const row = presentDunning(
      { id: "ws-1", pastDueSince: new Date("2026-10-06T00:00:00.000Z"), shadowForced: true, billingStatus: "past_due" },
      now,
    );
    expect(row.days).toBe(4);
    expect(row.shadowForced).toBe(true);
    expect(foundingSpotsLeft(3, now)).toBe(7);
    const source = readFileSync(new URL("../src/admin/billing-admin.controller.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/@Post\("(dunning|founding)"\)/);
    const spots = [{ number: 1 }, { number: 2 }, { number: 3 }];
    const controller = new AdminBillingController({
      foundingSpot: { findMany: async () => spots },
    } as never);
    const listed = await controller.founding();
    expect(listed.spotsLeft).toBe(foundingSpotsLeft(spots.length, new Date()));
  });
});
