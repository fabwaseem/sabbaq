import { PageHeader } from "@/components/page-header";
import { alertText, badge, badgeDanger, badgeOk, badgeWarn, emptyCell, tableWrap, tdClass, thClass } from "@/components/ui";
import { adminGet } from "@/lib/admin-fetch";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

type Row = { id: string; brandName: string | null; slug: string; plan: string | null; billingStatus: string | null; usd: number | null; aed: number | null; unmapped: boolean };

function billingBadge(status: string | null): string {
  if (status === "active") return badgeOk;
  if (status === "trialing") return badgeWarn;
  if (status === "past_due" || status === "paused" || status === "canceled") return badgeDanger;
  return badge;
}

export default async function BillingPage() {
  const loaded = await adminGet("/v1/admin/billing/workspaces");
  const rows = loaded.ok ? ((loaded.body as { workspaces?: Row[] }).workspaces ?? []) : [];
  return (
    <section className="flex flex-col gap-4">
      <PageHeader kicker="Billing" title="Subscriptions" />
      {loaded.ok ? null : <p className={alertText}>{loaded.error}</p>}
      <div className={tableWrap}>
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th className={thClass}>Workspace</th>
              <th className={thClass}>Plan</th>
              <th className={thClass}>Status</th>
              <th className={thClass}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4} className={emptyCell}>
                  No billed workspaces
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="hover:bg-surface-sunken">
                  <td className={tdClass}>
                    <div className="font-medium">{row.brandName || row.slug}</div>
                    <div className="font-mono text-[12px] text-text-muted">{row.slug}</div>
                  </td>
                  <td className={tdClass}>{row.plan ?? "no plan"}</td>
                  <td className={tdClass}>
                    <span className={billingBadge(row.billingStatus)}>{row.billingStatus ?? "—"}</span>
                  </td>
                  <td className={cn(tdClass, "font-mono tabular-nums")}>
                    {row.unmapped ? "unmapped" : row.usd == null ? "—" : `$${row.usd} · ${row.aed} AED`}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
