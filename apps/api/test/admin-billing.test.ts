import { describe, expect, it } from "vitest";
import { paddleConfig } from "../src/config";
import { parsePaddleEvent } from "../src/paddle-webhook";
import { presentBillingWorkspace, projectBillingTransaction, saveBillingTransaction } from "../src/admin/billing-transactions";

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
});
