import { BILLING_INTERVALS, PAID_PLANS, planPrice } from "@sabbaq/core";
import type { PaddleConfig } from "../common/config";

export interface CatalogRow {
  plan: string;
  interval: string;
  aed: number;
  usd: number;
  env: string;
  configured: boolean;
  priceId: string;
}

export function catalogRows(config: PaddleConfig, role: string): CatalogRow[] {
  const rows: CatalogRow[] = [];
  for (const plan of PAID_PLANS) {
    for (const interval of BILLING_INTERVALS) {
      const priceId = config.prices[plan][interval] ?? "";
      const price = planPrice(plan, interval);
      rows.push({
        plan,
        interval,
        aed: price.aed,
        usd: price.usd,
        env: `PADDLE_PRICE_${plan.toUpperCase()}_${interval === "year" ? "YEAR" : "MONTH"}`,
        configured: Boolean(priceId),
        priceId: role === "owner" ? priceId : maskPriceId(priceId),
      });
    }
  }
  return rows;
}

export function maskPriceId(priceId: string): string {
  if (!priceId) return "";
  return `price_…${priceId.slice(-4)}`;
}

export interface RemoteSubscription {
  status: string;
  priceId: string | null;
}

export function subscriptionMismatches(
  rows: Array<{ id: string; billingStatus: string | null; paddlePriceId: string | null; paddleSubscriptionId: string | null }>,
  remote: Map<string, RemoteSubscription>,
): Array<{ workspaceId: string; status: string; priceId: string | null }> {
  const mismatches: Array<{ workspaceId: string; status: string; priceId: string | null }> = [];
  for (const row of rows) {
    if (!row.paddleSubscriptionId) continue;
    const live = remote.get(row.paddleSubscriptionId);
    if (!live) continue;
    if (live.status !== (row.billingStatus ?? "") || live.priceId !== row.paddlePriceId) {
      mismatches.push({ workspaceId: row.id, status: live.status, priceId: live.priceId });
    }
  }
  return mismatches;
}
