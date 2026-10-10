import { adminGet } from "@/lib/admin-fetch";

export const dynamic = "force-dynamic";

type Row = { id: string; brandName: string | null; slug: string; plan: string | null; billingStatus: string | null; usd: number | null; aed: number | null; unmapped: boolean };

export default async function BillingPage() {
  const loaded = await adminGet("/v1/admin/billing/workspaces");
  const rows = loaded.ok ? ((loaded.body as { workspaces?: Row[] }).workspaces ?? []) : [];
  return (
    <section className="flex max-w-3xl flex-col gap-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Billing</p>
        <h1 className="text-2xl font-semibold tracking-tight">Subscriptions</h1>
      </div>
      {loaded.ok ? null : <p className="text-sm text-destructive">{loaded.error}</p>}
      <ul className="flex flex-col gap-2 text-sm">
        {rows.length === 0 ? <li className="text-muted-foreground">No billed workspaces</li> : rows.map((row) => (
          <li key={row.id}>
            {row.brandName || row.slug} · {row.plan ?? "no plan"} · {row.billingStatus ?? "—"} · {row.unmapped ? "unmapped" : row.usd == null ? "—" : `$${row.usd} · ${row.aed} AED`}
          </li>
        ))}
      </ul>
    </section>
  );
}
