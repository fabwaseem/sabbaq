import { planPrice, type BillingInterval, type PaidPlan } from "@sabbaq/core";
import { planForPrice, type PaddleConfig } from "../common/config";
import { paddleFacts, type PaddleEvent } from "../billing/paddle-webhook";

export interface ProjectedTransaction {
  id: string;
  kind: "charge" | "refund" | "adjustment";
  status: string;
  amountUsd: number | null;
  paddleSubscriptionId: string | null;
  occurredAt: Date;
  rawEventId: string;
}

export function projectBillingTransaction(event: PaddleEvent, rawEventId: string, config: PaddleConfig): ProjectedTransaction | null {
  const kind = transactionKind(event.eventType);
  if (!kind) return null;
  const facts = paddleFacts(event);
  const id = facts.transactionId ?? adjustmentId(event);
  if (!id) return null;
  return {
    id,
    kind,
    status: facts.status ?? event.eventType,
    amountUsd: amountForPrices(facts.priceIds, config),
    paddleSubscriptionId: facts.subscriptionId,
    occurredAt: facts.occurredAt ?? new Date(),
    rawEventId,
  };
}

export async function saveBillingTransaction(
  store: {
    findUnique(args: { where: { id: string } }): Promise<unknown>;
    create(args: { data: ProjectedTransaction & { workspaceId: string | null } }): Promise<unknown>;
  },
  row: ProjectedTransaction,
  workspaceId: string | null,
): Promise<"created" | "duplicate"> {
  const existing = await store.findUnique({ where: { id: row.id } });
  if (existing) return "duplicate";
  await store.create({ data: { ...row, workspaceId } });
  return "created";
}

export function presentBillingWorkspace<T extends { plan: string | null; paddlePriceId: string | null }>(
  row: T,
  config: PaddleConfig,
): T & { usd: number | null; aed: number | null; unmapped: boolean } {
  const mapped = row.paddlePriceId ? planForPrice(row.paddlePriceId, config) : null;
  const price = mapped ? planPrice(mapped.plan, mapped.interval) : null;
  return { ...row, usd: price?.usd ?? null, aed: price?.aed ?? null, unmapped: Boolean(row.paddlePriceId) && !mapped };
}

export function billingStatusAudit(previous: string | null, next: string): "billing.activated" | "billing.canceled" | null {
  if (!next || previous === next) return null;
  if (next === "active") return "billing.activated";
  if (next === "canceled") return "billing.canceled";
  return null;
}

export function presentDunning<T extends { pastDueSince: Date | string | null; shadowForced: boolean }>(row: T, now = new Date()): T & { days: number } {
  const start = row.pastDueSince ? new Date(row.pastDueSince).getTime() : Number.NaN;
  const days = Number.isNaN(start) ? 0 : Math.floor((now.getTime() - start) / 86_400_000);
  return { ...row, days };
}

function transactionKind(eventType: string): ProjectedTransaction["kind"] | null {
  if (eventType === "transaction.completed" || eventType === "transaction.payment_failed") return "charge";
  if (!eventType.startsWith("adjustment.")) return null;
  return eventType.includes("refund") ? "refund" : "adjustment";
}

function adjustmentId(event: PaddleEvent): string | null {
  const id = typeof event.data.id === "string" ? event.data.id.trim() : "";
  return id.startsWith("adj_") && id.length <= 100 ? id : null;
}

function amountForPrices(priceIds: string[], config: PaddleConfig): number | null {
  for (const id of priceIds) {
    const match = planForPrice(id, config);
    if (match) return planPrice(match.plan as PaidPlan, match.interval as BillingInterval).usd;
  }
  return null;
}
