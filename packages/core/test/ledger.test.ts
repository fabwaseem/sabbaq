import { describe, expect, it } from "vitest";
import { monthBounds, monthlyLedger, parseCloudWebhook, shouldApplyStatus, whatsAppCategoryUsd, type LedgerRow } from "../src";

function row(patch: Partial<LedgerRow> = {}): LedgerRow {
  return {
    kind: "whatsapp",
    category: "service",
    billable: true,
    estimated: false,
    usd: 0.0157,
    model: null,
    inputTokens: 0,
    outputTokens: 0,
    audioSeconds: 0,
    phoneNumberId: "pn-1",
    conversationId: "c1",
    createdAt: new Date("2026-10-02T00:00:00Z"),
    ...patch,
  };
}

describe("whatsapp cost ledger", () => {
  it("parses a priced status and keeps a failed error code", () => {
    const events = parseCloudWebhook({
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: "pn-1" },
                statuses: [
                  {
                    id: "wamid.1",
                    status: "delivered",
                    timestamp: "1760000200",
                    recipient_id: "971551000001",
                    pricing: { billable: true, pricing_model: "PMP", category: "service" },
                    conversation: { id: "conv", expiration_timestamp: "1760003800" },
                  },
                  {
                    id: "wamid.2",
                    status: "failed",
                    recipient_id: "971551000002",
                    errors: [{ code: 131047, title: "Re-engagement" }],
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(events[0]).toMatchObject({
      kind: "status",
      waMessageId: "wamid.1",
      status: "delivered",
      billable: true,
      category: "service",
      pricingModel: "PMP",
      expiration: "1760003800",
    });
    expect(events[1]).toMatchObject({ kind: "status", status: "failed", errorCode: "131047" });
    expect(shouldApplyStatus("sent", "delivered")).toBe(true);
    expect(shouldApplyStatus("read", "delivered")).toBe(false);
    expect(shouldApplyStatus("read", "failed")).toBe(true);
  });

  it("prices UAE categories and waives the first 1000 service messages per number", () => {
    expect(whatsAppCategoryUsd("+971551000001", "service")).toBe(0.0157);
    expect(whatsAppCategoryUsd("+971551000001", "utility")).toBe(0.0157);
    expect(whatsAppCategoryUsd("+971551000001", "marketing")).toBe(0.0576);
    const service = Array.from({ length: 1000 }, (_, index) =>
      row({ conversationId: `s${index}`, createdAt: new Date(Date.UTC(2026, 9, 1, 0, index)) }),
    );
    const extra = row({ conversationId: "paid", usd: 0.0157, createdAt: new Date("2026-10-20T00:00:00Z") });
    const marketing = row({
      category: "marketing",
      usd: 0.0576,
      conversationId: "m1",
      billable: true,
    });
    const estimated = row({ estimated: true, conversationId: "sim", usd: 0.0157 });
    const llm = row({
      kind: "llm",
      category: null,
      billable: null,
      usd: 0.02,
      model: "gpt-4.1-mini",
      inputTokens: 100,
      outputTokens: 20,
      conversationId: "paid",
    });
    const ledger = monthlyLedger([...service, extra, marketing, estimated, llm], 10);
    expect(ledger.freeServiceMessages).toBe(1000);
    expect(ledger.byCategory.service).toMatchObject({ count: 1001, usd: 0.0157 });
    expect(ledger.byCategory.marketing.usd).toBeCloseTo(0.0576);
    expect(ledger.metaUsd).toBeCloseTo(0.0157 + 0.0576);
    expect(ledger.estimatedUsd).toBeCloseTo(0.0157);
    expect(ledger.llm.byModel[0]).toMatchObject({ model: "gpt-4.1-mini", inputTokens: 100 });
    expect(ledger.llmMonthlyCapUsd).toBe(10);
    expect(ledger.conversations).toBe(1002);
  });

  it("starts a Dubai month at 20:00 UTC the previous day", () => {
    const bounds = monthBounds("2026-10", "Asia/Dubai");
    expect(bounds.start.toISOString()).toBe("2026-09-30T20:00:00.000Z");
    expect(bounds.end.toISOString()).toBe("2026-10-31T20:00:00.000Z");
  });
});
